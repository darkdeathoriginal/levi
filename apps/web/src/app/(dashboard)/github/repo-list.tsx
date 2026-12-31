'use client';

import Link from 'next/link';
import { useState } from 'react';

export interface RepoRow {
  id: number;
  fullName: string;
  isPrivate: boolean;
  /** Such as "3 days ago". Worked out on the server, so both sides show the same. */
  pushed?: string;
  /** The projects that use it. */
  projects: string[];
}

const FIRST = 20;

export function RepoList({ repos }: { repos: RepoRow[] }) {
  const [search, setSearch] = useState('');
  const [all, setAll] = useState(false);
  const wanted = search.trim().toLowerCase();
  const found = wanted ? repos.filter((r) => r.fullName.toLowerCase().includes(wanted)) : repos;
  const shown = all ? found : found.slice(0, FIRST);
  return (
    <>
      <input
        type="search"
        className="input mb-3 sm:max-w-sm"
        aria-label="Search repositories"
        placeholder={`Search ${repos.length} ${repos.length === 1 ? 'repository' : 'repositories'}`}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        spellCheck={false}
      />
      {found.length === 0 && <p className="panel px-6 py-12 text-center font-medium">No repository matches</p>}
      <ul className="panel divide-y divide-line empty:hidden">
        {shown.map((r) => {
          const slash = r.fullName.indexOf('/') + 1;
          return (
            <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium">
                  <span className="font-normal text-muted">{r.fullName.slice(0, slash)}</span>
                  {r.fullName.slice(slash)}
                </p>
                <p className="truncate text-[13px] text-muted">{[r.isPrivate ? 'Private' : 'Public', r.pushed && `last push ${r.pushed}`].filter(Boolean).join(' · ')}</p>
              </div>
              {r.projects.length > 0 ? (
                <p className="max-w-32 truncate text-right sm:max-w-60">
                  {r.projects.map((slug, i) => (
                    <span key={slug}>
                      {i > 0 && ', '}
                      <Link href={`/projects/${slug}`} className="link">
                        {slug}
                      </Link>
                    </span>
                  ))}
                </p>
              ) : (
                <Link href={`/new?repo=${encodeURIComponent(r.fullName)}`} className="button" aria-label={`Deploy ${r.fullName}`}>
                  Deploy
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {shown.length < found.length && (
        <p className="mt-3 text-center">
          <button type="button" className="button" onClick={() => setAll(true)}>
            Show all {found.length}
          </button>
        </p>
      )}
    </>
  );
}
