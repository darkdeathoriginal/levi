import Link from 'next/link';
import type { ReactNode } from 'react';
import { requireUser } from '../../lib/session.ts';
import { SignOut } from './sign-out.tsx';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  return (
    <>
      <header className="border-b border-line bg-panel">
        <div className="mx-auto flex max-w-5xl items-center gap-4 px-4 py-3">
          <Link href="/" className="mr-auto flex items-center gap-2 text-lg font-semibold">
            <span aria-hidden className="size-2.5 rounded-full bg-copper" />
            Levi
          </Link>
          <Link href="/github" className="text-sm font-medium hover:text-denim">
            GitHub
          </Link>
          <span className="hidden truncate text-sm text-muted sm:block">{user.email}</span>
          <SignOut />
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
    </>
  );
}
