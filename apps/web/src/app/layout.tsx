import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { asTheme, THEME_COOKIE } from '../lib/preferences.ts';
import './globals.css';

// Every page depends on who is signed in, so none is made at build time.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { default: 'Levi', template: '%s · Levi' },
  robots: { index: false },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const theme = asTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang="en" data-theme={theme === 'system' ? undefined : theme} className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
