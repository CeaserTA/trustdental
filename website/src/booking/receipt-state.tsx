'use client';

import { createContext, type ReactNode, useContext, useState } from 'react';

const ReceiptContext = createContext<{
  reference: string | null;
  showReceipt: (reference: string | null) => void;
} | null>(null);

export function ReceiptProvider({ children }: { children: ReactNode }) {
  const [reference, showReceipt] = useState<string | null>(null);
  return <ReceiptContext.Provider value={{ reference, showReceipt }}>{children}</ReceiptContext.Provider>;
}

export function useReceipt() {
  const value = useContext(ReceiptContext);
  if (!value) throw new Error('Booking pages require ReceiptProvider.');
  return value;
}
