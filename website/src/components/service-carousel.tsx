'use client';

import { ArrowLeft, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { SiteContent } from '@/content/site';
import { ServiceIcon } from './service-icon';
import { bookingPath } from './site-actions';
import { useCarousel } from './use-carousel';

const arrowButton = 'grid size-12 place-items-center rounded-full bg-primary text-on-primary transition-colors duration-[120ms] hover:bg-primary-hover disabled:bg-tint disabled:text-primary';

export function ServiceCarousel({ services }: { services: NonNullable<SiteContent['services']> }) {
  const { list, move, start, end, centered, scrollable } = useCarousel(services.length, 1);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 lg:gap-8">
      <ul ref={list} aria-labelledby="services-title" className="carousel-list relative flex snap-x snap-mandatory gap-4 overflow-x-auto lg:gap-6">
        {services.map((service, index) => {
          const active = index === centered;
          return (
            <li key={service.id} className="flex w-3/4 shrink-0 snap-center pt-9 sm:w-1/2 md:w-[calc((100%-2rem)/3)] md:snap-start lg:w-[calc((100%-3rem)/3)] lg:pt-10">
              <Link
                href={{ pathname: bookingPath, query: { service_id: service.id } }}
                className={`relative flex w-full flex-col items-center gap-2 rounded-3xl border px-4 pt-12 pb-5 text-center transition-colors duration-[120ms] focus-visible:-outline-offset-8 lg:px-8 lg:pt-14 lg:pb-6 ${
                  active ? 'border-primary bg-primary text-on-primary focus-visible:outline-on-primary' : 'border-line bg-surface hover:border-primary'
                }`}
              >
                <span className={`absolute top-0 left-1/2 grid size-18 -translate-1/2 place-items-center rounded-full border transition-colors duration-[120ms] lg:size-20 ${
                  active ? 'border-line bg-surface text-primary' : 'border-primary bg-primary text-on-primary'
                }`}>
                  <ServiceIcon name={service.icon} className="size-9 lg:size-10" />
                </span>
                <h3 className="text-lg font-semibold tracking-[-0.3px] text-balance wrap-anywhere lg:text-xl">{service.name}</h3>
                {service.public_description?.trim() && (
                  <p className={`text-sm text-pretty lg:text-base ${active ? '' : 'text-secondary'}`}>{service.public_description}</p>
                )}
                <span className={`mt-auto flex items-center gap-2 pt-2 font-medium ${active ? '' : 'text-primary'}`}>
                  Book
                  <ArrowRight aria-hidden="true" size={16} strokeWidth={1.75} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {scrollable && (
        <div className="flex justify-center gap-3">
          <button type="button" aria-label="Previous service" disabled={start} onClick={() => move(-1)} className={arrowButton}>
            <ArrowLeft aria-hidden="true" size={20} strokeWidth={1.75} />
          </button>
          <button type="button" aria-label="Next service" disabled={end} onClick={() => move(1)} className={arrowButton}>
            <ArrowRight aria-hidden="true" size={20} strokeWidth={1.75} />
          </button>
        </div>
      )}
    </div>
  );
}
