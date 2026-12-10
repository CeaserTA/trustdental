'use client';

import { Menu } from 'lucide-react';
import { useRef } from 'react';
import { BookLink } from './site-actions';

export type NavigationItem = { href: string; label: string };

export function MobileMenu({ links }: { links: NavigationItem[] }) {
  const details = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);

  return (
    <details
      className="md:hidden"
      ref={details}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && details.current?.open) {
          details.current.open = false;
          summary.current?.focus();
        }
      }}
    >
      <summary ref={summary} className="action action-secondary min-h-10 cursor-pointer gap-1 px-3 py-1 text-sm">
        <Menu aria-hidden="true" size={16} strokeWidth={1.75} />
        Menu
      </summary>
      <nav
        aria-label="Website navigation"
        className="absolute inset-x-0 top-full max-h-[70dvh] overflow-y-auto border-y border-line bg-surface px-4 py-4"
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest('a') && details.current) {
            details.current.open = false;
            summary.current?.focus({ preventScroll: true });
          }
        }}
      >
        <ul className="flex flex-col gap-1">
          {links.map(({ href, label }) => (
            <li key={href}><a href={href} className="flex min-h-10 items-center px-2 font-medium">{label}</a></li>
          ))}
        </ul>
        <BookLink className="mt-2 w-full" />
      </nav>
    </details>
  );
}
