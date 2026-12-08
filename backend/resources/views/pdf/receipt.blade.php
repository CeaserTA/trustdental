<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>Receipt {{ $payment->receipt_number }}</title>
    <style>
        body { font-family: DejaVu Sans, sans-serif; font-size: {{ $narrow ? '10px' : '12px' }}; color: #1f2937; margin: {{ $narrow ? '8px' : '24px' }}; }
        .center { text-align: center; }
        .clinic { font-size: {{ $narrow ? '13px' : '18px' }}; font-weight: bold; color: #0d7a72; }
        .rule { border-top: 1px dashed #9ca3af; margin: 10px 0; }
        table { width: 100%; border-collapse: collapse; }
        td { padding: 3px 0; }
        .num { text-align: right; font-variant-numeric: tabular-nums; }
        .bold { font-weight: bold; }
    </style>
</head>
<body>
    <div class="center">
        <div class="clinic">{{ $clinic['clinic_name'] ?? 'Trust Dental Clinic' }}</div>
        <div>{{ $clinic['address'] ?? 'Kampala, Uganda' }}</div>
        <div>{{ $clinic['phone'] ?? '' }}</div>
    </div>
    <div class="rule"></div>
    <table>
        <tr><td class="bold">Receipt #</td><td class="num bold">{{ $payment->receipt_number }}</td></tr>
        <tr><td>Invoice #</td><td class="num">{{ $payment->invoice->invoice_number }}</td></tr>
        <tr><td>Date</td><td class="num">{{ $payment->paid_at->format('d M Y, H:i') }}</td></tr>
        <tr><td>Patient</td><td class="num">{{ $payment->patient->full_name }}</td></tr>
        <tr><td>Method</td><td class="num">{{ strtoupper(str_replace('_', ' ', $payment->method)) }}</td></tr>
        @if($payment->reference)
        <tr><td>Reference</td><td class="num">{{ $payment->reference }}</td></tr>
        @endif
    </table>
    <div class="rule"></div>
    <table>
        <tr><td class="bold">Amount Paid</td><td class="num bold">UGX {{ number_format($payment->amount) }}</td></tr>
        <tr><td>Remaining Balance</td><td class="num">UGX {{ number_format($payment->invoice->balance) }}</td></tr>
    </table>
    <div class="rule"></div>
    <div class="center">Received by: {{ $payment->receivedBy->name ?? 'Staff' }}</div>
    <div class="center" style="margin-top: 6px; color: #6b7280;">{{ $clinic['invoice_footer'] ?? 'Thank you!' }}</div>
</body>
</html>
