import { describe, expect, it } from 'vitest';
import { hasPreviewPass, isPassword, pathInside, plainHost, PREVIEW_COOKIE, previewPass, protectPassword, UNLOCKED_SECONDS } from '../src/index.ts';

describe('the password of previews', () => {
  it('is stored in a way that proves it, but does not show it', async () => {
    const stored = await protectPassword('correct horse');
    expect(stored).not.toContain('correct');
    expect(await protectPassword('correct horse')).not.toBe(stored);
    expect(await isPassword('correct horse', stored)).toBe(true);
    // Pasted with a space, and an "é" written as two characters.
    expect(await isPassword(' correct horse\n', stored)).toBe(true);
    expect(await isPassword('caf\u0065\u0301 noir', await protectPassword('caf\u00e9 noir'))).toBe(true);
    for (const wrong of ['', 'correct', 'Correct horse', 'x'.repeat(10_000)]) expect(await isPassword(wrong, stored)).toBe(false);
  });

  it('must not be too short or too long', async () => {
    for (const wrong of ['', '1234567', '       1       ', 'x'.repeat(201)]) await expect(protectPassword(wrong)).rejects.toThrow('8 to 200 characters');
  });
});

describe('the pass of a visitor', () => {
  const key = Buffer.alloc(32, 1);
  const host = 'shop-git-new.apps.test';
  const now = 1_800_000_000_000;
  const cookie = `${PREVIEW_COOKIE}=${previewPass(key, host, 'stored', now)}`;

  it('opens one address, for a limited time', () => {
    expect(hasPreviewPass(key, host, 'stored', cookie, now)).toBe(true);
    expect(hasPreviewPass(key, host, 'stored', cookie, now + UNLOCKED_SECONDS * 1_000)).toBe(true);
    expect(hasPreviewPass(key, host, 'stored', cookie, now + UNLOCKED_SECONDS * 1_000 + 1)).toBe(false);
    expect(hasPreviewPass(key, 'shop-git-other.apps.test', 'stored', cookie, now)).toBe(false);
  });

  it('ends when the password is replaced, and cannot be made up or extended', () => {
    expect(hasPreviewPass(key, host, 'another', cookie, now)).toBe(false);
    expect(hasPreviewPass(Buffer.alloc(32, 2), host, 'stored', cookie, now)).toBe(false);
    const longer = cookie.replace(/=\d+/, `=${now * 2}`);
    for (const wrong of ['', PREVIEW_COOKIE, `${PREVIEW_COOKIE}=`, `${PREVIEW_COOKIE}=1.2`, longer, `x${cookie}`, `${cookie}0`]) {
      expect(hasPreviewPass(key, host, 'stored', wrong, now), wrong).toBe(false);
    }
  });

  it('is found between other cookies, also ones with the same name', () => {
    expect(hasPreviewPass(key, host, 'stored', `a=b; ${PREVIEW_COOKIE}=junk; ${cookie}; c=d`, now)).toBe(true);
  });
});

it('reads the name of a Host header', () => {
  expect(plainHost('Shop.Apps.test.:8080')).toBe('shop.apps.test');
});

it('only goes on to a page at the same address', () => {
  for (const path of ['/', '/a/b?c=d&e=%2F', '/a?next=https://evil.test']) expect(pathInside(path)).toBe(path);
  for (const wrong of ['', 'https://evil.test', '//evil.test', '/\\evil.test', '/\t/evil.test', '/.//evil.test', '/a/..//evil.test', 'javascript:alert(1)']) {
    expect(pathInside(wrong), wrong).toBe('/');
  }
});
