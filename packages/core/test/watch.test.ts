import { describe, expect, it } from 'vitest';
import { duration, type Look, watch, type Watched } from '../src/index.ts';

const MINUTE = 60_000;
const times = { afterMs: 2 * MINUTE, settleMs: MINUTE };

/** One look a minute. Returns the warning after each. */
function follow(looks: Partial<Look>[], known?: string) {
  let state: Watched | undefined;
  return looks.map((look, i) => {
    const result = watch(state, { at: i * MINUTE, restarts: 0, ...look }, known, times);
    state = result.state;
    return (known = result.warning);
  });
}
const bad = { problem: 'it does not answer' };
const DOWN = 'is down: it does not answer';

describe('watching an app', () => {
  it('warns when a problem lasts, and ends the warning when the app stays fine', () => {
    expect(follow([{}, bad, bad, bad, bad, {}, bad, {}, {}])).toEqual([undefined, undefined, undefined, DOWN, DOWN, DOWN, DOWN, DOWN, undefined]);
  });

  it('says nothing about short breaks', () => {
    expect(follow([bad, bad, {}, bad, bad, {}]).every((w) => w === undefined)).toBe(true);
  });

  it('warns about crashes even if the app always answers when it is asked', () => {
    const warnings = follow([5, 6, 7, 8, 8].map((restarts) => ({ restarts })));
    expect(warnings.slice(0, 3)).toEqual([undefined, undefined, undefined]);
    expect(warnings[3]).toBe('keeps crashing: it was restarted 3 times in the last 10 minutes');
  });

  it('forgets crashes after a while, and does not count those from before it looked', () => {
    const counts = [0, 3, ...Array<number>(12).fill(3)];
    const warnings = follow(counts.map((restarts) => ({ restarts })));
    expect(warnings[1]).toContain('3 times');
    expect(warnings.at(-1)).toBeUndefined();
    expect(follow([{ restarts: 40 }, { restarts: 41 }])).toEqual([undefined, undefined]);
    expect(follow([1, 2, 3, 4, 5].map((n) => ({ at: n * 11 * MINUTE, restarts: n })))).toEqual(Array(5).fill(undefined));
  });

  it('starts counting again for a new container', () => {
    expect(follow([{ restarts: 2 }, { restarts: 0 }, { restarts: 2 }])).toEqual([undefined, undefined, undefined]);
  });

  it('keeps a warning that is already out until it knows better', () => {
    expect(follow([bad, {}, {}], DOWN)).toEqual([DOWN, DOWN, undefined]);
  });
});

it('says how long something took', () => {
  expect([1, 5 * MINUTE, 60 * MINUTE, 150 * MINUTE, 72 * 60 * MINUTE].map(duration)).toEqual(['1 minute', '5 minutes', '60 minutes', '3 hours', '3 days']);
});
