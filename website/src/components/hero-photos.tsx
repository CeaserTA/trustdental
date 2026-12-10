import Image from 'next/image';
import type { SectionImage } from '@/content/site';

// Photo outlines drawn at 740 x 640 and 508 x 336, then scaled to each photo's box.
const mainShape = 'M324 0H696A44 44 0 0 1 740 44V428A44 44 0 0 1 696 472H665A93 93 0 0 0 572 565V596A44 44 0 0 1 528 640H44A44 44 0 0 1 0 596V294A44 44 0 0 1 44 250H96A44 44 0 0 0 140 206V174A44 44 0 0 1 184 130H236A44 44 0 0 0 280 86V44A44 44 0 0 1 324 0Z';
const secondShape = 'M144 0H472A36 36 0 0 1 508 36V300A36 36 0 0 1 472 336H36A36 36 0 0 1 0 300V108A36 36 0 0 1 36 72H72A36 36 0 0 0 108 36A36 36 0 0 1 144 0Z';

export function HeroPhotoShapes() {
  return (
    <svg aria-hidden="true" width="0" height="0" className="absolute">
      <clipPath id="hero-main-shape" clipPathUnits="objectBoundingBox">
        <path d={mainShape} transform={`scale(${1 / 740} ${1 / 640})`} />
      </clipPath>
      <clipPath id="hero-second-shape" clipPathUnits="objectBoundingBox">
        <path d={secondShape} transform={`scale(${1 / 508} ${1 / 336})`} />
      </clipPath>
    </svg>
  );
}

export function HeroMainPhoto({ image, badge, mark }: { image?: SectionImage | null; badge?: string | null; mark: string }) {
  return (
    <div className="relative aspect-[740/640]">
      <div className="absolute inset-0 bg-tint [clip-path:url(#hero-main-shape)]">
        {image?.url && (
          <Image src={image.url} alt={image.alt?.trim() || ''} fill preload decoding="sync" sizes="(min-width: 1280px) 580px, 58vw" className="object-cover" />
        )}
      </div>
      <svg aria-hidden="true" viewBox="0 0 150 150" className="absolute right-0 bottom-0 w-[20.27%]">
        <circle cx="75" cy="75" r="75" className="fill-primary" />
        <circle cx="75" cy="75" r="41" className="fill-primary-hover" />
        <path id="hero-badge-text" d="M75 130A55 55 0 1 1 75.01 130" fill="none" />
        {badge?.trim() && (
          <text className="hidden fill-on-primary text-[13px] font-semibold sm:block">
            <textPath href="#hero-badge-text" textLength="338" lengthAdjust="spacing">{badge}</textPath>
          </text>
        )}
        <text x="75" y="75" textAnchor="middle" dominantBaseline="central" className="fill-on-primary text-[32px] font-semibold">{mark}</text>
      </svg>
    </div>
  );
}

export function HeroSecondPhoto({ image }: { image?: SectionImage | null }) {
  if (!image?.url) return null;

  return (
    <div className="relative aspect-[508/336] bg-tint [clip-path:url(#hero-second-shape)]">
      <Image src={image.url} alt={image.alt?.trim() || ''} fill loading="eager" decoding="sync" sizes="(min-width: 1280px) 360px, 40vw" className="object-cover" />
    </div>
  );
}
