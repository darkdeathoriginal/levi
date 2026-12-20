import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

// Every page depends on who is signed in, so none is made at build time.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { default: 'Levi', template: '%s · Levi' },
  robots: { index: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
