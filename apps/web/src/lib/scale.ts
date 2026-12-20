/** Round steps for an axis from zero: 1, 2, 2.5 or 5 times a power of ten. */
export function axisTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const rough = max / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough * 0.999)!;
  const ticks = [0];
  while (ticks.at(-1)! < max * 0.999) ticks.push(Number((ticks.length * step).toPrecision(12)));
  return ticks;
}

export function formatNumber(value: number): string {
  if (value >= 10_000) return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
  const digits = value >= 100 || Number.isInteger(value) ? 0 : value >= 10 ? 1 : 2;
  return new Intl.NumberFormat('en', { maximumFractionDigits: digits }).format(value);
}

/** Splits a line where there is no data, so that a gap is shown as a gap. */
export function segments<T extends { value: number | null }>(points: T[]): (T & { value: number })[][] {
  const result: (T & { value: number })[][] = [];
  let current: (T & { value: number })[] | undefined;
  for (const point of points) {
    if (point.value === null) current = undefined;
    else {
      if (!current) result.push((current = []));
      current.push({ ...point, value: point.value });
    }
  }
  return result;
}
