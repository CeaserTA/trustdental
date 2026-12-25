<?php

namespace App\Services;

use App\Models\InvoiceItem;
use App\Models\InsurerServiceRule;
use App\Models\PatientInsurance;
use App\Models\Service;
use App\Models\Setting;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Single backend source of truth for insurance line-by-line coverage splits.
 *
 * All calculations use whole-shilling integer UGX arithmetic:
 * - Covered line:   insurer_amount = floor(line_total * (100 - copay_percent) / 100)
 *                   patient_amount = line_total - insurer_amount
 * - Excluded line:  insurer_amount = 0, patient_amount = line_total
 * - Discount applies ONLY to the patient's share (cannot exceed subtotal - insurer_total).
 * - Insurer share is always computed on the clinic's normal prices BEFORE any discount.
 */
class CoverageCalculator
{
    public function __construct(
        private readonly RuleResolver $ruleResolver,
    ) {}

    /**
     * Compute per-line and total insurer/patient splits for an eligible patient insurance policy.
     *
     * @param  array<int, array<string, mixed>>  $lines
     * @return array<string, mixed>
     */
    public function calculate(
        PatientInsurance $policy,
        array $lines,
        int $discountAmount = 0,
        ?int $consultationServiceId = null
    ): array {
        if (! $policy->relationLoaded('provider')) {
            $policy->load('provider');
        }

        $eligibility = $policy->eligibility();
        if (! $eligibility['eligible']) {
            throw new HttpException(422, $eligibility['message'] ?? 'This insurance policy is not eligible.');
        }

        $provider = $policy->provider;
        $copayPercent = $policy->copay_percent_override !== null
            ? (int) $policy->copay_percent_override
            : (int) ($provider->default_copay_percent ?? 0);
        $copayPercent = max(0, min(100, $copayPercent));

        if ($consultationServiceId === null) {
            $settings = Setting::getAllAsClinicArray();
            $consultationServiceId = isset($settings['consultation_service_id']) && $settings['consultation_service_id']
                ? (int) $settings['consultation_service_id']
                : null;
        }

        $serviceIds = collect($lines)
            ->pluck('service_id')
            ->filter()
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values();

        $servicesById = $serviceIds->isNotEmpty()
            ? Service::query()->whereIn('id', $serviceIds)->get()->keyBy('id')
            : collect();

        $subtotal = 0;
        $insurerTotal = 0;
        $patientBeforeDiscount = 0;
        $computedLines = [];

        foreach ($lines as $line) {
            $qty = max(1, (int) ($line['quantity'] ?? 1));
            $unit = max(0, (int) ($line['unit_price'] ?? 0));
            $lineTotal = $qty * $unit;
            $subtotal += $lineTotal;

            $serviceId = isset($line['service_id']) && $line['service_id'] !== ''
                ? (int) $line['service_id']
                : null;
            /** @var ?Service $service */
            $service = $serviceId !== null ? $servicesById->get($serviceId) : null;

            $covered = true;
            $ruleSource = 'default';

            if ($service !== null) {
                $resolved = $this->ruleResolver->resolve($provider->id, $service);
                if ($resolved['source'] === 'service' || $resolved['source'] === 'category') {
                    // Explicit service or category rule always wins over provider defaults
                    $covered = $resolved['coverage'] === InsurerServiceRule::COVERAGE_COVERED;
                    $ruleSource = $resolved['source'];
                } else {
                    $covered = $this->defaultCoverageForLine($provider, $service, $line, $consultationServiceId);
                    $ruleSource = 'default';
                }
            } else {
                $covered = $this->defaultCoverageForLine($provider, null, $line, $consultationServiceId);
                $ruleSource = 'default';
            }

            if ($covered) {
                $insurerAmount = intdiv($lineTotal * (100 - $copayPercent), 100);
                $patientAmount = $lineTotal - $insurerAmount;
                $coverageStatus = InvoiceItem::COVERAGE_COVERED;
            } else {
                $insurerAmount = 0;
                $patientAmount = $lineTotal;
                $coverageStatus = InvoiceItem::COVERAGE_EXCLUDED;
            }

            $insurerTotal += $insurerAmount;
            $patientBeforeDiscount += $patientAmount;

            $computedLines[] = array_merge($line, [
                'service_id' => $serviceId,
                'quantity' => $qty,
                'unit_price' => $unit,
                'line_total' => $lineTotal,
                'coverage_status' => $coverageStatus,
                'rule_source' => $ruleSource,
                'insurer_amount' => $insurerAmount,
                'patient_amount' => $patientAmount,
            ]);
        }

        $discount = max(0, $discountAmount);
        if ($discount > $patientBeforeDiscount) {
            throw new HttpException(422, sprintf(
                'Discount (UGX %s) cannot exceed the patient\'s share (UGX %s).',
                number_format($discount),
                number_format($patientBeforeDiscount)
            ));
        }

        $patientTotal = $patientBeforeDiscount - $discount;

        return [
            'mode' => 'computed',
            'applied' => true,
            'patient_insurance_id' => $policy->id,
            'insurance_provider_id' => $provider->id,
            'provider_name' => $provider->name,
            'member_number' => $policy->member_number,
            'copay_percent' => $copayPercent,
            'subtotal' => $subtotal,
            'insurer_total' => $insurerTotal,
            'patient_share_before_discount' => $patientBeforeDiscount,
            'discount_amount' => $discount,
            'patient_total' => $patientTotal,
            'lines' => $computedLines,
        ];
    }

    /**
     * Compute a self-pay preview (no insurance applied) in the exact same shape as calculate().
     *
     * @param  array<int, array<string, mixed>>  $lines
     * @return array<string, mixed>
     */
    public function calculateSelfPay(array $lines, int $discountAmount = 0): array
    {
        $subtotal = 0;
        $computedLines = [];

        foreach ($lines as $line) {
            $qty = max(1, (int) ($line['quantity'] ?? 1));
            $unit = max(0, (int) ($line['unit_price'] ?? 0));
            $lineTotal = $qty * $unit;
            $subtotal += $lineTotal;

            $computedLines[] = array_merge($line, [
                'quantity' => $qty,
                'unit_price' => $unit,
                'line_total' => $lineTotal,
                'coverage_status' => InvoiceItem::COVERAGE_NOT_APPLICABLE,
                'rule_source' => 'none',
                'insurer_amount' => 0,
                'patient_amount' => $lineTotal,
            ]);
        }

        $discount = max(0, $discountAmount);
        if ($discount > $subtotal) {
            throw new HttpException(422, sprintf(
                'Discount (UGX %s) cannot exceed the subtotal (UGX %s).',
                number_format($discount),
                number_format($subtotal)
            ));
        }

        return [
            'mode' => 'self_pay',
            'applied' => false,
            'patient_insurance_id' => null,
            'insurance_provider_id' => null,
            'provider_name' => null,
            'member_number' => null,
            'copay_percent' => null,
            'subtotal' => $subtotal,
            'insurer_total' => 0,
            'patient_share_before_discount' => $subtotal,
            'discount_amount' => $discount,
            'patient_total' => $subtotal - $discount,
            'lines' => $computedLines,
        ];
    }

    private function defaultCoverageForLine(
        \App\Models\InsuranceProvider $provider,
        ?Service $service,
        array $line,
        ?int $consultationServiceId
    ): bool {
        $kind = $line['kind'] ?? null;

        $isConsultation = ($service !== null && (
            $service->item_type === Service::TYPE_CONSULTATION
            || ($consultationServiceId !== null && (int) $service->id === $consultationServiceId)
        )) || $kind === 'consultation';

        if ($isConsultation) {
            return (bool) $provider->covers_consultation;
        }

        $isMedicine = ($service !== null && $service->item_type === Service::TYPE_MEDICINE)
            || $kind === 'medicine';

        if ($isMedicine) {
            return (bool) $provider->covers_medicines;
        }

        return true;
    }
}
