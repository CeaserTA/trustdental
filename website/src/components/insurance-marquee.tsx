'use client';

import { Pause, Play } from 'lucide-react';
import Image from 'next/image';
import { type CSSProperties, useState } from 'react';
import type { InsurancePartner } from '@/content/site';

const minimumLogosPerLoop = 9;

function PartnerLogos({ partners, duplicate = false }: { partners: InsurancePartner[]; duplicate?: boolean }) {
  return (
    <ul
      className={`insurance-list ${duplicate ? 'insurance-copy' : ''}`}
      aria-hidden={duplicate || undefined}
      aria-label={duplicate ? undefined : 'Insurance partners'}
    >
      {partners.map(({ id, name, logo_url, logo_alt }) => (
        <li key={id} className="flex h-10 shrink-0 items-center justify-center text-center font-semibold text-secondary lg:h-12">
          {logo_url
            ? <Image src={logo_url} alt={duplicate ? '' : logo_alt?.trim() || name} width={320} height={112} loading="eager" className="h-full w-auto max-w-28 object-contain opacity-70 grayscale lg:max-w-36" />
            : name}
        </li>
      ))}
    </ul>
  );
}

export function InsuranceMarquee({ partners, intro }: { partners: InsurancePartner[]; intro?: string | null }) {
  const [paused, setPaused] = useState(false);
  const MotionIcon = paused ? Play : Pause;
  // Short lists repeat so each half of the track always fills the screen.
  const repeats = Math.ceil(minimumLogosPerLoop / partners.length);

  return (
    <div
      className="insurance-animated"
      data-paused={paused}
      style={{ '--track-duration': `${partners.length * repeats * 5}s`, '--track-repeats': repeats } as CSSProperties}
    >
      <div className="site-container mb-6 flex min-h-10 items-center justify-between gap-4 lg:mb-8">
        <div>
          <h2 id="insurance-title" className="section-heading">Accepted insurance</h2>
          {intro?.trim() && <p className="mt-2 text-secondary">{intro}</p>}
        </div>
        <button
          type="button"
          onClick={() => setPaused((previous) => !previous)}
          className="insurance-motion-control min-h-10 items-center gap-2 rounded-control text-sm text-secondary hover:text-ink"
        >
          <MotionIcon aria-hidden="true" size={16} strokeWidth={1.75} />
          {paused ? 'Play' : 'Pause'}<span className="sr-only"> moving insurance logos</span>
        </button>
      </div>
      <div className="insurance-viewport" onTouchStart={() => setPaused(true)}>
        <div className="insurance-track">
          {Array.from({ length: repeats * 2 }, (_, index) => (
            <PartnerLogos key={index} partners={partners} duplicate={index > 0} />
          ))}
        </div>
      </div>
    </div>
  );
}
