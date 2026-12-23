<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>Prescription RX-{{ $prescription->id }}</title>
    <style>
        body { font-family: DejaVu Sans, sans-serif; font-size: 10px; color: #0f172a; margin: 18px; }
        .header { display: table; width: 100%; border-bottom: 1.5px solid #1f8a2e; padding-bottom: 8px; margin-bottom: 10px; }
        .header-left { display: table-cell; vertical-align: middle; width: 58px; }
        .header-right { display: table-cell; vertical-align: middle; }
        .logo { width: 46px; height: 46px; object-fit: contain; }
        .clinic-name { font-size: 14px; font-weight: bold; color: #1f8a2e; margin: 0; }
        .clinic-meta { font-size: 9px; color: #475569; margin-top: 2px; }
        .rx-title { font-size: 12px; font-weight: bold; letter-spacing: 0.5px; margin: 0 0 8px 0; text-transform: uppercase; color: #0f172a; }
        .meta-table { width: 100%; border-collapse: collapse; margin-bottom: 10px; background: #f8fafc; border: 1px solid #e2e8f0; }
        .meta-table td { padding: 4px 8px; font-size: 9.5px; }
        .meta-label { color: #64748b; font-weight: bold; width: 18%; }
        .rx-table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
        .rx-table th { background: #f1f5f9; border: 1px solid #cbd5e1; padding: 5px 6px; text-align: left; font-size: 9px; text-transform: uppercase; color: #334155; }
        .rx-table td { border: 1px solid #e2e8f0; padding: 6px; vertical-align: top; font-size: 9.5px; }
        .num { text-align: right; font-variant-numeric: tabular-nums; }
        .center { text-align: center; }
        .clinic-tag { display: inline-block; margin-top: 2px; padding: 1px 5px; font-size: 8px; border: 1px solid #86c98f; background: #f0fdf4; color: #166520; border-radius: 3px; }
        .ext-tag { display: inline-block; margin-top: 2px; padding: 1px 5px; font-size: 8px; border: 1px solid #cbd5e1; background: #f8fafc; color: #475569; border-radius: 3px; }
        .notes-box { border: 1px solid #e2e8f0; background: #f8fafc; padding: 7px 9px; margin-bottom: 16px; font-size: 9.5px; }
        .notes-title { font-weight: bold; color: #334155; margin-bottom: 3px; }
        .sig-row { margin-top: 24px; width: 100%; display: table; }
        .sig-cell { display: table-cell; width: 50%; vertical-align: bottom; }
        .sig-line { border-top: 1px solid #334155; width: 180px; padding-top: 4px; font-size: 9px; color: #334155; }
        .footer { margin-top: 14px; border-top: 1px solid #e2e8f0; padding-top: 6px; font-size: 8.5px; color: #64748b; text-align: center; }
    </style>
</head>
<body>
    <div class="header">
        @if($logoDataUri)
            <div class="header-left">
                <img src="{{ $logoDataUri }}" alt="Clinic logo" class="logo">
            </div>
        @endif
        <div class="header-right">
            <div class="clinic-name">{{ $clinic['clinic_name'] ?? 'Trust Dental Clinic' }}</div>
            <div class="clinic-meta">
                {{ $clinic['address'] ?? 'Mbarara, Uganda' }}
                @if(!empty($clinic['phone'])) · {{ $clinic['phone'] }} @endif
            </div>
        </div>
    </div>

    <div class="rx-title">Prescription (Rx #{{ $prescription->id }})</div>

    <table class="meta-table">
        <tr>
            <td class="meta-label">Patient</td>
            <td><strong>{{ $prescription->patient?->full_name ?? '—' }}</strong> ({{ $prescription->patient?->patient_number ?? '—' }})</td>
            <td class="meta-label">Date</td>
            <td>{{ $printedAtKampala->format('d M Y, H:i') }} EAT</td>
        </tr>
        <tr>
            <td class="meta-label">Age</td>
            <td>{{ $patientAge !== null ? $patientAge . ' yrs' : '—' }}</td>
            <td class="meta-label">Prescriber</td>
            <td>{{ $prescription->dentist?->name ?? '—' }}</td>
        </tr>
    </table>

    <table class="rx-table">
        <thead>
            <tr>
                <th class="center" style="width: 6%;">#</th>
                <th style="width: 34%;">Medicine &amp; strength</th>
                <th style="width: 18%;">Dose</th>
                <th style="width: 20%;">Frequency</th>
                <th class="center" style="width: 11%;">Duration</th>
                <th class="num" style="width: 11%;">Qty</th>
            </tr>
        </thead>
        <tbody>
            @foreach($prescription->items as $idx => $item)
                <tr>
                    <td class="center">{{ $idx + 1 }}</td>
                    <td>
                        <strong>{{ $item->medicine_name }}</strong>
                        @if($item->strength) {{ $item->strength }} @endif
                        @if($item->unit) ({{ $item->unit }}) @endif
                        @if($item->instructions)
                            <div style="color: #475569; margin-top: 2px;">{{ $item->instructions }}</div>
                        @endif
                        <div>
                            @if($item->supplied_by_clinic)
                                <span class="clinic-tag">Supplied by the clinic</span>
                            @else
                                <span class="ext-tag">Buy externally</span>
                            @endif
                        </div>
                    </td>
                    <td>{{ $item->dose }}</td>
                    <td>{{ $item->frequency }}</td>
                    <td class="center">{{ $item->duration_days ? $item->duration_days . ' d' : '—' }}</td>
                    <td class="num">{{ $item->quantity }}</td>
                </tr>
            @endforeach
        </tbody>
    </table>

    @if($prescription->notes)
        <div class="notes-box">
            <div class="notes-title">Prescription notes</div>
            <div>{{ $prescription->notes }}</div>
        </div>
    @endif

    <div class="sig-row">
        <div class="sig-cell">
            <div class="sig-line">
                {{ $prescription->dentist?->name ?? 'Dentist' }}<br>
                Prescribing Dentist Signature
            </div>
        </div>
        <div class="sig-cell" style="text-align: right; color: #64748b; font-size: 8.5px;">
            Visit #{{ $prescription->visit_id }}
        </div>
    </div>

    <div class="footer">
        {{ $clinic['invoice_footer'] ?? 'Trust Dental Clinic — You Smile, We Care.' }}
    </div>
</body>
</html>
