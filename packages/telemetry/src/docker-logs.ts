import { fixedTime, type LogLine } from './logs.ts';

const MAX_LINE = 64_000;

/**
 * Reads Docker's log stream, asked for with timestamps. It arrives in frames: one byte for stdout or
 * stderr, three unused, four for the length, then a time and a piece of output. Network chunks can end
 * anywhere, and a very long line comes in several frames, of which only the last ends with a newline.
 */
export class DockerLogParser {
  #rest: Buffer = Buffer.alloc(0);
  readonly #partial: Record<'stdout' | 'stderr', { time: string; text: string } | undefined> = { stdout: undefined, stderr: undefined };

  push(chunk: Buffer): Omit<LogLine, 'deployment'>[] {
    let data = this.#rest.length ? Buffer.concat([this.#rest, chunk]) : chunk;
    const lines: Omit<LogLine, 'deployment'>[] = [];
    while (data.length >= 8) {
      const end = 8 + data.readUInt32BE(4);
      if (data.length < end) break;
      const line = this.#frame(data[0] === 2 ? 'stderr' : 'stdout', data.subarray(8, end).toString('utf8'));
      if (line) lines.push(line);
      data = data.subarray(end);
    }
    this.#rest = Buffer.from(data);
    return lines;
  }

  #frame(stream: 'stdout' | 'stderr', text: string): Omit<LogLine, 'deployment'> | undefined {
    const space = text.indexOf(' ');
    if (space < 0) return undefined;
    const begun = this.#partial[stream];
    const time = begun?.time ?? text.slice(0, space);
    const whole = (begun?.text ?? '') + text.slice(space + 1);
    if (!whole.endsWith('\n') && whole.length < MAX_LINE) {
      this.#partial[stream] = { time, text: whole };
      return undefined;
    }
    this.#partial[stream] = undefined;
    const message = whole.slice(0, MAX_LINE).trimEnd();
    // The store does not accept empty lines, and nobody misses them.
    return message ? { time: fixedTime(time), stream, message } : undefined;
  }
}

/** Docker wants "seconds.nanoseconds". */
export function dockerSince(time: string): string {
  const fixed = fixedTime(time);
  return `${new Date(`${fixed.slice(0, 19)}Z`).getTime() / 1000}.${fixed.slice(20, 29)}`;
}
