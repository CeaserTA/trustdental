'use client';

import { Pause, Play } from 'lucide-react';
import Image from 'next/image';
import { type CSSProperties, useState } from 'react';
import type { InsurancePartner } from '@/content/site';

function PartnerTiles({ partners, duplicate = false }: { partners: InsurancePartner[]; duplicate?: boolean }) {
  return (
    <ul
      className={`insurance-list ${duplicate ? 'insurance-copy' : ''}`}
      aria-hidden={duplicate || undefined}
      aria-label={duplicate ? undefined : 'Insurance partners'}
    >
      {partners.map(({ id, name, logo_url }) => (
        <li
          key={id}
          className="card flex min-h-16 w-44 max-w-full shrink-0 items-center justify-center px-3 py-2 text-center text-sm font-medium wrap-anywhere lg:min-h-20 lg:w-52 lg:px-4"
        >
          {logo_url
            ? <Image src={logo_url} alt={name} width={128} height={36} className="max-h-9 w-auto max-w-full object-contain" />
            : name}
        </li>
      ))}
    </ul>
  );
}

export function InsuranceMarquee({ partners }: { partners: InsurancePartner[] }) {
  const [paused, setPaused] = useState(false);
  const animated = partners.length >= 6;
  const MotionIcon = paused ? Play : Pause;

  return (
    <div
      className={animated ? 'insurance-animated' : 'site-container'}
      data-paused={paused}
      style={animated ? { '--track-duration': `${partners.length * 5}s` } as CSSProperties : undefined}
    >
      <div
        className="insurance-viewport"
        onTouchStart={animated ? () => setPaused(true) : undefined}
      >
        <div className="insurance-track">
          <PartnerTiles partners={partners} />
          {animated && <PartnerTiles partners={partners} duplicate />}
        </div>
      </div>
      {animated && (
        <div className="insurance-motion-control site-container mt-3 justify-center">
          <button
            type="button"
            onClick={() => setPaused((previous) => !previous)}
            className="action action-secondary min-h-10 gap-2 px-3 py-1 text-sm"
          >
            <MotionIcon aria-hidden="true" size={16} strokeWidth={1.75} />
            {paused ? 'Resume insurance list' : 'Pause insurance list'}
          </button>
        </div>
      )}
    </div>
  );
}
