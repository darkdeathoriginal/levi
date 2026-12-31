import { randomBytes } from 'node:crypto';
import { expect, it } from 'vitest';
import { githubState, isGithubState } from '../src/lib/github-state.ts';
import { readBody } from '../src/lib/read-body.ts';

it('accepts an answer from GitHub only for the person who asked, and for an hour', () => {
  const key = randomBytes(32);
  const now = Date.now();
  const state = githubState(key, 'me', now);
  expect(isGithubState(key, 'me', state, now + 3_500_000)).toBe(true);
  expect(isGithubState(key, 'me', state, now + 3_700_000)).toBe(false);
  expect(isGithubState(key, 'someone else', state, now)).toBe(false);
  expect(isGithubState(randomBytes(32), 'me', state, now)).toBe(false);
  const later = `${Number(state.split('.')[0]) + 1_000}.${state.split('.')[1]}`;
  for (const wrong of ['', 'planted', later, `${state}0`]) expect(isGithubState(key, 'me', wrong, now), wrong).toBe(false);
});

it('stops reading a body that is too long, also when its length is not known in advance', async () => {
  let given = 0;
  const endless = new ReadableStream<Uint8Array>({
    pull(controller) {
      given += 1_000;
      controller.enqueue(new Uint8Array(1_000));
    },
  });
  const post = (body: BodyInit, headers = {}) => new Request('http://levi.test', { method: 'POST', body, headers, duplex: 'half' } as RequestInit);
  expect(await readBody(post(endless), 10_000)).toBeUndefined();
  expect(given).toBeLessThan(20_000);
  expect(await readBody(post('x', { 'content-length': '10001' }), 10_000)).toBeUndefined();
  expect((await readBody(post('grüße'), 7))?.toString()).toBe('grüße');
  expect((await readBody(new Request('http://levi.test', { method: 'POST' }), 7))?.length).toBe(0);
});
