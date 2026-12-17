'use client';

import { ArrowLeft, ArrowRight } from 'lucide-react';
import Image from 'next/image';
import type { SiteContent } from '@/content/site';
import { useCarousel } from './use-carousel';

const arrowButton = 'grid size-12 place-items-center rounded-2xl bg-on-primary text-primary transition-colors duration-[120ms] hover:bg-tint disabled:bg-primary-hover disabled:text-on-primary';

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
                <Image
                  src="/images/dentists/default-doctor.png"
                  alt=""
                  aria-hidden="true"
                  width={220}
                  height={220}
                  className="h-auto w-3/4 max-w-[200px] object-contain"
                />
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
