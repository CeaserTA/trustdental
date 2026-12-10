import type { ReactNode } from 'react';
import { ReceiptProvider } from '@/booking/receipt-state';

export default function BookingLayout({ children }: { children: ReactNode }) {
  return <ReceiptProvider>{children}</ReceiptProvider>;
}
