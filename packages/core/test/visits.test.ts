import { describe, expect, it } from 'vitest';
import { isBot, readAgent, readCountry, readPageView } from '../src/index.ts';

const HOST = 'shop.example.com';
const read = (over: object) => readPageView(JSON.stringify({ id: '0123456789abcdef', path: '/', ...over }), HOST);

describe('reading a page view', () => {
  it('keeps the path, but nothing that can hold personal data', () => {
    expect(read({ path: '/a/b/?token=1#x', seconds: 12.4 })).toEqual({ id: '0123456789abcdef', path: '/a/b', source: null, seconds: 12 });
    expect(read({ path: '/' })?.path).toBe('/');
    expect(read({ path: '/%E3%81%82' })?.path).toBe('/あ');
    expect(read({ path: '/100%' })?.path).toBe('/100%');
    expect(read({ path: `/${'x'.repeat(2_000)}` })?.path).toHaveLength(300);
  });

  it('names the source', () => {
    const source = (referrer: string) => read({ referrer })?.source;
    expect(source('')).toBe('');
    expect(source('nonsense')).toBe('');
    expect(source(`https://${HOST}`)).toBe(null);
    expect(source('https://www.google.co.in')).toBe('Google');
    expect(source('https://old.reddit.com')).toBe('Reddit');
    expect(source('https://t.co')).toBe('X');
    expect(source('android-app://com.google.android.googlequicksearchbox')).toBe('Google');
    expect(source('https://www.notgoogle.com')).toBe('notgoogle.com');
    expect(source('https://google.com.evil.example')).toBe('google.com.evil.example');
    expect(read({ referrer: 'https://t.co', campaign: 'newsletter' })?.source).toBe('newsletter');
  });

  it('ignores what does not fit', () => {
    for (const body of ['', 'null', '[]', '5', '"x"', '{', '{}']) expect(readPageView(body, HOST), body).toBeUndefined();
    for (const over of [{ id: 'x' }, { id: 5 }, { path: 'relative' }, { path: 5 }, { path: '\u0000' }]) expect(read(over), JSON.stringify(over)).toBeUndefined();
    expect(read({ path: '/a\u0000b%00\u202ec\ud800', seconds: -5, referrer: 5, campaign: {} })).toMatchObject({ path: '/abc', seconds: 0, source: null });
    expect(read({ path: '/a%00b' })?.path).toBe('/ab');
    expect(read({ seconds: 1e12 })?.seconds).toBe(86_400);
  });
});

it('reads browser, system and device', () => {
  const all = (agent: string) => Object.values(readAgent(agent)).join(', ');
  expect(all('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0')).toBe('Edge, Windows, Computer');
  expect(all('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36')).toBe('Chrome, Android, Phone');
  expect(all('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36')).toBe('Chrome, Android, Tablet');
  expect(all('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1')).toBe('Safari, iOS, Phone');
  expect(all('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1')).toBe('Chrome, iOS, Phone');
  expect(all('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0')).toBe('Firefox, macOS, Computer');
  expect(all('something else entirely')).toBe('Other, Other, Computer');
});

it('knows bots and countries', () => {
  for (const agent of ['', 'curl/8.0', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/143.0']) expect(isBot(agent), agent).toBe(true);
  expect(isBot('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36')).toBe(false);
  expect(['IN', 'XX', 'T1', 'in', '', null].map(readCountry)).toEqual(['IN', null, null, null, null, null]);
});
