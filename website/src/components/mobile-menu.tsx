'use client';

import { Menu, X } from 'lucide-react';
import { useRef } from 'react';

export type NavigationItem = { href: string; label: string };

export function MobileMenu({ links }: { links: NavigationItem[] }) {
  const details = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);

  if (links.length === 0) return null;

  return (
    <details
      className="group md:hidden"
      ref={details}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && details.current?.open) {
          details.current.open = false;
          summary.current?.focus();
        }
      }}
    >
      <summary
        ref={summary}
        aria-label="Toggle navigation menu"
        className="inline-flex size-10 cursor-pointer list-none items-center justify-center rounded-control border border-line bg-surface text-ink transition-colors hover:bg-subtle [&::-webkit-details-marker]:hidden"
      >
        <Menu aria-hidden="true" size={20} strokeWidth={1.75} className="group-open:hidden" />
        <X aria-hidden="true" size={20} strokeWidth={1.75} className="hidden group-open:block" />
        <span className="sr-only">Menu</span>
      </summary>
      <nav
        aria-label="Website navigation"
        className="absolute inset-x-0 top-full max-h-[70dvh] overflow-y-auto border-b border-line bg-surface px-4 py-3 shadow-sm"
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest('a') && details.current) {
            details.current.open = false;
            summary.current?.focus({ preventScroll: true });
          }
        }}
      >
        <ul className="flex flex-col gap-1">
          {links.map(({ href, label }) => (
            <li key={href}>
              <a
                href={href}
                className="flex min-h-11 items-center rounded-control px-3 text-base font-medium text-ink transition-colors hover:bg-subtle hover:text-primary"
              >
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </details>
  );
}
