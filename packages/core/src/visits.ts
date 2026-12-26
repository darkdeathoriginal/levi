/** Served at every app's own address, by the dashboard. */
export const VISIT_SCRIPT_PATH = '/_levi/script.js';
export const VISIT_PATH = '/_levi/view';

export const VISIT_RANGES = {
  '24h': { label: 'Last 24 hours', seconds: 86_400, step: 3_600, each: 'hour' },
  '7d': { label: 'Last 7 days', seconds: 7 * 86_400, step: 6 * 3_600, each: '6 hours' },
  '30d': { label: 'Last 30 days', seconds: 30 * 86_400, step: 86_400, each: 'day' },
  '90d': { label: 'Last 90 days', seconds: 90 * 86_400, step: 86_400, each: 'day' },
} as const;
export type VisitRange = keyof typeof VISIT_RANGES;

/** The source of someone who typed the address or used a bookmark. */
export const DIRECT = '';

export interface PageView {
  /** Chosen by the browser, so that it can report later how long the page was looked at. */
  id: string;
  path: string;
  /** Where the visitor came from. Null when they were on this site already. */
  source: string | null;
  seconds: number;
}

/** Text from strangers: one line, without invisible characters, and not too long. */
const clean = (text: string, length: number) =>
  text
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/gu, '')
    .trim()
    .slice(0, length);

const KNOWN: [RegExp, string][] = [
  [/(^|\.)google(\.[a-z]{2,3}){1,2}$|^com\.google\.android\.googlequicksearchbox$/, 'Google'],
  [/(^|\.)bing\.com$/, 'Bing'],
  [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'],
  [/(^|\.)yahoo(\.[a-z]{2,3}){1,2}$/, 'Yahoo'],
  [/^(t\.co|(.+\.)?twitter\.com|(.+\.)?x\.com)$/, 'X'],
  [/(^|\.)facebook\.com$/, 'Facebook'],
  [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)reddit\.com$|^com\.reddit\.frontpage$/, 'Reddit'],
  [/(^|\.)youtube\.com$|^youtu\.be$/, 'YouTube'],
  [/(^|\.)linkedin\.com$|^lnkd\.in$/, 'LinkedIn'],
  [/(^|\.)whatsapp\.com$/, 'WhatsApp'],
  [/^t\.me$|(^|\.)telegram\.org$/, 'Telegram'],
  [/^github\.com$/, 'GitHub'],
  [/(^|\.)chatgpt\.com$/, 'ChatGPT'],
];

function sourceOf(referrer: string, host: string): string | null {
  if (!URL.canParse(referrer)) return DIRECT;
  const from = new URL(referrer).hostname.toLowerCase();
  if (!from) return DIRECT;
  if (from === host) return null;
  return KNOWN.find(([pattern]) => pattern.test(from))?.[1] ?? clean(from.replace(/^www\./, ''), 100);
}

function pathOf(value: string): string | undefined {
  if (!value.startsWith('/')) return undefined;
  // What comes after "?" can hold names, addresses and keys, so it is never kept.
  let path = value.split(/[?#]/)[0]!;
  try {
    path = decodeURI(path);
  } catch {
    // Not valid, but still the address that was visited.
  }
  return clean(path, 300).replace(/(.)\/+$/, '$1');
}

/** Reads what the script sent. Anything may arrive here, so whatever does not fit is no page view. */
export function readPageView(body: string, host: string): PageView | undefined {
  let sent: Record<string, unknown>;
  try {
    sent = Object(JSON.parse(body));
  } catch {
    return undefined;
  }
  const { id, path: rawPath, referrer, campaign, seconds } = sent;
  if (typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id) || typeof rawPath !== 'string') return undefined;
  const path = pathOf(rawPath);
  if (!path) return undefined;
  const named = typeof campaign === 'string' ? clean(campaign, 100) : '';
  return {
    id,
    path,
    source: named || (typeof referrer === 'string' ? sourceOf(referrer, host) : null),
    seconds: typeof seconds === 'number' && seconds > 0 ? Math.min(Math.round(seconds), 86_400) : 0,
  };
}

const BOT = /bot|crawl|spider|slurp|headless|lighthouse|preview|monitor|uptime|curl|wget|python|java\/|okhttp|axios|node|scrapy|facebookexternalhit|whatsapp/i;
export const isBot = (agent: string) => agent.length < 20 || BOT.test(agent);

const BROWSERS: [RegExp, string][] = [
  [/Instagram/, 'Instagram app'],
  [/FBAN|FBAV/, 'Facebook app'],
  [/Edg(A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/SamsungBrowser/, 'Samsung Internet'],
  [/Firefox|FxiOS/, 'Firefox'],
  [/Chrome|CriOS/, 'Chrome'],
  [/Safari/, 'Safari'],
];
const SYSTEMS: [RegExp, string][] = [
  [/Android/, 'Android'],
  [/iPhone|iPad|iPod/, 'iOS'],
  [/Windows/, 'Windows'],
  [/CrOS/, 'ChromeOS'],
  [/Mac OS X/, 'macOS'],
  [/Linux/, 'Linux'],
];
const first = (list: [RegExp, string][], agent: string) => list.find(([pattern]) => pattern.test(agent))?.[1] ?? 'Other';

export function readAgent(agent: string): { browser: string; system: string; device: string } {
  const tablet = /iPad|Tablet/.test(agent) || (/Android/.test(agent) && !/Mobile/.test(agent));
  return {
    browser: first(BROWSERS, agent),
    system: first(SYSTEMS, agent),
    device: tablet ? 'Tablet' : /Mobi|iPhone|iPod/.test(agent) ? 'Phone' : 'Computer',
  };
}

/** Cloudflare's code for the country. XX means unknown and T1 is the Tor network. */
export const readCountry = (code: string | null) => (code && /^[A-Z]{2}$/.test(code) && code !== 'XX' ? code : null);
