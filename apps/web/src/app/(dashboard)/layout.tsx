import { listAlerts, listProjects } from '@levi/db';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { Sidebar } from '../../components/frame/sidebar.tsx';
import { BottomBar, TopBar } from '../../components/frame/top-bar.tsx';
import { asTheme, SIDEBAR_COOKIE, THEME_COOKIE } from '../../lib/preferences.ts';
import { server } from '../../lib/server.ts';
import { requireUser } from '../../lib/session.ts';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const { db } = server();
  const [alerts, summaries, jar] = await Promise.all([listAlerts(db), listProjects(db), cookies()]);
  const projects = summaries.map(({ project, latest }) => ({ slug: project.slug, state: latest?.state ?? null, keepsFiles: project.storage.length > 0 }));
  const theme = asTheme(jar.get(THEME_COOKIE)?.value);
  return (
    <div className="flex min-h-dvh">
      <a href="#content" className="button sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-30">
        Skip to the content
      </a>
      <Sidebar projects={projects} email={user.email} theme={theme} startSmall={jar.get(SIDEBAR_COOKIE)?.value === 'small'} />
      <div className="min-w-0 flex-1">
        <TopBar projects={projects} email={user.email} theme={theme} />
        {alerts.length > 0 && (
          <ul role="alert" className="grid gap-1 border-b border-bad/50 bg-panel px-4 py-2 text-bad md:px-6">
            {alerts.map((a) => (
              <li key={a.id}>{a.message}</li>
            ))}
          </ul>
        )}
        <main id="content" tabIndex={-1} className="mx-auto max-w-6xl px-4 pt-6 pb-24 outline-none md:px-6 md:pb-12">
          {children}
        </main>
      </div>
      <BottomBar projects={projects} />
    </div>
  );
}
