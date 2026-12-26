import { ChartLine, Database, GitPullRequest, House, Layers, LayoutGrid, type LucideIcon, ScrollText, Settings, Users } from 'lucide-react';

export interface Section {
  href: string;
  name: string;
  /** For the narrow bar on phones, where seven names have to fit. */
  short?: string;
  icon: LucideIcon;
}

/** What an address belongs to: "/projects/shop/logs" is the section "logs" of the project "shop". */
export function whereIs(path: string): { slug?: string; section: string; rest?: string } {
  const [first = '', slug, section = '', rest] = path.split('/').slice(1);
  return first === 'projects' && slug ? { slug: decodeURIComponent(slug), section, rest } : { section: first };
}

/** The links of the sidebar: for all projects, or for one. Only a project that keeps files can have a database. */
export function sectionsOf(slug: string | undefined, projects: readonly { slug: string; keepsFiles: boolean }[]): Section[] {
  if (!slug) {
    return [
      { href: '/', name: 'Projects', icon: LayoutGrid },
      { href: '/deployments', name: 'Deployments', icon: Layers },
      { href: '/metrics', name: 'Metrics', icon: ChartLine },
      { href: '/analytics', name: 'Analytics', icon: Users },
      { href: '/github', name: 'GitHub', icon: GitPullRequest },
    ];
  }
  const base = `/projects/${slug}`;
  return [
    { href: base, name: 'Overview', icon: House },
    { href: `${base}/deployments`, name: 'Deployments', short: 'Deploys', icon: Layers },
    { href: `${base}/logs`, name: 'Logs', icon: ScrollText },
    { href: `${base}/metrics`, name: 'Metrics', icon: ChartLine },
    { href: `${base}/analytics`, name: 'Analytics', icon: Users },
    ...(projects.some((p) => p.slug === slug && p.keepsFiles) ? [{ href: `${base}/database`, name: 'Database', icon: Database }] : []),
    { href: `${base}/settings`, name: 'Settings', icon: Settings },
  ];
}

export const isCurrent = (section: Section, path: string) =>
  section.href === path || (section.href.endsWith('/deployments') && path.startsWith(`${section.href}/`));
