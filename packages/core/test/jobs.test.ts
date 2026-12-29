import { describe, expect, it } from 'vitest';
import { describeSchedule, nextRun, parseJobPath, parseSchedule, parseTimeZone } from '../src/index.ts';

describe('the address of a job', () => {
  it('is inside the app', () => {
    expect(parseJobPath(' /api/cleanup?all=1&x=%2F ')).toBe('/api/cleanup?all=1&x=%2F');
    expect(parseJobPath('/a#part')).toBe('/a');
    for (const wrong of ['', 'api', 'https://example.com/a', '//example.com', '/\\example.com', '/a b', '/a\r\nHost: b', `/${'a'.repeat(500)}`]) {
      expect(() => parseJobPath(wrong), wrong).toThrow('inside the app');
    }
  });
});

describe('the schedule of a job', () => {
  it('comes from the form', () => {
    expect(parseSchedule({ every: '15' })).toBe('*/15 * * * *');
    expect(parseSchedule({ every: 'hour' })).toBe('0 * * * *');
    expect(parseSchedule({ every: 'day', time: '03:05' })).toBe('5 3 * * *');
    expect(parseSchedule({ every: 'week', time: '23:00', day: '0' })).toBe('0 23 * * 0');
    expect(parseSchedule({ every: 'cron', cron: '  0 9   * * mon-fri ' })).toBe('0 9 * * MON-FRI');
  });

  it('is refused if it makes no sense', () => {
    expect(() => parseSchedule({ every: 'day', time: '24:00' })).toThrow('Enter a time');
    expect(() => parseSchedule({ every: 'week', time: '03:00', day: '7' })).toThrow('day of the week');
    expect(() => parseSchedule({ every: 'cron', cron: '0 0 30 2 *' })).toThrow('never comes');
    for (const cron of ['', '* * * *', '0 0 * * * *', '61 * * * *', '@daily', '? * * * *', '*/0 * * * *', 'a b c d e', "0 0 * * ';"]) {
      expect(() => parseSchedule({ every: 'cron', cron }), cron).toThrow('Not a cron expression');
    }
  });

  it('is shown in words if it is a simple one', () => {
    const words = { '*/15 * * * *': 'Every 15 minutes', '* * * * *': 'Every minute', '0 * * * *': 'Every hour', '5 3 * * *': 'Every day at 03:05', '0 23 * * 0': 'Every Sunday at 23:00', '0 23 * * 7': 'Every Sunday at 23:00' };
    for (const [schedule, text] of Object.entries(words)) expect(describeSchedule(schedule)).toBe(text);
    for (const other of ['*/7 * * * *', '0 9 * * MON-FRI', '0 0 1 * *', '5 * * * *']) expect(describeSchedule(other)).toBe(other);
  });

  it('knows time zones', () => {
    expect(parseTimeZone('Asia/Kolkata')).toBe('Asia/Kolkata');
    for (const wrong of ['', 'Mars/One']) expect(() => parseTimeZone(wrong)).toThrow('Not a time zone');
    expect(nextRun('0 3 * * *', 'Asia/Kolkata', new Date('2026-12-29T10:00:00Z'))?.toISOString()).toBe('2026-12-29T21:30:00.000Z');
  });

  it('runs once a day, also when clocks change', () => {
    const three = (schedule: string, from: string) => {
      const times: string[] = [];
      for (let at = new Date(from); times.length < 3; ) times.push((at = nextRun(schedule, 'Europe/Berlin', at)!).toISOString().slice(5, 16));
      return times;
    };
    expect(three('30 2 * * *', '2027-03-27T12:00:00Z')).toEqual(['03-28T01:00', '03-29T00:30', '03-30T00:30']);
    expect(three('30 2 * * *', '2027-10-30T12:00:00Z')).toEqual(['10-31T00:30', '11-01T01:30', '11-02T01:30']);
  });

  it('always moves on, even at the very moment', () => {
    const now = new Date('2026-12-29T10:15:00.000Z');
    expect(nextRun('*/15 * * * *', 'UTC', now)?.toISOString()).toBe('2026-12-29T10:30:00.000Z');
  });
});
