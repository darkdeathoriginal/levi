import { expect, it } from 'vitest';
import { axisTicks, formatNumber, segments } from '../src/lib/scale.ts';

it('makes round axes that cover the data', () => {
  expect(axisTicks(0)).toEqual([0, 1]);
  expect(axisTicks(100)).toEqual([0, 25, 50, 75, 100]);
  expect(axisTicks(0.3)).toEqual([0, 0.1, 0.2, 0.3]);
  for (const max of [0.0012, 0.7, 1, 3, 7, 42, 99, 512, 1234, 98_765]) {
    const ticks = axisTicks(max);
    expect(ticks.at(-1)).toBeGreaterThanOrEqual(max * 0.999);
    expect(ticks.length).toBeLessThanOrEqual(6);
  }
});

it('writes numbers briefly', () => {
  expect([0, 1, 0.123, 12.34, 512.7, 9_999, 12_345].map(formatNumber)).toEqual(['0', '1', '0.12', '12.3', '513', '9,999', '12.3K']);
});

it('keeps gaps', () => {
  const points = [1, 2, null, null, 3].map((value, time) => ({ time, value }));
  expect(segments(points).map((s) => s.map((p) => p.value))).toEqual([[1, 2], [3]]);
});
