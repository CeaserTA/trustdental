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
        <div>{{ $clinic['address'] ?? 'Kampala, Uganda' }} &bull; {{ $clinic['phone'] ?? '' }}</div>
    </div>

    <table class="meta">
        <tr>
            <td>
                <strong>Billed To:</strong><br>
                {{ $invoice->patient->full_name }}<br>
                Patient #: {{ $invoice->patient->patient_number }}<br>
                Phone: {{ $invoice->patient->phone }}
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
            </tr>
        </thead>
        <tbody>
            @foreach($invoice->items as $item)
            <tr>
                <td>{{ $item->description }}</td>
                <td>{{ $item->tooth_number ?? '—' }}</td>
                <td class="num">{{ $item->quantity }}</td>
                <td class="num">{{ number_format($item->unit_price) }}</td>
                <td class="num">{{ number_format($item->line_total) }}</td>
            </tr>
            @endforeach
        </tbody>
    </table>

    <table class="totals">
        <tr><td>Subtotal</td><td class="num">UGX {{ number_format($invoice->subtotal) }}</td></tr>
        @if($invoice->discount_amount > 0)
        <tr><td>Discount</td><td class="num">- UGX {{ number_format($invoice->discount_amount) }}</td></tr>
        @endif
        @if($invoice->insurance_amount > 0)
        <tr><td>Insurance ({{ $invoice->insurance_provider_name ?? 'Covered' }})</td><td class="num">- UGX {{ number_format($invoice->insurance_amount) }}</td></tr>
        @endif
        <tr class="grand"><td>Patient Total</td><td class="num">UGX {{ number_format($invoice->total) }}</td></tr>
        <tr><td>Amount Paid</td><td class="num">UGX {{ number_format($invoice->amount_paid) }}</td></tr>
        <tr class="grand"><td>Balance Due</td><td class="num">UGX {{ number_format($invoice->balance) }}</td></tr>
    </table>

    <div class="footer">
        {{ $clinic['invoice_footer'] ?? 'Thank you for trusting us with your dental care.' }}
    </div>
</body>
</html>
