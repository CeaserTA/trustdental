import type { ReactNode } from 'react';

// Tooth outline from Tabler Icons, Copyright (c) Paweł Kuna, MIT License.
const tooth = 'M12 5.5c-1.074 -.586 -2.583 -1.5 -4 -1.5c-2.1 0 -4 1.247 -4 5c0 4.899 1.056 8.41 2.671 10.537c.573 .756 1.97 .521 2.567 -.236c.398 -.505 .819 -1.439 1.262 -2.801c.292 -.771 .892 -1.504 1.5 -1.5c.602 0 1.21 .737 1.5 1.5c.443 1.362 .864 2.295 1.262 2.8c.597 .759 2 .993 2.567 .237c1.615 -2.127 2.671 -5.637 2.671 -10.537c0 -3.74 -1.908 -5 -4 -5c-1.423 0 -2.92 .911 -4 1.5z';

// Keys match the icon names offered in the staff app. Other names show the plain tooth.
const details: Record<string, ReactNode> = {
  check: <path d="m9 10.2 2.1 2.1 4-4" />,
  shield: <path fill="currentColor" d="M8.8 8.6c1-.8 2-.3 3.2-.3s2.2-.5 3.2.3c.7.9-.1 2.6-1.3 2.8-1.3.2-2.5.2-3.8 0-1.2-.2-2-1.9-1.3-2.8z" />,
  plus: <path d="M9 8.8h6M9 8.8c-.9 2.4-1.2 4.8-1.1 7.7M15 8.8c.9 2.4 1.2 4.8 1.1 7.7" />,
  clipboard: <path d="M12 12.8V8M9.7 10.1 12 7.8l2.3 2.3" />,
  sun: <><circle cx="12" cy="10.2" r="1.3" /><path d="M12 7.2v-.1M12 13.3v-.1M9 10.2h-.1M15.1 10.2H15M9.9 8.1l-.1-.1M14.2 12.4l-.1-.1M9.9 12.3l-.1.1M14.2 8l-.1.1" /></>,
  align: <><rect x="9.3" y="7.7" width="5.4" height="5" rx="1" /><path d="M4.1 10.2h5.2M14.7 10.2h5.2" /></>,
  heart: <path d="M12 13.2 9.2 10.5a1.75 1.75 0 0 1 2.8-2.05 1.75 1.75 0 0 1 2.8 2.05z" />,
  layers: <path d="m4.3 11.3 2.57 1.6 2.57-1.6L12 12.9l2.57-1.6 2.57 1.6 2.57-1.6" />,
};

export function ServiceIcon({ name, className }: { name?: string | null; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="2.5 2.5 19 19" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d={tooth} />
      {name && Object.hasOwn(details, name) ? details[name] : null}
    </svg>
  );
}
