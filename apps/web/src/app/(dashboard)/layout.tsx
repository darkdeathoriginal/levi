import { listAlerts } from '@levi/db';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { server } from '../../lib/server.ts';
import { requireUser } from '../../lib/session.ts';
import { SignOut } from './sign-out.tsx';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const alerts = await listAlerts(server().db);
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
      {alerts.length > 0 && (
        <div role="alert" className="border-b border-bad/50 bg-panel">
          <ul className="mx-auto grid max-w-5xl gap-1 px-4 py-2 text-sm text-bad">
            {alerts.map((a) => (
              <li key={a.id}>{a.message}</li>
            ))}
          </ul>
        </div>
      )}
      <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
    </>
  );
}
