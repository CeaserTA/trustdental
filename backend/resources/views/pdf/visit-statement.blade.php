<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>Visit #{{ $statement['visit']->id }} Statement</title>
    <style>
        body { font-family: DejaVu Sans, sans-serif; font-size: {{ $narrow ? '9px' : '11px' }}; color: #0f172a; margin: {{ $narrow ? '8px' : '24px' }}; }
        .center { text-align: center; }
        .clinic { font-size: {{ $narrow ? '13px' : '17px' }}; font-weight: bold; color: #1f8a2e; }
        .subtitle { color: #475569; margin-top: 2px; }
        .rule { border-top: 1px solid #cbd5e1; margin: 10px 0; }
        .dashed { border-top: 1px dashed #94a3b8; margin: 8px 0; }
        .section-title { font-size: {{ $narrow ? '10px' : '12px' }}; font-weight: bold; color: #0f172a; margin: 10px 0 4px; text-transform: uppercase; letter-spacing: 0.4px; }
        table { width: 100%; border-collapse: collapse; }
        th { text-align: left; font-size: {{ $narrow ? '8px' : '10px' }}; color: #475569; border-bottom: 1px solid #cbd5e1; padding: 4px 2px; }
        td { padding: 4px 2px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
        .no-border td { border-bottom: none; padding: 2px 0; }
        .num { text-align: right; font-variant-numeric: tabular-nums; }
        .bold { font-weight: bold; }
        .muted { color: #64748b; }
    </style>
</head>
<body>
    <div class="center">
        <div class="clinic">{{ $clinic['clinic_name'] ?? 'Trust Dental Clinic' }}</div>
        <div class="subtitle">{{ $clinic['address'] ?? 'Mbarara, Uganda' }}</div>
        @if(!empty($clinic['phone']))
            <div class="subtitle">{{ $clinic['phone'] }}</div>
        @endif
        <div style="margin-top: 6px; font-weight: bold;">VISIT STATEMENT</div>
    </div>

    <div class="rule"></div>

    <table class="no-border">
        <tr>
            <td class="bold">Visit #</td>
            <td class="num bold">{{ $statement['visit']->id }}</td>
        </tr>
        <tr>
            <td>Patient</td>
            <td class="num">{{ $statement['visit']->patient?->full_name ?? '' }} ({{ $statement['visit']->patient?->patient_number ?? '' }})</td>
        </tr>
        <tr>
            <td>Visit Date</td>
            <td class="num">{{ $statement['visit_date_kampala'] }}</td>
        </tr>
        <tr>
            <td>Attending Dentist</td>
            <td class="num">{{ $statement['visit']->dentist?->name ?? '' }}</td>
        </tr>
        <tr>
            <td>Printed</td>
            <td class="num">{{ $statement['printed_at_kampala'] }}</td>
        </tr>
        @if(!empty($statement['insurance_summary']))
            <tr>
                <td>Insurer</td>
                <td class="num">{{ $statement['insurance_summary']['provider_name'] }}</td>
            </tr>
            @if(!empty($statement['insurance_summary']['member_number']))
                <tr>
                    <td>Member #</td>
                    <td class="num">{{ $statement['insurance_summary']['member_number'] }}</td>
                </tr>
            @endif
            @if(!empty($statement['insurance_summary']['policy_number']))
                <tr>
                    <td>Policy #</td>
                    <td class="num">{{ $statement['insurance_summary']['policy_number'] }}</td>
                </tr>
            @endif
        @endif
    </table>

    @if($statement['consultation_invoice'])
        @php $cInv = $statement['consultation_invoice']; @endphp
        <div class="section-title">Consultation ({{ $cInv->invoice_number }} — {{ strtoupper(str_replace('_', ' ', $cInv->status)) }})</div>
        <table>
            <thead>
                <tr>
                    <th>Description</th>
                    <th class="num">Qty</th>
                    <th class="num">Amount (UGX)</th>
                </tr>
            </thead>
            <tbody>
                @foreach($cInv->items as $item)
                    <tr>
                        <td>{{ $item->description }}</td>
                        <td class="num">{{ $item->quantity }}</td>
                        <td class="num">{{ number_format($item->line_total) }}</td>
                    </tr>
                @endforeach
            </tbody>
        </table>
    @endif

    @if($statement['treatment_invoice'])
        @php $tInv = $statement['treatment_invoice']; @endphp
        <div class="section-title">Treatment &amp; Clinic Medicines ({{ $tInv->invoice_number }} — {{ strtoupper(str_replace('_', ' ', $tInv->status)) }})</div>
        <table>
            <thead>
                <tr>
                    <th>Description</th>
                    <th class="num">Qty</th>
                    @if(!$narrow)
                        <th class="num">Unit</th>
                    @endif
                    <th class="num">Amount (UGX)</th>
                </tr>
            </thead>
            <tbody>
                @foreach($tInv->items as $item)
                    <tr>
                        <td>{{ $item->description }}@if($item->tooth_number) (Tooth {{ $item->tooth_number }})@endif</td>
                        <td class="num">{{ $item->quantity }}</td>
                        @if(!$narrow)
                            <td class="num">{{ number_format($item->unit_price) }}</td>
                        @endif
                        <td class="num">{{ number_format($item->line_total) }}</td>
                    </tr>
                @endforeach
            </tbody>
        </table>
    @endif

    <div class="dashed"></div>

    <div class="section-title">Summary</div>
    <table class="no-border">
        <tr>
            <td>Subtotal</td>
            <td class="num">UGX {{ number_format($statement['totals']['subtotal']) }}</td>
        </tr>
        @if($statement['totals']['insurance'] > 0)
            <tr>
                <td>Insurer Share ({{ $statement['insurance_summary']['provider_name'] ?? 'Insurance' }})</td>
                <td class="num">- UGX {{ number_format($statement['totals']['insurance']) }}</td>
            </tr>
        @endif
        @if($statement['totals']['discount'] > 0)
            <tr>
                <td>Discount (Patient share)</td>
                <td class="num">- UGX {{ number_format($statement['totals']['discount']) }}</td>
            </tr>
        @endif
        <tr>
            <td class="bold">Patient Share / Payable</td>
            <td class="num bold">UGX {{ number_format($statement['totals']['patient_total']) }}</td>
        </tr>
        <tr>
            <td>Total Paid</td>
            <td class="num">UGX {{ number_format($statement['totals']['amount_paid']) }}</td>
        </tr>
        <tr>
            <td class="bold">Final Balance</td>
            <td class="num bold">UGX {{ number_format($statement['totals']['balance']) }}</td>
        </tr>
    </table>

    @if(!empty($statement['payments']))
        <div class="section-title">Payments</div>
        <table>
            <thead>
                <tr>
                    <th>Receipt #</th>
                    <th>Date</th>
                    <th>Method</th>
                    <th class="num">Amount (UGX)</th>
                </tr>
            </thead>
            <tbody>
                @foreach($statement['payments'] as $pay)
                    <tr>
                        <td>{{ $pay['receipt_number'] }}</td>
                        <td>{{ $pay['paid_at'] }}</td>
                        <td>{{ $pay['method'] }}</td>
                        <td class="num">{{ number_format($pay['amount']) }}</td>
                    </tr>
                @endforeach
            </tbody>
        </table>
    @endif

    <div class="rule"></div>
    <div class="center muted">{{ $clinic['invoice_footer'] ?? 'Thank you for visiting Trust Dental Clinic.' }}</div>
</body>
</html>
