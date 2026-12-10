'use client';

import { Clock3 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getClinicDate, phoneHref, todayHoursLabel } from '@/content/public-details';
import type { SiteContent } from '@/content/site';

export function TodayHours({
  hours,
  dateAtRender,
  phone,
}: {
  hours: SiteContent['hours'];
  dateAtRender: string;
  phone?: string | null;
}) {
  const [date, setDate] = useState(dateAtRender);

  useEffect(() => {
    const updateDate = () => setDate(getClinicDate());
    updateDate();
    const timer = window.setInterval(updateDate, 60_000);
    window.addEventListener('focus', updateDate);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', updateDate);
    };
  }, []);

  const label = todayHoursLabel(date, hours);
  const href = phoneHref(phone);

  return (
    <div className="card flex w-fit max-w-full items-start gap-2 px-4 py-3 text-sm">
      <Clock3 aria-hidden="true" size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-primary" />
      {label ? (
        <p className="tabular-nums">
          <strong className="font-semibold">Today’s hours</strong>{' '}
          <span className="ml-1 text-secondary">{label}</span>
        </p>
      ) : (
        <p>
          Today’s hours unavailable
          {href && <>. <a className="text-link" href={href}>Call the clinic</a></>}
        </p>
      )}
    </div>
  );
}
