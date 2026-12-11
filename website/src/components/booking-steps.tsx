import type { SiteContent } from '@/content/site';

const defaultSteps = [
  { title: 'Send a request', description: 'Choose a service and a preferred day and time.' },
  { title: 'We confirm by SMS or phone', description: 'Reception will contact you to confirm your visit.' },
  { title: 'Visit us', description: 'Come to the clinic at your confirmed appointment time.' },
];

export function BookingSteps({ steps }: { steps: SiteContent['booking_steps'] }) {
  return (
    <section className="section bg-surface" aria-labelledby="steps-title">
      <div className="site-container">
        <h2 id="steps-title" className="section-heading text-center lg:text-5xl lg:tracking-[-1.2px]">How booking works</h2>
        <ol role="list" className="mx-auto mt-8 grid max-w-6xl gap-y-7 md:mt-12 md:grid-cols-3 lg:mt-16">
          {defaultSteps.map(({ title, description }, index) => (
            <li key={title} className="relative grid grid-cols-[2rem_minmax(0,1fr)] items-start gap-x-4 md:grid-cols-1 md:gap-y-5">
              {index < defaultSteps.length - 1 && (
                <span aria-hidden="true" className="absolute top-4 -bottom-11 left-4 border-l border-dashed border-line-strong md:bottom-auto md:w-full md:border-t md:border-l-0" />
              )}
              <span aria-hidden="true" className="relative grid size-8 place-items-center rounded-full border border-tint-line bg-tint text-sm font-semibold text-tint-ink tabular-nums">
                {index + 1}
              </span>
              <div className="min-w-0 pt-0.5 md:pr-5 md:pt-0 lg:pr-8">
                <h3 className="text-lg font-semibold tracking-[-0.3px] wrap-anywhere lg:text-xl">{steps?.[index]?.title?.trim() || title}</h3>
                <p className="mt-2 max-w-xs text-sm leading-6 wrap-anywhere text-secondary lg:text-base">{steps?.[index]?.description?.trim() || description}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
