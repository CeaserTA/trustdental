<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>Invoice {{ $invoice->invoice_number }}</title>
    <style>
        body { font-family: DejaVu Sans, sans-serif; font-size: 12px; color: #1f2937; margin: 24px; }
        .header { border-bottom: 2px solid #0d7a72; padding-bottom: 12px; margin-bottom: 18px; }
        .clinic { font-size: 18px; font-weight: bold; color: #0d7a72; }
        .meta { width: 100%; margin-bottom: 16px; }
        .meta td { vertical-align: top; padding: 2px 0; }
        table.items { width: 100%; border-collapse: collapse; margin-top: 12px; }
        table.items th { background: #f3f4f6; text-align: left; padding: 8px; border-bottom: 1px solid #d1d5db; }
        table.items td { padding: 8px; border-bottom: 1px solid #e5e7eb; }
        .num { text-align: right; font-variant-numeric: tabular-nums; }
        .totals { width: 45%; margin-left: auto; margin-top: 14px; border-collapse: collapse; }
        .totals td { padding: 4px 6px; }
        .totals tr.grand td { font-weight: bold; border-top: 1px solid #1f2937; padding-top: 8px; }
        .footer { margin-top: 28px; font-size: 10px; color: #6b7280; border-top: 1px solid #e5e7eb; padding-top: 8px; }
    </style>
</head>
<body>
    <div class="header">
        <div class="clinic">{{ $clinic['clinic_name'] ?? 'Trust Dental Clinic' }}</div>
        <div>{{ $clinic['address'] ?? 'Mbarara, Uganda' }} &bull; {{ $clinic['phone'] ?? '' }}</div>
    </div>

    @php $snap = $invoice->insuranceSnapshot; @endphp

    <table class="meta">
        <tr>
            <td>
                <strong>Billed To:</strong><br>
                {{ $invoice->patient->full_name }}<br>
                Patient #: {{ $invoice->patient->patient_number }}<br>
                Phone: {{ $invoice->patient->phone }}
                @if($invoice->insurance_amount > 0)
                    <br><strong>Insurer:</strong> {{ $snap?->provider_name ?? $invoice->insurance_provider_name ?? 'Insured' }}
                    @if($snap?->member_number)
                        <br>Member #: {{ $snap->member_number }}
                    @endif
                    @if($snap?->policy_number)
                        &bull; Policy #: {{ $snap->policy_number }}
                    @endif
                @endif
            </td>
            <td class="num">
                <strong>INVOICE {{ $invoice->invoice_number }}</strong><br>
                Issued: {{ $invoice->issued_at->format('d M Y') }}<br>
                Due: {{ $invoice->due_date->format('d M Y') }}<br>
                Status: {{ strtoupper(str_replace('_', ' ', $invoice->status)) }}
            </td>
        </tr>
    </table>

    <table class="items">
        <thead>
            <tr>
                <th>Description</th>
                <th>Tooth</th>
                <th class="num">Qty</th>
                <th class="num">Unit (UGX)</th>
                <th class="num">Total (UGX)</th>
                @if($invoice->insurance_amount > 0)
                    <th class="num">Insurer (UGX)</th>
                    <th class="num">Patient (UGX)</th>
                @endif
            </tr>
        </thead>
        <tbody>
            @foreach($invoice->items as $item)
            <tr>
                <td>
                    {{ $item->description }}
                    @if($invoice->insurance_amount > 0 && ($item->coverage_status ?? '') === 'excluded')
                        <span style="font-size: 9px; color: #b42329;"> (Not covered)</span>
                    @endif
                </td>
                <td>{{ $item->tooth_number ?? '—' }}</td>
                <td class="num">{{ $item->quantity }}</td>
                <td class="num">{{ number_format($item->unit_price) }}</td>
                <td class="num">{{ number_format($item->line_total) }}</td>
                @if($invoice->insurance_amount > 0)
                    <td class="num">{{ number_format($item->insurer_amount ?? 0) }}</td>
                    <td class="num">{{ number_format($item->patient_amount ?? $item->line_total) }}</td>
                @endif
            </tr>
            @endforeach
        </tbody>
    </table>

    <table class="totals">
        <tr><td>Subtotal</td><td class="num">UGX {{ number_format($invoice->subtotal) }}</td></tr>
        @if($invoice->insurance_amount > 0)
        <tr><td>Insurer Share ({{ $snap?->provider_name ?? $invoice->insurance_provider_name ?? 'Covered' }})</td><td class="num">- UGX {{ number_format($invoice->insurance_amount) }}</td></tr>
        @endif
        @if($invoice->discount_amount > 0)
        <tr><td>Discount (Patient share)</td><td class="num">- UGX {{ number_format($invoice->discount_amount) }}</td></tr>
        @endif
        <tr class="grand"><td>Patient Share / Total</td><td class="num">UGX {{ number_format($invoice->total) }}</td></tr>
        <tr><td>Amount Paid</td><td class="num">UGX {{ number_format($invoice->amount_paid) }}</td></tr>
        <tr class="grand"><td>Patient Balance Due</td><td class="num">UGX {{ number_format($invoice->balance) }}</td></tr>
    </table>

    <div class="footer">
        {{ $clinic['invoice_footer'] ?? 'Thank you for trusting us with your dental care.' }}
    </div>
</body>
</html>
