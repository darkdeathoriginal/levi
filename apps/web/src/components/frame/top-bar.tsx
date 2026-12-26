'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Fragment } from 'react';
import type { Theme } from '../../lib/preferences.ts';
import { Mark } from '../mark.tsx';
import { AccountMenu } from './account-menu.tsx';
import { isCurrent, sectionsOf, whereIs } from './sections.ts';
import { Switcher, type SwitcherProject } from './switcher.tsx';

/** Where we are, as links to every step above. */
function Path({ projects }: { projects: SwitcherProject[] }) {
  const path = usePathname();
  const { slug, section, rest } = whereIs(path);
  const sections = sectionsOf(slug, projects);
  const here = sections.find((s) => isCurrent(s, path));
  const steps: { name: string; href?: string }[] = [{ name: 'Projects', href: '/' }];
  if (slug) steps.push({ name: slug, href: `/projects/${slug}` });
  if (here && here !== sections[0]) steps.push({ name: here.name, href: here.href });
  if (section === 'new') steps.push({ name: 'New project' });
  if (rest) steps.push({ name: rest });
  return (
    <nav aria-label="Path" className="hidden min-w-0 items-center gap-2 md:flex">
      {steps.map(({ name, href }, i) => (
        <Fragment key={name}>
          {i > 0 && (
            <span aria-hidden className="text-line-strong">
              /
            </span>
          )}
          {href && i < steps.length - 1 ? (
            <Link href={href} className="truncate text-muted hover:text-ink">
              {name}
            </Link>
          ) : (
            <span aria-current="page" className="truncate">
              {name}
            </span>
          )}
        </Fragment>
      ))}
    </nav>
  );
}

export function TopBar({ projects, email, theme }: { projects: SwitcherProject[]; email: string; theme: Theme }) {
  return (
    <header className="sticky top-0 z-20 flex h-12 items-center border-b border-line bg-page px-4 md:px-6">
      <Path projects={projects} />
      <div className="flex min-w-0 flex-1 items-center gap-3 md:hidden">
        <Link href="/" aria-label="Levi, all projects" className="flex p-1">
          <Mark className="size-6" />
        </Link>
        <div className="max-w-56 min-w-0 flex-1">
          <Switcher projects={projects} />
        </div>
        <span className="ml-auto">
          <AccountMenu email={email} theme={theme} small />
        </span>
      </div>
    </header>
  );
}

/** On phones, the sections are at the bottom, in reach of the thumb. */
export function BottomBar({ projects }: { projects: SwitcherProject[] }) {
  const path = usePathname();
  const { slug } = whereIs(path);
  return (
    <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-20 grid auto-cols-fr grid-flow-col border-t border-line bg-page pb-[env(safe-area-inset-bottom)] md:hidden">
      {sectionsOf(slug, projects).map((section) => {
        const { href, name, short = name, icon: Icon } = section;
        return (
          <Link
            key={href}
            href={href}
            aria-current={isCurrent(section, path) ? 'page' : undefined}
            title={short === name ? undefined : name}
            className="flex min-w-0 flex-col items-center gap-0.5 py-2 text-[10px] tracking-tight text-muted min-[375px]:text-[11px] aria-[current]:font-medium aria-[current]:text-ink"
          >
            <Icon aria-hidden className="size-5" />
            <span className="max-w-full truncate">{short}</span>
          </Link>
        );
      })}
    </nav>
  );
}
