'use client';

import type { DeploymentState } from '@levi/core';
import { Check, ChevronsUpDown, LayoutGrid, Plus } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { Menu } from '../menu.tsx';
import { StateDot } from '../state-badge.tsx';
import { whereIs } from './sections.ts';

export interface SwitcherProject {
  keepsFiles: boolean;
  slug: string;
  state: DeploymentState | null;
}

const SAME_SECTION = ['deployments', 'logs', 'metrics', 'settings'];

/** Goes to another project, and stays in the same section: from one project's logs to another's. */
export function Switcher({ projects, small }: { projects: SwitcherProject[]; small?: boolean }) {
  const { slug, section } = whereIs(usePathname());
  const [filter, setFilter] = useState('');
  const shown = projects.filter((p) => p.slug.includes(filter.trim().toLowerCase()));
  const suffix = slug && SAME_SECTION.includes(section) ? `/${section}` : '';
  const current = projects.find((p) => p.slug === slug);

  return (
    <Menu
      align="start"
      width="w-64"
      label={slug ? `Project ${slug}, switch` : 'All projects, go to one'}
      className={
        small
          ? 'button-icon'
          : 'flex h-9 w-full min-w-0 items-center gap-2 rounded-md border border-line-strong bg-panel px-2.5 text-left font-medium hover:bg-hover'
      }
      trigger={
        small ? (
          <ChevronsUpDown aria-hidden className="size-4" />
        ) : (
          <>
            {current?.state ? <StateDot state={current.state} named /> : <LayoutGrid aria-hidden className="size-4 shrink-0 text-muted" />}
            <span className="truncate">{slug ?? 'All projects'}</span>
            <ChevronsUpDown aria-hidden className="ml-auto size-4 shrink-0 text-muted" />
          </>
        )
      }
    >
      <input
        data-autofocus
        type="search"
        className="input mb-1"
        placeholder="Find a project"
        aria-label="Find a project"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        spellCheck={false}
      />
      <Link href="/" className="menu-item" onClick={() => setFilter('')}>
        <LayoutGrid aria-hidden className="size-4 text-muted" />
        All projects
        {!slug && <Check aria-hidden className="ml-auto size-4" />}
      </Link>
      <div className="max-h-72 overflow-auto">
        {shown.map((p) => (
          <Link key={p.slug} href={`/projects/${p.slug}${suffix}`} className="menu-item" onClick={() => setFilter('')}>
            <span className="grid size-4 shrink-0 place-items-center">{p.state && <StateDot state={p.state} named />}</span>
            <span className="truncate">{p.slug}</span>
            {p.slug === slug && <Check aria-hidden className="ml-auto size-4 shrink-0" />}
          </Link>
        ))}
        {shown.length === 0 && projects.length > 0 && <p className="px-2 py-1.5 text-muted">No project has this name.</p>}
      </div>
      <Link href="/new" className="menu-item mt-1 border-t border-line">
        <Plus aria-hidden className="size-4 text-muted" />
        New project
      </Link>
    </Menu>
  );
}
