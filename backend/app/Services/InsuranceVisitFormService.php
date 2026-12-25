<?php

namespace App\Services;

use App\Enums\Role;
use App\Models\AuditLog;
use App\Models\InsuranceVisitForm;
use App\Models\Invoice;
use App\Models\InvoiceInsurance;
use App\Models\PatientInsurance;
use App\Models\Setting;
use App\Models\User;
use App\Models\Visit;
use App\Rules\UgandaPhone;
use App\Support\ClinicTime;
use Carbon\CarbonImmutable;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpException;

class InsuranceVisitFormService
{
    public const MAX_SCAN_BYTES = 5 * 1024 * 1024; // 5 MB

    public const ALLOWED_SCAN_MIMES = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'application/pdf' => 'pdf',
    ];

    public function __construct(
        private readonly SequenceService $sequences,
    ) {}

    /**
     * Collect all active (non-void, non-abandoned) invoices linked to this visit.
     *
     * @return Collection<int, Invoice>
     */
    public function activeInvoicesForVisit(Visit $visit): Collection
    {
        $byVisit = Invoice::query()
            ->with(['items', 'insuranceSnapshot.provider', 'patientInsurance.provider'])
            ->where('visit_id', $visit->id)
            ->whereNotIn('status', [Invoice::STATUS_VOID, Invoice::STATUS_ABANDONED])
            ->orderBy('id')
            ->get();

        if ($visit->consultation_invoice_id && ! $byVisit->contains('id', $visit->consultation_invoice_id)) {
            $cons = Invoice::with(['items', 'insuranceSnapshot.provider', 'patientInsurance.provider'])
                ->whereKey($visit->consultation_invoice_id)
                ->whereNotIn('status', [Invoice::STATUS_VOID, Invoice::STATUS_ABANDONED])
                ->first();
            if ($cons) {
                $byVisit->prepend($cons);
            }
        }

        return $byVisit->unique('id')->sortBy('id')->values();
    }

    /**
     * Total insurer share across all active invoices of this visit.
     */
    public function visitInsurerTotal(Visit $visit): int
    {
        return (int) $this->activeInvoicesForVisit($visit)->sum('insurance_amount');
    }

    /**
     * Deterministic SHA-256 hash of the visit's insured totals and billable lines.
     * Any change to lines, discounts, or insurer shares invalidates a pending printed form.
     */
    public function computeTotalsHash(Visit $visit, ?Collection $activeInvoices = null): string
    {
        $invoices = $activeInvoices ?? $this->activeInvoicesForVisit($visit);

        $canonical = [
            'visit_id' => $visit->id,
            'insurer_total' => (int) $invoices->sum('insurance_amount'),
            'patient_total' => (int) $invoices->sum('total'),
            'subtotal' => (int) $invoices->sum('subtotal'),
            'discount' => (int) $invoices->sum('discount_amount'),
            'invoices' => $invoices->map(fn (Invoice $inv) => [
                'id' => $inv->id,
                'number' => $inv->invoice_number,
                'subtotal' => (int) $inv->subtotal,
                'discount' => (int) $inv->discount_amount,
                'insurance' => (int) $inv->insurance_amount,
                'total' => (int) $inv->total,
                'items' => $inv->items->sortBy('id')->map(fn ($item) => [
                    'description' => $item->description,
                    'qty' => (int) $item->quantity,
                    'unit' => (int) $item->unit_price,
                    'line_total' => (int) $item->line_total,
                    'coverage_status' => $item->coverage_status ?? 'not_applicable',
                    'insurer_amount' => (int) $item->insurer_amount,
                    'patient_amount' => (int) ($item->patient_amount ?? $item->line_total),
                ])->values()->all(),
            ])->values()->all(),
        ];

        return hash('sha256', json_encode($canonical, JSON_THROW_ON_ERROR));
    }

    /**
     * Calculate patient's age (whole years) on the visit date in Africa/Kampala.
     */
    public function patientAgeOnVisitDate(Visit $visit): ?int
    {
        $patient = $visit->patient;
        if (! $patient || ! $patient->date_of_birth) {
            return null;
        }

        $visitDateKampala = ($visit->checked_in_at ?? $visit->visited_at ?? now())
            ->copy()
            ->setTimezone(ClinicTime::ZONE)
            ->startOfDay();

        $dob = CarbonImmutable::parse($patient->date_of_birth->format('Y-m-d'), ClinicTime::ZONE)->startOfDay();
        if ($dob->greaterThan($visitDateKampala)) {
            return 0;
        }

        return (int) $dob->diffInYears($visitDateKampala);
    }

    /**
     * Return structured form status and metadata for GET /visits/{visit}/insurance-form and VisitBillingService.
     *
     * @return array<string, mixed>
     */
    public function getFormSummary(Visit $visit): array
    {
        $visit->loadMissing([
            'patient',
            'activeInsuranceVisitForm.generatedBy',
            'activeInsuranceVisitForm.signatureReceivedBy',
        ]);

        $activeInvoices = $this->activeInvoicesForVisit($visit);
        $insurerTotal = (int) $activeInvoices->sum('insurance_amount');
        $settings = Setting::getAllAsClinicArray();
        $adultAge = (int) ($settings['patient_adult_age'] ?? 18);
        $age = $this->patientAgeOnVisitDate($visit);
        $isMinor = $age !== null && $age < $adultAge;

        if ($insurerTotal <= 0) {
            return [
                'needed' => false,
                'insurer_total' => 0,
                'form_status' => 'not_needed',
                'bill_changed_since_print' => false,
                'patient_age_on_visit' => $age,
                'patient_adult_age' => $adultAge,
                'patient_is_minor' => $isMinor,
                'form' => null,
            ];
        }

        $form = $visit->activeInsuranceVisitForm;
        $liveHash = $this->computeTotalsHash($visit, $activeInvoices);
        $printedHash = $form?->snapshot['totals_hash'] ?? null;
        $billChanged = $form !== null
            && $form->status === InsuranceVisitForm::STATUS_PENDING_SIGNATURE
            && $printedHash !== null
            && $printedHash !== $liveHash;

        $status = $form ? $form->status : 'not_printed';

        return [
            'needed' => true,
            'insurer_total' => $insurerTotal,
            'form_status' => $status,
            'bill_changed_since_print' => $billChanged,
            'patient_age_on_visit' => $age,
            'patient_adult_age' => $adultAge,
            'patient_is_minor' => $isMinor,
            'form' => $form ? $this->formatForm($form) : null,
        ];
    }

    /**
     * Generate or refresh the Insurance Visit Form for PDF printing.
     * - Creates form record if missing (IVF-000001).
     * - While pending_signature, regenerates snapshot from current invoices on every print.
     * - Once signed, returns the stored snapshot with is_signed_copy = true.
     * - Audits every print event.
     *
     * @return array{form: InsuranceVisitForm, snapshot: array<string, mixed>, is_signed_copy: bool}
     */
    public function generateOrRefreshForPrint(Visit $visit, User $actor): array
    {
        if (! in_array($actor->role, [Role::Admin, Role::Receptionist, Role::Accountant], true)) {
            throw new HttpException(403, 'You do not have permission to access insurance visit forms.');
        }

        return DB::transaction(function () use ($visit, $actor) {
            $lockedVisit = Visit::with([
                'patient',
                'dentist',
                'appointment',
                'insuranceCardSeenBy',
                'patientInsurance.provider',
            ])->whereKey($visit->id)->lockForUpdate()->firstOrFail();

            $activeInvoices = $this->activeInvoicesForVisit($lockedVisit);
            $insurerTotal = (int) $activeInvoices->sum('insurance_amount');

            if ($insurerTotal <= 0) {
                throw new HttpException(409, 'This visit has no insurance share.');
            }

            $existing = InsuranceVisitForm::query()
                ->where('visit_id', $lockedVisit->id)
                ->where('status', '!=', InsuranceVisitForm::STATUS_VOID)
                ->lockForUpdate()
                ->latest('id')
                ->first();

            if ($existing && $existing->status === InsuranceVisitForm::STATUS_SIGNED) {
                AuditLog::record(
                    action: 'insurance_form_printed',
                    auditableType: 'InsuranceVisitForm',
                    auditableId: $existing->id,
                    newValues: [
                        'visit_id' => $lockedVisit->id,
                        'form_number' => $existing->form_number,
                        'signed_copy' => true,
                        'user_id' => $actor->id,
                    ],
                    isFinancial: true
                );

                return [
                    'form' => $existing->load(['generatedBy', 'signatureReceivedBy']),
                    'snapshot' => $existing->snapshot,
                    'is_signed_copy' => true,
                ];
            }

            $formNumber = $existing
                ? $existing->form_number
                : $this->sequences->next('insurance_visit_form', 'IVF-', 6, 1);

            $snapshot = $this->buildSnapshot($lockedVisit, $activeInvoices, $formNumber);
            $policyId = $this->resolveVisitPolicyId($lockedVisit, $activeInvoices);

            if ($existing) {
                $oldHash = $existing->snapshot['totals_hash'] ?? null;
                $existing->update([
                    'patient_insurance_id' => $policyId,
                    'generated_by' => $actor->id,
                    'generated_at' => now(),
                    'snapshot' => $snapshot,
                ]);
                $form = $existing->fresh(['generatedBy', 'signatureReceivedBy']);
            } else {
                $oldHash = null;
                $form = InsuranceVisitForm::create([
                    'visit_id' => $lockedVisit->id,
                    'form_number' => $formNumber,
                    'patient_insurance_id' => $policyId,
                    'status' => InsuranceVisitForm::STATUS_PENDING_SIGNATURE,
                    'generated_by' => $actor->id,
                    'generated_at' => now(),
                    'snapshot' => $snapshot,
                ])->load(['generatedBy', 'signatureReceivedBy']);
            }

            AuditLog::record(
                action: 'insurance_form_printed',
                auditableType: 'InsuranceVisitForm',
                auditableId: $form->id,
                oldValues: $oldHash ? ['totals_hash' => $oldHash] : null,
                newValues: [
                    'visit_id' => $lockedVisit->id,
                    'form_number' => $form->form_number,
                    'signed_copy' => false,
                    'insurer_total' => $insurerTotal,
                    'totals_hash' => $snapshot['totals_hash'],
                    'user_id' => $actor->id,
                ],
                isFinancial: true
            );

            return [
                'form' => $form,
                'snapshot' => $snapshot,
                'is_signed_copy' => false,
            ];
        });
    }

    /**
     * Mark a printed Insurance Visit Form as signed (Receptionist, Admin).
     *
     * @param  array<string, mixed>  $data
     */
    public function markSigned(Visit $visit, User $actor, array $data, ?UploadedFile $scan = null): InsuranceVisitForm
    {
        if (! in_array($actor->role, [Role::Admin, Role::Receptionist], true)) {
            throw new HttpException(403, 'Only Receptionist or Admin can mark an insurance form as signed.');
        }

        // Validate scan before entering DB transaction so invalid uploads fail fast
        $storedScan = null;
        if ($scan !== null) {
            if (! $scan->isValid()) {
                throw new HttpException(422, 'The uploaded scan file is invalid.');
            }
            $size = (int) $scan->getSize();
            if ($size <= 0 || $size > self::MAX_SCAN_BYTES) {
                throw new HttpException(422, 'The scan file must be 5 MB or smaller.');
            }

            $finfo = new \finfo(FILEINFO_MIME_TYPE);
            $detectedMime = $finfo->file($scan->getRealPath()) ?: $scan->getMimeType();
            if (! is_string($detectedMime) || ! array_key_exists($detectedMime, self::ALLOWED_SCAN_MIMES)) {
                throw new HttpException(422, 'Scan must be a JPG, PNG, or PDF file.');
            }

            $ext = self::ALLOWED_SCAN_MIMES[$detectedMime];
            $filename = Str::uuid()->toString() . '.' . $ext;
            $relativePath = "private/insurance-forms/{$filename}";
            $contents = file_get_contents($scan->getRealPath());
            if ($contents === false) {
                throw new HttpException(422, 'Could not read the uploaded scan file.');
            }
            Storage::disk('local')->put($relativePath, $contents);
            $storedScan = [
                'path' => $relativePath,
                'mime' => $detectedMime,
                'size' => $size,
            ];
        }

        try {
            return DB::transaction(function () use ($visit, $actor, $data, $storedScan) {
                $lockedVisit = Visit::with('patient')->whereKey($visit->id)->lockForUpdate()->firstOrFail();

                $activeInvoices = $this->activeInvoicesForVisit($lockedVisit);
                $insurerTotal = (int) $activeInvoices->sum('insurance_amount');
                if ($insurerTotal <= 0) {
                    throw new HttpException(409, 'This visit has no insurance share.');
                }

                $form = InsuranceVisitForm::query()
                    ->where('visit_id', $lockedVisit->id)
                    ->where('status', '!=', InsuranceVisitForm::STATUS_VOID)
                    ->lockForUpdate()
                    ->latest('id')
                    ->first();

                if (! $form) {
                    throw new HttpException(409, 'Print the insurance visit form before marking it as signed.');
                }

                if ($form->status === InsuranceVisitForm::STATUS_SIGNED) {
                    throw new HttpException(409, 'This insurance visit form has already been signed.');
                }

                $liveHash = $this->computeTotalsHash($lockedVisit, $activeInvoices);
                $printedHash = $form->snapshot['totals_hash'] ?? null;
                if ($printedHash !== $liveHash) {
                    throw new HttpException(409, 'The bill changed after this form was printed. Print it again.');
                }

                $settings = Setting::getAllAsClinicArray();
                $adultAge = (int) ($settings['patient_adult_age'] ?? 18);
                $age = $this->patientAgeOnVisitDate($lockedVisit);
                $isMinor = $age !== null && $age < $adultAge;

                $signerType = (string) ($data['signer_type'] ?? '');
                if (! in_array($signerType, [InsuranceVisitForm::SIGNER_PATIENT, InsuranceVisitForm::SIGNER_GUARDIAN], true)) {
                    throw new HttpException(422, 'Choose whether the form was signed by the patient or a guardian.');
                }

                if ($isMinor && $signerType !== InsuranceVisitForm::SIGNER_GUARDIAN) {
                    throw new HttpException(
                        422,
                        "Patients under {$adultAge} years old must have a parent or legal guardian sign the form."
                    );
                }

                $guardianName = null;
                $guardianRelationship = null;
                $guardianPhone = null;

                if ($signerType === InsuranceVisitForm::SIGNER_GUARDIAN) {
                    $guardianName = trim((string) ($data['guardian_name'] ?? ''));
                    $guardianRelationship = trim((string) ($data['guardian_relationship'] ?? ''));
                    $rawPhone = trim((string) ($data['guardian_phone'] ?? ''));

                    if ($guardianName === '') {
                        throw new HttpException(422, 'Guardian name is required.');
                    }
                    if ($guardianRelationship === '') {
                        throw new HttpException(422, 'Guardian relationship is required.');
                    }
                    if ($rawPhone === '' || ! UgandaPhone::isValid($rawPhone)) {
                        throw new HttpException(422, 'Enter a valid Ugandan phone number for the guardian (e.g. +256 772 123 456).');
                    }
                    $guardianPhone = UgandaPhone::normalize($rawPhone);
                }

                // Signed date/time: default now, never in the future
                if (! empty($data['signed_at'])) {
                    $rawSigned = trim((string) $data['signed_at']);
                    $signedAt = preg_match('/^\d{4}-\d{2}-\d{2}$/', $rawSigned)
                        ? CarbonImmutable::parse($rawSigned, ClinicTime::ZONE)->startOfDay()
                        : CarbonImmutable::parse($rawSigned, ClinicTime::ZONE);

                    if ($signedAt->greaterThan(ClinicTime::now())) {
                        throw new HttpException(422, 'Signed date cannot be in the future.');
                    }
                    $signedAtUtc = $signedAt->setTimezone('UTC');
                } else {
                    $signedAtUtc = now();
                }

                $oldStatus = $form->status;

                $form->update([
                    'status' => InsuranceVisitForm::STATUS_SIGNED,
                    'signed_at' => $signedAtUtc,
                    'signer_type' => $signerType,
                    'guardian_name' => $guardianName,
                    'guardian_relationship' => $guardianRelationship,
                    'guardian_phone' => $guardianPhone,
                    'signature_received_by' => $actor->id,
                    'scan_path' => $storedScan['path'] ?? $form->scan_path,
                    'scan_mime' => $storedScan['mime'] ?? $form->scan_mime,
                    'scan_size' => $storedScan['size'] ?? $form->scan_size,
                ]);

                AuditLog::record(
                    action: 'insurance_form_signed',
                    auditableType: 'InsuranceVisitForm',
                    auditableId: $form->id,
                    oldValues: ['status' => $oldStatus],
                    newValues: [
                        'visit_id' => $lockedVisit->id,
                        'form_number' => $form->form_number,
                        'status' => InsuranceVisitForm::STATUS_SIGNED,
                        'signer_type' => $signerType,
                        'guardian_name' => $guardianName,
                        'guardian_relationship' => $guardianRelationship,
                        'has_scan' => $form->scan_path !== null,
                        'user_id' => $actor->id,
                    ],
                    isFinancial: true
                );

                return $form->fresh(['generatedBy', 'signatureReceivedBy']);
            });
        } catch (\Throwable $e) {
            if ($storedScan !== null) {
                Storage::disk('local')->delete($storedScan['path']);
            }
            throw $e;
        }
    }

    /**
     * Void a signed (or pending) form (Admin only) with a required reason,
     * allowing a new form to be generated afterward.
     */
    public function voidForm(Visit $visit, User $actor, string $reason): InsuranceVisitForm
    {
        if ($actor->role !== Role::Admin) {
            throw new HttpException(403, 'Only an Admin can void an insurance visit form.');
        }

        $cleanReason = trim($reason);
        if (mb_strlen($cleanReason) < 3) {
            throw new HttpException(422, 'A reason is required to void this insurance form.');
        }

        return DB::transaction(function () use ($visit, $actor, $cleanReason) {
            $lockedVisit = Visit::whereKey($visit->id)->lockForUpdate()->firstOrFail();

            $form = InsuranceVisitForm::query()
                ->where('visit_id', $lockedVisit->id)
                ->where('status', '!=', InsuranceVisitForm::STATUS_VOID)
                ->lockForUpdate()
                ->latest('id')
                ->first();

            if (! $form) {
                throw new HttpException(409, 'No active insurance visit form exists for this visit.');
            }

            $oldStatus = $form->status;
            $form->update([
                'status' => InsuranceVisitForm::STATUS_VOID,
                'void_reason' => $cleanReason,
                'voided_by' => $actor->id,
                'voided_at' => now(),
            ]);

            AuditLog::record(
                action: 'insurance_form_voided',
                auditableType: 'InsuranceVisitForm',
                auditableId: $form->id,
                oldValues: ['status' => $oldStatus],
                newValues: [
                    'visit_id' => $lockedVisit->id,
                    'form_number' => $form->form_number,
                    'status' => InsuranceVisitForm::STATUS_VOID,
                    'reason' => $cleanReason,
                    'user_id' => $actor->id,
                ],
                isFinancial: true
            );

            return $form->fresh(['generatedBy', 'signatureReceivedBy', 'voidedBy']);
        });
    }

    /**
     * List insured visits whose insurance visit form is missing or pending_signature.
     *
     * @return array<int, array<string, mixed>>
     */
    public function listUnsignedForms(?string $from = null, ?string $to = null, ?int $providerId = null): array
    {
        $query = Visit::query()
            ->with([
                'patient',
                'dentist',
                'invoices' => fn ($q) => $q->with(['items', 'insuranceSnapshot'])
                    ->whereNotIn('status', [Invoice::STATUS_VOID, Invoice::STATUS_ABANDONED]),
                'consultationInvoice' => fn ($q) => $q->with(['items', 'insuranceSnapshot']),
                'activeInsuranceVisitForm',
            ])
            ->whereNotIn('status', [Visit::STATUS_CANCELLED, Visit::STATUS_LEFT_WITHOUT_BEING_SEEN])
            ->where(function ($q) {
                $q->whereHas('invoices', fn ($iq) => $iq
                    ->whereNotIn('status', [Invoice::STATUS_VOID, Invoice::STATUS_ABANDONED])
                    ->where('insurance_amount', '>', 0))
                    ->orWhereHas('consultationInvoice', fn ($iq) => $iq
                        ->whereNotIn('status', [Invoice::STATUS_VOID, Invoice::STATUS_ABANDONED])
                        ->where('insurance_amount', '>', 0));
            })
            ->whereDoesntHave('insuranceVisitForms', fn ($fq) => $fq->where('status', InsuranceVisitForm::STATUS_SIGNED))
            ->orderByDesc('checked_in_at')
            ->orderByDesc('id');

        if ($from) {
            [$fromUtc] = ClinicTime::rangeBoundsUtc($from, $from);
            $query->whereRaw('COALESCE(checked_in_at, visited_at) >= ?', [$fromUtc->toDateTimeString()]);
        }
        if ($to) {
            [, $toUtc] = ClinicTime::rangeBoundsUtc($to, $to);
            $query->whereRaw('COALESCE(checked_in_at, visited_at) <= ?', [$toUtc->toDateTimeString()]);
        }

        $todayKampala = CarbonImmutable::parse(ClinicTime::today()['date'], ClinicTime::ZONE)->startOfDay();
        $rows = [];

        foreach ($query->get() as $visit) {
            $activeInvoices = $this->activeInvoicesForVisit($visit);
            $insurerAmount = (int) $activeInvoices->sum('insurance_amount');
            if ($insurerAmount <= 0) {
                continue;
            }

            $primaryInsuredInv = $activeInvoices
                ->filter(fn (Invoice $inv) => (int) $inv->insurance_amount > 0)
                ->sortByDesc(fn (Invoice $inv) => $inv->invoice_type === Invoice::TYPE_TREATMENT ? 2 : 1)
                ->first();

            $snap = $primaryInsuredInv?->insuranceSnapshot;
            $provId = $snap?->insurance_provider_id ?? $primaryInsuredInv?->insurance_provider_id;
            $provName = $snap?->provider_name ?? $primaryInsuredInv?->insurance_provider_name ?? 'Insurance';

            if ($providerId !== null && (int) $provId !== $providerId) {
                continue;
            }

            $visitDt = ($visit->checked_in_at ?? $visit->visited_at ?? $visit->created_at)
                ->copy()
                ->setTimezone(ClinicTime::ZONE);
            $visitDay = CarbonImmutable::parse($visitDt->format('Y-m-d'), ClinicTime::ZONE)->startOfDay();
            $daysWaiting = max(0, (int) $visitDay->diffInDays($todayKampala, false));

            $form = $visit->activeInsuranceVisitForm;
            $liveHash = $this->computeTotalsHash($visit, $activeInvoices);
            $billChanged = $form !== null
                && $form->status === InsuranceVisitForm::STATUS_PENDING_SIGNATURE
                && ($form->snapshot['totals_hash'] ?? null) !== $liveHash;

            $rows[] = [
                'visit_id' => $visit->id,
                'visit_date' => $visitDt->format('Y-m-d'),
                'visit_datetime' => $visitDt->toIso8601String(),
                'visit_status' => $visit->status,
                'patient_id' => $visit->patient_id,
                'patient_name' => $visit->patient?->full_name ?? '',
                'patient_number' => $visit->patient?->patient_number ?? '',
                'dentist_name' => $visit->dentist?->name ?? '',
                'insurance_provider_id' => $provId,
                'insurance_provider_name' => $provName,
                'member_number' => $snap?->member_number,
                'insurer_amount' => $insurerAmount,
                'form_id' => $form?->id,
                'form_number' => $form?->form_number,
                'form_status' => $form ? $form->status : 'not_printed',
                'bill_changed_since_print' => $billChanged,
                'days_waiting' => $daysWaiting,
            ];
        }

        return $rows;
    }

    /**
     * Format an InsuranceVisitForm model for API responses.
     *
     * @return array<string, mixed>
     */
    public function formatForm(InsuranceVisitForm $form): array
    {
        $fmt = fn ($dt) => $dt ? $dt->copy()->setTimezone(ClinicTime::ZONE)->toIso8601String() : null;

        return [
            'id' => $form->id,
            'visit_id' => $form->visit_id,
            'form_number' => $form->form_number,
            'patient_insurance_id' => $form->patient_insurance_id,
            'status' => $form->status,
            'generated_at' => $fmt($form->generated_at),
            'generated_by_name' => $form->generatedBy?->name,
            'signed_at' => $fmt($form->signed_at),
            'signer_type' => $form->signer_type,
            'guardian_name' => $form->guardian_name,
            'guardian_relationship' => $form->guardian_relationship,
            'guardian_phone' => $form->guardian_phone,
            'signature_received_by_name' => $form->signatureReceivedBy?->name,
            'has_scan' => $form->scan_path !== null,
            'scan_mime' => $form->scan_mime,
            'scan_size' => $form->scan_size,
            'void_reason' => $form->void_reason,
            'voided_at' => $fmt($form->voided_at),
            'declaration_version' => $form->snapshot['declaration']['version'] ?? null,
            'totals_hash' => $form->snapshot['totals_hash'] ?? null,
        ];
    }

    /**
     * Build the immutable snapshot JSON for printing an Insurance Visit Form.
     * Never contains diagnosis or clinical notes — only service/medicine names and billing figures.
     *
     * @param  Collection<int, Invoice>  $activeInvoices
     * @return array<string, mixed>
     */
    private function buildSnapshot(Visit $visit, Collection $activeInvoices, string $formNumber): array
    {
        $settings = Setting::getAllAsClinicArray();
        $adultAge = (int) ($settings['patient_adult_age'] ?? 18);
        $declarationText = (string) ($settings['insurance_declaration_text'] ?? Setting::DEFAULT_INSURANCE_DECLARATION_TEXT);
        $declarationVersion = (int) ($settings['insurance_declaration_version'] ?? 1);

        $visitDt = ($visit->checked_in_at ?? $visit->visited_at ?? now())->copy()->setTimezone(ClinicTime::ZONE);
        $age = $this->patientAgeOnVisitDate($visit);
        $isMinor = $age !== null && $age < $adultAge;

        $guardianSentence = "I sign on behalf of the patient, who is under {$adultAge} years old, and I am the patient's parent or legal guardian.";

        // Pick policy details from the billing-time InvoiceInsurance snapshot first (treatment over consultation),
        // falling back to visit.patientInsurance so later edits never drift an already-billed snapshot.
        $primaryInsuredInv = $activeInvoices
            ->filter(fn (Invoice $inv) => (int) $inv->insurance_amount > 0)
            ->sortByDesc(fn (Invoice $inv) => $inv->invoice_type === Invoice::TYPE_TREATMENT ? 2 : 1)
            ->first();

        /** @var ?InvoiceInsurance $invSnap */
        $invSnap = $primaryInsuredInv?->insuranceSnapshot;
        /** @var ?PatientInsurance $livePolicy */
        $livePolicy = $visit->patientInsurance ?? $primaryInsuredInv?->patientInsurance;

        $insuranceBlock = [
            'provider_name' => $invSnap?->provider_name ?? $primaryInsuredInv?->insurance_provider_name ?? $livePolicy?->provider?->name ?? 'Insurance',
            'member_number' => $invSnap?->member_number ?? $livePolicy?->member_number,
            'policy_number' => $invSnap?->policy_number ?? $livePolicy?->policy_number,
            'scheme_name' => $invSnap?->scheme_name ?? $livePolicy?->scheme_name,
            'employer_name' => $invSnap?->employer_name ?? $livePolicy?->employer_name,
            'valid_to' => $livePolicy?->valid_to?->format('Y-m-d'),
            'relationship_to_principal' => $invSnap?->relationship_to_principal ?? $livePolicy?->relationship_to_principal ?? PatientInsurance::REL_SELF,
            'principal_name' => $invSnap?->principal_name ?? $livePolicy?->principal_name,
            'principal_member_number' => $invSnap?->principal_member_number ?? $livePolicy?->principal_member_number,
            'copay_percent' => $invSnap?->copay_percent,
        ];

        $lines = [];
        foreach ($activeInvoices as $inv) {
            foreach ($inv->items->sortBy('id') as $item) {
                $lines[] = [
                    'invoice_number' => $inv->invoice_number,
                    'invoice_type' => $inv->invoice_type,
                    'description' => $item->description,
                    'tooth_number' => $item->tooth_number,
                    'quantity' => (int) $item->quantity,
                    'unit_price' => (int) $item->unit_price,
                    'line_total' => (int) $item->line_total,
                    'coverage_status' => $item->coverage_status ?? 'not_applicable',
                    'insurer_amount' => (int) $item->insurer_amount,
                    'patient_amount' => (int) ($item->patient_amount ?? $item->line_total),
                ];
            }
        }

        $totalBill = (int) $activeInvoices->sum('subtotal');
        $discount = (int) $activeInvoices->sum('discount_amount');
        $insurerShare = (int) $activeInvoices->sum('insurance_amount');
        $patientCopay = (int) $activeInvoices->sum('total');
        $amountPaid = (int) $activeInvoices->sum('amount_paid');
        $balance = (int) $activeInvoices->sum('balance');

        $patient = $visit->patient;

        return [
            'form_number' => $formNumber,
            'visit_id' => $visit->id,
            'visit_date_iso' => $visitDt->format('Y-m-d'),
            'visit_date_display' => $visitDt->format('d M Y'),
            'generated_at_display' => ClinicTime::now()->format('d M Y, H:i') . ' EAT',
            'clinic' => [
                'name' => $settings['clinic_name'] ?? 'Trust Dental',
                'address' => $settings['address'] ?? 'Mbarara, Uganda',
                'phone' => $settings['phone'] ?? '',
            ],
            'patient' => [
                'id' => $patient?->id,
                'full_name' => $patient?->full_name ?? '',
                'patient_number' => $patient?->patient_number ?? '',
                'date_of_birth' => $patient?->date_of_birth?->format('d M Y'),
                'age' => $age,
                'is_minor' => $isMinor,
                'gender' => $patient?->gender ? ucfirst((string) $patient->gender) : '—',
                'phone' => $patient?->phone ?? '—',
            ],
            'insurance' => $insuranceBlock,
            'card_check' => [
                'card_seen' => $visit->insurance_card_seen_at !== null,
                'checked_by_name' => $visit->insuranceCardSeenBy?->name,
                'checked_at_display' => $visit->insurance_card_seen_at
                    ? $visit->insurance_card_seen_at->copy()->setTimezone(ClinicTime::ZONE)->format('d M Y, H:i') . ' EAT'
                    : null,
            ],
            'visit' => [
                'dentist_name' => $visit->dentist?->name ?? '—',
                // Non-clinical reason from booking/appointment only; never diagnosis or clinical notes
                'reason' => $visit->appointment?->reason ?: 'Dental visit',
            ],
            'lines' => $lines,
            'money' => [
                'total_bill' => $totalBill,
                'discount' => $discount,
                'insurer_share' => $insurerShare,
                'patient_copay' => $patientCopay,
                'amount_paid' => $amountPaid,
                'balance' => $balance,
            ],
            'declaration' => [
                'text' => $declarationText,
                'version' => $declarationVersion,
                'guardian_sentence' => $guardianSentence,
                'patient_adult_age' => $adultAge,
            ],
            'totals_hash' => $this->computeTotalsHash($visit, $activeInvoices),
        ];
    }

    /**
     * @param  Collection<int, Invoice>  $activeInvoices
     */
    private function resolveVisitPolicyId(Visit $visit, Collection $activeInvoices): ?int
    {
        if ($visit->patient_insurance_id) {
            return (int) $visit->patient_insurance_id;
        }

        $invWithPolicy = $activeInvoices
            ->filter(fn (Invoice $inv) => $inv->patient_insurance_id !== null)
            ->sortByDesc(fn (Invoice $inv) => $inv->invoice_type === Invoice::TYPE_TREATMENT ? 2 : 1)
            ->first();

        return $invWithPolicy ? (int) $invWithPolicy->patient_insurance_id : null;
    }

    /**
     * Load the clinic logo as a base64 data URI for DomPDF (matching prescription PDF pattern).
     */
    public static function resolveClinicLogoDataUri(): ?string
    {
        $candidates = [
            public_path('images/trust-dental-logo.png'),
            public_path('logo.png'),
            base_path('../frontend/public/logo.png'),
        ];

        foreach ($candidates as $path) {
            if (is_file($path) && is_readable($path)) {
                $raw = file_get_contents($path);
                if ($raw !== false) {
                    return 'data:image/png;base64,' . base64_encode($raw);
                }
            }
        }

        return null;
    }
}
