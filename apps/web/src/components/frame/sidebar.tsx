'use client';

import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { SIDEBAR_COOKIE, type Theme } from '../../lib/preferences.ts';
import { remember } from '../../lib/remember.ts';
import { AccountMenu } from './account-menu.tsx';
import { isCurrent, sectionsOf, whereIs } from './sections.ts';
import { Switcher, type SwitcherProject } from './switcher.tsx';

interface Props {
  projects: SwitcherProject[];
  email: string;
  theme: Theme;
  startSmall: boolean;
}

export const Mark = () => <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-copper" />;

export function Sidebar({ projects, email, theme, startSmall }: Props) {
  const path = usePathname();
  const { slug } = whereIs(path);
  const [small, setSmall] = useState(startSmall);
  const Toggle = small ? PanelLeftOpen : PanelLeftClose;

  function toggle() {
    remember(SIDEBAR_COOKIE, small ? 'open' : 'small');
    setSmall(!small);
  }

  return (
    <aside className={`sticky top-0 hidden h-dvh shrink-0 flex-col gap-3 border-r border-line bg-page p-3 md:flex ${small ? 'w-14' : 'w-60'}`}>
      <div className={`flex h-8 items-center ${small ? 'justify-center' : 'justify-between pl-2'}`}>
        {!small && (
          <Link href="/" className="flex items-center gap-2 text-base font-semibold">
            <Mark />
            Levi
          </Link>
        )}
        <button type="button" className="button-icon" onClick={toggle} aria-label={small ? 'Show the sidebar' : 'Make the sidebar small'} title={small ? 'Show the sidebar' : 'Make the sidebar small'}>
          <Toggle aria-hidden className="size-4" />
        </button>
      </div>
      <Switcher projects={projects} small={small} />
      <nav aria-label={slug ? `Project ${slug}` : 'All projects'} className="grid gap-0.5">
        {sectionsOf(slug).map((section) => {
          const { href, name, icon: Icon } = section;
          const current = isCurrent(section, path);
          return (
            <Link
              key={href}
              href={href}
              title={small ? name : undefined}
              aria-label={small ? name : undefined}
              aria-current={current ? 'page' : undefined}
              className={`flex h-8 items-center gap-2.5 rounded-md text-muted hover:bg-hover hover:text-ink aria-[current]:bg-hover aria-[current]:font-medium aria-[current]:text-ink ${small ? 'justify-center' : 'px-2'}`}
            >
              <Icon aria-hidden className="size-4 shrink-0" />
              {!small && name}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto">
        <AccountMenu email={email} theme={theme} small={small} />
      </div>
    </aside>
  );
}
