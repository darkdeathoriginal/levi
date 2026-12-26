import { expect, it } from 'vitest';
import { RateLimit } from '../src/lib/rate-limit.ts';

it('stops too many events of one key, until the time is over', () => {
  const limit = new RateLimit(2, 1_000);
  expect([limit.allows('a', 5_000), limit.allows('a', 5_001), limit.allows('a', 5_002)]).toEqual([true, true, false]);
  expect(limit.allows('b', 5_003)).toBe(true);
  expect(limit.allows('a', 6_000)).toBe(true);
});
