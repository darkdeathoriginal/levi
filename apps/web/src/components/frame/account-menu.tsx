'use client';

import { LogOut, Monitor, Moon, Sun, UserRound } from 'lucide-react';
import { useState } from 'react';
import { type Theme, THEME_COOKIE } from '../../lib/preferences.ts';
import { remember } from '../../lib/remember.ts';
import { Menu } from '../menu.tsx';

const CHOICES = [
  { value: 'system', name: 'System', icon: Monitor },
  { value: 'light', name: 'Light', icon: Sun },
  { value: 'dark', name: 'Dark', icon: Moon },
] as const;

export function AccountMenu({ email, theme: start, small }: { email: string; theme: Theme; small?: boolean }) {
  const [theme, setTheme] = useState(start);

  function choose(next: Theme) {
    setTheme(next);
    remember(THEME_COOKIE, next);
    if (next === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = next;
  }
  async function signOut() {
    await fetch('/api/auth/sign-out', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    // A full load, so nothing of the old session stays in memory.
    window.location.assign('/login');
  }

  return (
    <Menu
      align="start"
      width="w-60"
      label={`Account ${email}`}
      className={small ? 'button-icon' : 'flex h-9 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left hover:bg-hover'}
      trigger={
        <>
          <UserRound aria-hidden className="size-4 shrink-0 text-muted" />
          {!small && <span className="truncate">{email}</span>}
        </>
      }
    >
      {small && <p className="truncate px-2 py-1.5 text-muted">{email}</p>}
      <fieldset className="flex items-center justify-between gap-2 px-2 py-1">
        <legend className="float-left mr-auto">Theme</legend>
        <span className="flex rounded-md border border-line p-0.5">
          {CHOICES.map(({ value, name, icon: Icon }) => (
            <label key={value} title={name} className="grid size-7 cursor-pointer place-items-center rounded text-muted has-checked:bg-hover has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-link">
              <input type="radio" name={small ? 'theme-small' : 'theme'} value={value} checked={theme === value} onChange={() => choose(value)} className="sr-only" aria-label={name} />
              <Icon aria-hidden className="size-4" />
            </label>
          ))}
        </span>
      </fieldset>
      <button type="button" className="menu-item mt-1 border-t border-line" onClick={signOut}>
        <LogOut aria-hidden className="size-4 text-muted" />
        Sign out
      </button>
    </Menu>
  );
}
