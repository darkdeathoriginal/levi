/** Kept in cookies, so that the server already sends the page the way someone wants it. */
export const THEME_COOKIE = 'levi-theme';
export const SIDEBAR_COOKIE = 'levi-sidebar';

export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];
export const asTheme = (value: string | undefined): Theme => THEMES.find((t) => t === value) ?? 'system';
