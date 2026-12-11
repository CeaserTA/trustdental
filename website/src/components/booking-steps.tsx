import type { SiteContent } from '@/content/site';

const defaultSteps = [
  { title: 'Send a request', description: 'Choose a service and a preferred day and time.' },
  { title: 'We confirm by SMS or phone', description: 'Reception will contact you to confirm your visit.' },
  { title: 'Visit us', description: 'Come to the clinic at your confirmed appointment time.' },
];

export function BookingSteps({ steps }: { steps: SiteContent['booking_steps'] }) {
  return (
    <section className="section bg-subtle" aria-labelledby="steps-title">
      <div className="site-container">
        <div className="rounded-control border border-tint-line bg-tint px-4 py-6 sm:p-8 lg:p-12">
          <h2 id="steps-title" className="section-heading">How booking works</h2>
          <ol role="list" className="mt-6 grid gap-4 md:mt-8 md:grid-cols-3 lg:gap-6">
            {defaultSteps.map(({ title, description }, index) => (
              <li key={title} className="relative grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-x-3 md:grid-cols-1 md:grid-rows-[auto_1fr] md:items-stretch md:gap-y-4">
                {index < defaultSteps.length - 1 && (
                  <span aria-hidden="true" className="absolute top-5 -bottom-5 left-5 w-px bg-tint-line md:bottom-auto md:h-px md:w-[calc(100%_+_1rem)] lg:w-[calc(100%_+_1.5rem)]" />
                )}
                <span aria-hidden="true" className="relative grid size-10 place-items-center rounded-full bg-primary text-base font-semibold text-on-primary tabular-nums">
                  {index + 1}
                </span>
                <div className="min-w-0 rounded-control border border-line bg-surface p-4 sm:p-5 lg:p-6">
                  <h3 className="text-lg font-semibold tracking-[-0.3px] lg:text-xl">{steps?.[index]?.title?.trim() || title}</h3>
                  <p className="mt-2 text-sm leading-6 text-secondary lg:text-base">{steps?.[index]?.description?.trim() || description}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
