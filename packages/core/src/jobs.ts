import { Cron } from 'croner';
import { InputError } from './errors.ts';

/** Asked for by the live app's jobs, if the app has a variable of this name. Vercel uses the same one. */
export const JOB_SECRET = 'CRON_SECRET';
export const MAX_JOBS = 20;

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** What the form offers. Everything becomes a cron expression. */
export interface ScheduleChoice {
  every: string;
  time?: string;
  day?: string;
  cron?: string;
}

export function parseJobPath(value: string): string {
  const path = value.trim();
  const base = 'http://app.invalid';
  if (!/^\/(?!\/)[\x21-\x7e]*$/.test(path) || path.length > 500 || !URL.canParse(path, base)) {
    throw new InputError('Enter an address inside the app, such as /api/cleanup');
  }
  const { origin, pathname, search } = new URL(path, base);
  if (origin !== base) throw new InputError('Enter an address inside the app, such as /api/cleanup');
  return pathname + search;
}

export function parseTimeZone(value: string): string {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    if (value) return value;
  } catch {
    // Not known here.
  }
  throw new InputError(`Not a time zone: ${JSON.stringify(value)}`);
}

export function parseSchedule({ every, time = '', day = '', cron = '' }: ScheduleChoice): string {
  if (/^(5|15|30)$/.test(every)) return `*/${every} * * * *`;
  if (every === 'hour') return '0 * * * *';
  if (every === 'day' || every === 'week') {
    const [, hour, minute] = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time) ?? [];
    if (!hour || !minute) throw new InputError('Enter a time, such as 03:00');
    if (every === 'week' && !/^[0-6]$/.test(day)) throw new InputError('Choose a day of the week');
    return `${Number(minute)} ${Number(hour)} * * ${every === 'week' ? day : '*'}`;
  }
  const fields = cron.trim().toUpperCase().split(/\s+/);
  const wrong = new InputError('Not a cron expression. It has five parts, such as 0 3 * * 1-5 for 3:00 from Monday to Friday');
  // The library knows more than cron does, such as seconds.
  if (fields.length !== 5 || !fields.every((f) => /^[\dA-Z*,/-]+$/.test(f))) throw wrong;
  const schedule = fields.join(' ');
  let next: Date | undefined;
  try {
    next = nextRun(schedule, 'UTC', new Date());
  } catch {
    throw wrong;
  }
  if (!next) throw new InputError('This time never comes');
  return schedule;
}

/** The first time after `from`. When clocks change, a time that does not exist that day moves by an hour, and none comes twice. */
export const nextRun = (schedule: string, timeZone: string, from: Date): Date | undefined =>
  new Cron(schedule, { timezone: timeZone, paused: true }).nextRun(from) ?? undefined;

/** In words, if the schedule is a simple one. */
export function describeSchedule(schedule: string): string {
  const [minute = '', hour = '', ...rest] = schedule.split(' ');
  const [date, month, day = ''] = rest;
  if (date === '*' && month === '*') {
    if (hour === '*' && day === '*') {
      const [, n] = /^\*\/(\d+)$/.exec(minute) ?? [];
      // Every 7 minutes would start again at each full hour.
      if (n && 60 % Number(n) === 0 && n !== '1') return `Every ${n} minutes`;
      if (minute === '*') return 'Every minute';
      if (minute === '0') return 'Every hour';
    }
    if (/^\d+$/.test(minute) && /^\d+$/.test(hour)) {
      const time = `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`;
      if (day === '*') return `Every day at ${time}`;
      if (/^[0-7]$/.test(day)) return `Every ${DAYS[Number(day) % 7]} at ${time}`;
    }
  }
  return schedule;
}
