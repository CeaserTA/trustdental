'use client';

import { Check } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { bookingPath, CallLink } from '@/components/site-actions';
import { useReceipt } from './receipt-state';

export function BookingReceipt({ phone }: { phone?: string | null }) {
  const { reference } = useReceipt();
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (reference) heading.current?.focus();
    else router.replace(bookingPath);
  }, [reference, router]);

  if (!reference) return <p className="text-secondary" role="status">Opening the booking page…</p>;

  return (
    <article className="card flex w-full flex-col items-center gap-4 p-8 text-center">
      <span className="grid size-14 place-items-center rounded-control border border-tint-line bg-tint text-primary">
        <Check aria-hidden="true" size={28} strokeWidth={1.75} />
      </span>
      <div className="flex flex-col gap-2">
        <h1 ref={heading} tabIndex={-1} className="text-section-large font-semibold">We have your request</h1>
        <p className="text-secondary">We will confirm by SMS or phone shortly.</p>
      </div>
      <div className="flex w-full flex-col gap-1 rounded-control border border-line bg-background p-4">
        <p className="text-xs text-secondary">Request reference</p>
        <p className="text-2xl font-semibold tabular-nums">{reference}</p>
        {phone && <p className="mt-1 text-sm text-secondary tabular-nums">Clinic phone: {phone}</p>}
      </div>
      <div className="flex w-full flex-col gap-3 pt-2 sm:flex-row">
        <Link href="/" className="action action-primary flex-1">Back to home</Link>
        <CallLink phone={phone} label="Call us" className="flex-1" />
      </div>
    </article>
  );
}
