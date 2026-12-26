/** Counts events for each key, and says when there were too many. Everything is forgotten when the time is over. */
export class RateLimit {
  readonly #limit: number;
  readonly #ms: number;
  #counts = new Map<string, number>();
  #since = 0;

  constructor(limit: number, ms: number) {
    this.#limit = limit;
    this.#ms = ms;
  }

  allows(key: string, now = Date.now()): boolean {
    if (now - this.#since >= this.#ms) {
      this.#counts.clear();
      this.#since = now;
    }
    const count = (this.#counts.get(key) ?? 0) + 1;
    this.#counts.set(key, count);
    return count <= this.#limit;
  }
}
