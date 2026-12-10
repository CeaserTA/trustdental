import type { SiteContent } from '@/content/site';
import { BookLink } from './site-actions';

const defaultSteps = [
  { title: 'Send a request', description: 'Choose a service and a preferred day and time.' },
  { title: 'We confirm by SMS or phone', description: 'Reception will contact you to confirm your visit.' },
  { title: 'Visit us', description: 'Come to the clinic at your confirmed appointment time.' },
];

// Each step is taller than the last from 768px, and wider than the last on phones.
const stairs = [
  'w-[84%] rounded-t-3xl bg-tint md:min-h-52 md:rounded-l-[2.5rem] md:rounded-tr-none lg:min-h-56',
  'w-[92%] rounded-tr-3xl bg-tint-line md:min-h-68 md:rounded-tl-[2.5rem] md:rounded-tr-none lg:min-h-74',
  'rounded-tr-3xl rounded-b-3xl bg-primary text-on-primary md:min-h-84 md:rounded-[2.5rem] md:rounded-bl-none lg:min-h-92',
];

export function BookingSteps({ steps }: { steps: SiteContent['booking_steps'] }) {
  return (
    <section className="section bg-surface" aria-labelledby="steps-title">
      <div className="site-container relative flex flex-col gap-6">
        <div className="flex flex-col items-start gap-5 md:absolute md:top-0">
          <h2 id="steps-title" className="section-heading">How booking works</h2>
          <BookLink className="hidden md:inline-flex" />
        </div>
        <ol className="flex flex-col md:grid md:grid-cols-3 md:items-end">
          {defaultSteps.map(({ title, description }, index) => (
            <li key={title} className={`flex items-center gap-5 p-5 md:w-auto md:flex-col-reverse md:items-start md:justify-between md:gap-4 md:p-6 lg:p-8 ${stairs[index]}`}>
              <span aria-hidden="true" className={`w-8 shrink-0 text-5xl font-semibold tracking-[-2px] tabular-nums md:w-auto md:text-6xl/14 lg:text-7xl/16 ${index === 2 ? '' : 'text-primary'}`}>
                {index + 1}
              </span>
              <div className="flex flex-col gap-1 lg:gap-2">
                <h3 className="text-lg font-semibold tracking-[-0.3px] text-balance lg:text-xl">{steps?.[index]?.title?.trim() || title}</h3>
                <p className="text-sm text-pretty lg:text-base">{steps?.[index]?.description?.trim() || description}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
