import type { Metadata } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import { pageMetadata } from '@/content/seo';
import { getSite } from '@/content/site.server';
import './globals.css';

export const revalidate = 60;

const inter = localFont({
  src: './fonts/inter-latin.woff2',
  weight: '400 700',
  display: 'swap',
  variable: '--font-inter',
  fallback: ['Arial', 'sans-serif'],
});

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata(await getSite(), 'not_found');
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="bg-background text-ink antialiased">
        <a
          className="sr-only z-50 rounded-control bg-surface px-4 py-2 text-primary focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
          href="#main"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
