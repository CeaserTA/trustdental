'use client';

import { ArrowLeft, ArrowRight } from 'lucide-react';
import Image from 'next/image';
import type { SiteContent } from '@/content/site';
import { useCarousel } from './use-carousel';

const arrowButton = 'grid size-12 place-items-center rounded-2xl bg-on-primary text-primary transition-colors duration-[120ms] hover:bg-tint disabled:bg-primary-hover disabled:text-on-primary';

function DoctorAvatarIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 160 188"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="h-full w-full"
    >
      {/* Subtle circular backdrop behind doctor silhouette */}
      <circle cx="80" cy="86" r="54" fill="#DFF2E1" />

      {/* Head */}
      <circle cx="80" cy="64" r="24" fill="#1F8A2E" />

      {/* Shoulders / Doctor white coat */}
      <path
        d="M28 166C28 134 49 114 80 114C111 114 132 134 132 166V188H28V166Z"
        fill="#FFFFFF"
      />
      <path
        d="M28 166C28 134 49 114 80 114C111 114 132 134 132 166V188H28V166Z"
        stroke="#1F8A2E"
        strokeWidth="3.5"
      />

      {/* Inner scrub V-neck */}
      <path d="M64 115L80 144L96 115H64Z" fill="#1F8A2E" />

      {/* Coat lapels */}
      <path
        d="M62 115L54 142L72 152L80 144L62 115Z"
        fill="#EDF7EE"
        stroke="#1F8A2E"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path
        d="M98 115L106 142L88 152L80 144L98 115Z"
        fill="#EDF7EE"
        stroke="#1F8A2E"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />

      {/* Stethoscope around neck */}
      <path
        d="M61 117C58 130 58 144 63 153C67 160 74 162 80 162C86 162 93 160 97 153C102 144 102 130 99 117"
        stroke="#166520"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      {/* Stethoscope chest piece */}
      <path d="M97 153V165" stroke="#166520" strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="97" cy="168" r="6" fill="#FFFFFF" stroke="#166520" strokeWidth="3.5" />
      <circle cx="97" cy="168" r="2" fill="#1F8A2E" />

      {/* Small medical cross badge on coat pocket */}
      <rect x="46" y="156" width="16" height="16" rx="3" fill="#EDF7EE" stroke="#1F8A2E" strokeWidth="2" />
      <path d="M54 160V168M50 164H58" stroke="#1F8A2E" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function DentistCarousel({ dentists }: { dentists: NonNullable<SiteContent['dentists']> }) {
  const { list, move, start, end, scrollable } = useCarousel(dentists.length);

  return (
    <div className="site-container grid gap-6 lg:grid-cols-12 lg:items-center lg:gap-12">
      <div className="flex items-end justify-between gap-4 lg:col-span-4 lg:flex-col lg:items-start lg:gap-6">
        <h2 id="dentists-title" className="section-heading max-w-xl">Professional and skilled dental team</h2>
        {scrollable && (
          <div className="flex shrink-0 gap-2">
            <button type="button" aria-label="Previous dentist" disabled={start} onClick={() => move(-1)} className={arrowButton}>
              <ArrowLeft aria-hidden="true" size={20} strokeWidth={1.75} />
            </button>
            <button type="button" aria-label="Next dentist" disabled={end} onClick={() => move(1)} className={arrowButton}>
              <ArrowRight aria-hidden="true" size={20} strokeWidth={1.75} />
            </button>
          </div>
        )}
      </div>
      <ul
        ref={list}
        tabIndex={scrollable ? 0 : undefined}
        aria-labelledby="dentists-title"
        className="carousel-list flex min-w-0 snap-x snap-mandatory gap-6 overflow-x-auto lg:col-span-8"
      >
        {dentists.map((dentist) => (
          <li key={dentist.id} className="flex w-3/5 shrink-0 snap-start flex-col gap-4 text-center sm:w-[calc((100%-3rem)/3)]">
            <div className="relative grid aspect-[17/20] place-items-center overflow-hidden rounded-3xl bg-tint">
              {dentist.photo_url ? (
                <Image
                  src={dentist.photo_url}
                  alt={dentist.photo_alt?.trim() || dentist.name}
                  fill
                  sizes="(min-width: 1344px) 263px, (min-width: 1024px) 20vw, (min-width: 640px) 31vw, 60vw"
                  className="object-cover object-top"
                />
              ) : (
                <DoctorAvatarIcon />
              )}
            </div>
            <div className="flex flex-col gap-1">
              <h3 className="text-lg font-semibold">{dentist.name}</h3>
              {dentist.specialty?.trim() && <p className="text-sm">{dentist.specialty}</p>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
