<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>Insurance Visit Form {{ $snapshot['form_number'] }}</title>
    <style>
        body { font-family: DejaVu Sans, sans-serif; font-size: 10px; color: #0f172a; margin: 18px 22px; line-height: 1.38; }
        .header { display: table; width: 100%; border-bottom: 2px solid #1f8a2e; padding-bottom: 8px; margin-bottom: 10px; }
        .header-left { display: table-cell; vertical-align: middle; width: 56px; }
        .header-mid { display: table-cell; vertical-align: middle; }
        .header-right { display: table-cell; vertical-align: middle; text-align: right; }
        .logo { width: 46px; height: 46px; object-fit: contain; }
        .clinic-name { font-size: 15px; font-weight: bold; color: #1f8a2e; }
        .clinic-meta { font-size: 9px; color: #475569; margin-top: 2px; }
        .form-title { font-size: 13px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.4px; color: #0f172a; }
        .form-meta { font-size: 9px; color: #475569; margin-top: 2px; }
        .signed-stamp { display: inline-block; margin-top: 4px; padding: 2px 7px; font-size: 8.5px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.5px; color: #166520; background: #f0fdf4; border: 1px solid #1f8a2e; border-radius: 3px; }
        .section-heading { font-size: 9.5px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.4px; color: #1f8a2e; border-bottom: 1px solid #cbd5e1; padding-bottom: 2px; margin: 10px 0 5px; }
        table.info { width: 100%; border-collapse: collapse; margin-bottom: 4px; }
        table.info td { padding: 3px 6px; font-size: 9.5px; vertical-align: top; }
        table.info td.label { color: #64748b; width: 18%; font-weight: bold; }
        table.info td.val { color: #0f172a; width: 32%; }
        table.lines { width: 100%; border-collapse: collapse; margin-top: 4px; }
        table.lines th { background: #f1f5f9; border: 1px solid #cbd5e1; padding: 5px 6px; text-align: left; font-size: 8.5px; text-transform: uppercase; color: #334155; }
        table.lines td { border: 1px solid #e2e8f0; padding: 5px 6px; font-size: 9.2px; vertical-align: top; }
        .num { text-align: right; font-variant-numeric: tabular-nums; }
        .center { text-align: center; }
        .tag-excluded { display: inline-block; padding: 1px 5px; font-size: 8px; font-weight: bold; color: #b42329; background: #fef2f2; border: 1px solid #fecaca; border-radius: 3px; }
        .tag-covered { display: inline-block; padding: 1px 5px; font-size: 8px; color: #166520; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 3px; }
        table.summary { width: 52%; margin-left: auto; margin-top: 8px; border-collapse: collapse; }
        table.summary td { padding: 3px 6px; font-size: 9.5px; border-bottom: 1px solid #e2e8f0; }
        table.summary tr.emph td { font-weight: bold; border-top: 1px solid #334155; border-bottom: 1px solid #334155; background: #f8fafc; }
        .decl-box { margin-top: 10px; border: 1px solid #cbd5e1; background: #f8fafc; padding: 7px 9px; font-size: 9px; color: #1e293b; }
        .decl-guardian { margin-top: 5px; font-weight: bold; color: #0f172a; }
        .decl-version { margin-top: 4px; font-size: 8px; color: #64748b; }
        .sig-grid { width: 100%; border-collapse: collapse; margin-top: 10px; }
        .sig-grid td { width: 50%; vertical-align: top; padding: 6px 8px; border: 1px solid #cbd5e1; }
        .sig-heading { font-size: 8.5px; font-weight: bold; text-transform: uppercase; color: #334155; margin-bottom: 6px; }
        .sig-field { margin-bottom: 8px; font-size: 9px; }
        .sig-line { display: inline-block; border-bottom: 1px solid #475569; min-width: 150px; padding-bottom: 1px; }
        .footer { margin-top: 10px; border-top: 1px solid #e2e8f0; padding-top: 5px; font-size: 8px; color: #64748b; text-align: center; }
    </style>
</head>
<body>
    @php
        $clinic = $snapshot['clinic'] ?? [];
        $patient = $snapshot['patient'] ?? [];
        $ins = $snapshot['insurance'] ?? [];
        $card = $snapshot['card_check'] ?? [];
        $visitInfo = $snapshot['visit'] ?? [];
        $money = $snapshot['money'] ?? [];
        $decl = $snapshot['declaration'] ?? [];
        $isMinor = !empty($patient['is_minor']);
        $isGuardianSigner = $isMinor || ($form->signer_type === 'guardian');
        $rel = $ins['relationship_to_principal'] ?? 'self';
    @endphp

    <div class="header">
        @if($logoDataUri)
            <div class="header-left">
                <img src="{{ $logoDataUri }}" alt="Clinic logo" class="logo">
            </div>
        @endif
        <div class="header-mid">
            <div class="clinic-name">{{ $clinic['name'] ?? 'Trust Dental Clinic' }}</div>
            <div class="clinic-meta">
                {{ $clinic['address'] ?? 'Mbarara, Uganda' }}
                @if(!empty($clinic['phone'])) &bull; {{ $clinic['phone'] }} @endif
            </div>
        </div>
        <div class="header-right">
            <div class="form-title">Insurance Visit Form</div>
            <div class="form-meta">
                Form #: <strong>{{ $snapshot['form_number'] }}</strong><br>
                Visit date: <strong>{{ $snapshot['visit_date_display'] ?? '' }}</strong>
            </div>
            @if($isSignedCopy)
                <div class="signed-stamp">Signed Copy</div>
            @endif
        </div>
    </div>

    <div class="section-heading">1. Patient Details</div>
    <table class="info">
        <tr>
            <td class="label">Full name</td>
            <td class="val"><strong>{{ $patient['full_name'] ?? '—' }}</strong></td>
            <td class="label">Patient number</td>
            <td class="val">{{ $patient['patient_number'] ?? '—' }}</td>
        </tr>
        <tr>
            <td class="label">Date of birth &amp; age</td>
            <td class="val">
                {{ $patient['date_of_birth'] ?? '—' }}
                @if(isset($patient['age']) && $patient['age'] !== null)
                    ({{ $patient['age'] }} yrs)
                @endif
            </td>
            <td class="label">Gender</td>
            <td class="val">{{ $patient['gender'] ?? '—' }}</td>
        </tr>
        <tr>
            <td class="label">Phone</td>
            <td class="val">{{ $patient['phone'] ?? '—' }}</td>
            <td class="label"></td>
            <td class="val"></td>
        </tr>
    </table>

    <div class="section-heading">2. Insurance Details</div>
    <table class="info">
        <tr>
            <td class="label">Insurer</td>
            <td class="val"><strong>{{ $ins['provider_name'] ?? '—' }}</strong></td>
            <td class="label">Member number</td>
            <td class="val">{{ $ins['member_number'] ?? '—' }}</td>
        </tr>
        <tr>
            <td class="label">Policy number</td>
            <td class="val">{{ $ins['policy_number'] ?? '—' }}</td>
            <td class="label">Scheme / Employer</td>
            <td class="val">{{ $ins['scheme_name'] ?: ($ins['employer_name'] ?: '—') }}</td>
        </tr>
        <tr>
            <td class="label">Card valid until</td>
            <td class="val">{{ $ins['valid_to'] ?? 'Not specified' }}</td>
            <td class="label">Relationship</td>
            <td class="val">{{ ucfirst((string) $rel) }}</td>
        </tr>
    </table>

    @if($rel !== 'self')
        <div class="section-heading">3. Main Member Details</div>
        <table class="info">
            <tr>
                <td class="label">Main member name</td>
                <td class="val">{{ $ins['principal_name'] ?? '—' }}</td>
                <td class="label">Member number</td>
                <td class="val">{{ $ins['principal_member_number'] ?? '—' }}</td>
            </tr>
            <tr>
                <td class="label">Employer</td>
                <td class="val">{{ $ins['employer_name'] ?? '—' }}</td>
                <td class="label"></td>
                <td class="val"></td>
            </tr>
        </table>
    @endif

    <div class="section-heading">Card Check &amp; Visit</div>
    <table class="info">
        <tr>
            <td class="label">Card seen</td>
            <td class="val">{{ !empty($card['card_seen']) ? 'Yes' : 'Not recorded' }}</td>
            <td class="label">Checked by / Date</td>
            <td class="val">
                {{ $card['checked_by_name'] ?? '—' }}
                @if(!empty($card['checked_at_display'])) · {{ $card['checked_at_display'] }} @endif
            </td>
        </tr>
        <tr>
            <td class="label">Attending dentist</td>
            <td class="val">{{ $visitInfo['dentist_name'] ?? '—' }}</td>
            <td class="label">Reason for visit</td>
            <td class="val">{{ $visitInfo['reason'] ?? 'Dental visit' }}</td>
        </tr>
    </table>

    <div class="section-heading">Services &amp; Medicines</div>
    <table class="lines">
        <thead>
            <tr>
                <th style="width: 38%;">Item</th>
                <th class="center" style="width: 14%;">Coverage</th>
                <th class="num" style="width: 8%;">Qty</th>
                <th class="num" style="width: 13%;">Amount (UGX)</th>
                <th class="num" style="width: 13%;">Insurer (UGX)</th>
                <th class="num" style="width: 14%;">Patient (UGX)</th>
            </tr>
        </thead>
        <tbody>
            @foreach(($snapshot['lines'] ?? []) as $line)
                <tr>
                    <td>
                        {{ $line['description'] }}
                        @if(!empty($line['tooth_number'])) (Tooth {{ $line['tooth_number'] }}) @endif
                    </td>
                    <td class="center">
                        @if(($line['coverage_status'] ?? '') === 'excluded')
                            <span class="tag-excluded">Not covered</span>
                        @elseif(($line['coverage_status'] ?? '') === 'covered')
                            <span class="tag-covered">Covered</span>
                        @else
                            <span style="color: #64748b;">—</span>
                        @endif
                    </td>
                    <td class="num">{{ $line['quantity'] }}</td>
                    <td class="num">{{ number_format($line['line_total']) }}</td>
                    <td class="num">{{ number_format($line['insurer_amount']) }}</td>
                    <td class="num">{{ number_format($line['patient_amount']) }}</td>
                </tr>
            @endforeach
        </tbody>
    </table>

    <table class="summary">
        <tr>
            <td>Total bill</td>
            <td class="num">UGX {{ number_format($money['total_bill'] ?? 0) }}</td>
        </tr>
        @if(($money['discount'] ?? 0) > 0)
            <tr>
                <td>Discount (patient share)</td>
                <td class="num">- UGX {{ number_format($money['discount']) }}</td>
            </tr>
        @endif
        <tr class="emph">
            <td>Insurer share (claim)</td>
            <td class="num">UGX {{ number_format($money['insurer_share'] ?? 0) }}</td>
        </tr>
        <tr>
            <td>Patient co-pay / payable</td>
            <td class="num">UGX {{ number_format($money['patient_copay'] ?? 0) }}</td>
        </tr>
        <tr>
            <td>Amount paid by patient</td>
            <td class="num">UGX {{ number_format($money['amount_paid'] ?? 0) }}</td>
        </tr>
        <tr>
            <td><strong>Patient balance</strong></td>
            <td class="num"><strong>UGX {{ number_format($money['balance'] ?? 0) }}</strong></td>
        </tr>
    </table>

    <div class="decl-box">
        <div>{{ $decl['text'] ?? '' }}</div>
        @if($isGuardianSigner && !empty($decl['guardian_sentence']))
            <div class="decl-guardian">{{ $decl['guardian_sentence'] }}</div>
        @endif
        <div class="decl-version">Declaration version v{{ $decl['version'] ?? 1 }}</div>
    </div>

    <table class="sig-grid">
        <tr>
            <td>
                @if($isGuardianSigner)
                    <div class="sig-heading">Parent / Guardian Signature</div>
                    <div class="sig-field">
                        Guardian name:
                        <span class="sig-line">{{ $isSignedCopy ? ($form->guardian_name ?? '') : '' }}</span>
                    </div>
                    <div class="sig-field">
                        Relationship:
                        <span class="sig-line">{{ $isSignedCopy ? ($form->guardian_relationship ?? '') : '' }}</span>
                    </div>
                    <div class="sig-field">
                        Phone:
                        <span class="sig-line">{{ $isSignedCopy ? ($form->guardian_phone ?? '') : '' }}</span>
                    </div>
                    <div class="sig-field" style="margin-top: 14px;">
                        Signature: <span class="sig-line">{{ $isSignedCopy ? '[Signed on file]' : '' }}</span>
                    </div>
                    <div class="sig-field">
                        Date: <span class="sig-line">{{ $isSignedCopy ? ($signedAtDisplay ?? '') : '' }}</span>
                    </div>
                @else
                    <div class="sig-heading">Patient Signature</div>
                    <div class="sig-field">
                        Patient name: <strong>{{ $patient['full_name'] ?? '' }}</strong>
                    </div>
                    <div class="sig-field" style="margin-top: 24px;">
                        Signature: <span class="sig-line">{{ $isSignedCopy ? '[Signed on file]' : '' }}</span>
                    </div>
                    <div class="sig-field">
                        Date: <span class="sig-line">{{ $isSignedCopy ? ($signedAtDisplay ?? '') : '' }}</span>
                    </div>
                @endif
            </td>
            <td>
                <div class="sig-heading">Office Use Only</div>
                <div class="sig-field">
                    Received by:
                    <span class="sig-line">{{ $isSignedCopy ? ($form->signatureReceivedBy?->name ?? '') : '' }}</span>
                </div>
                <div class="sig-field" style="margin-top: 14px;">
                    Date received:
                    <span class="sig-line">{{ $isSignedCopy ? ($signedAtDisplay ?? '') : '' }}</span>
                </div>
                <div class="sig-field" style="margin-top: 14px; color: #64748b; font-size: 8.5px;">
                    Printed: {{ $snapshot['generated_at_display'] ?? '' }}<br>
                    Visit #{{ $snapshot['visit_id'] ?? '' }}
                </div>
            </td>
        </tr>
    </table>

    <div class="footer">
        {{ $clinic['name'] ?? 'Trust Dental' }} &bull; Insurance Visit Form {{ $snapshot['form_number'] }}
    </div>
</body>
</html>
