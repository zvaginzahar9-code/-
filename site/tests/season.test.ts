import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/core/env', () => ({ whenNear: () => undefined }));
const { seasonNow, seasonOn } = await import('../src/season/season');

// Kazakhstan is UTC+5: midnight in Karaganda is 19:00 UTC of the day before
const almaty = (iso: string) => new Date(`${iso}+05:00`);

describe('season by the calendar of Kazakhstan', () => {
  it.each([
    ['2026-12-01T00:00:00', 'winter'],
    ['2027-01-31T23:59:59', 'winter'],
    ['2027-02-01T00:00:00', 'spring'],
    ['2027-03-31T23:59:59', 'spring'],
    ['2027-04-01T00:00:00', null],
    ['2027-05-31T12:00:00', null],
    ['2027-06-01T00:00:00', 'summer'],
    ['2027-08-31T23:59:59', 'summer'],
    ['2027-09-01T00:00:00', 'autumn'],
    ['2027-11-30T23:59:59', 'autumn'],
  ] as const)('%s → %s', (iso, season) => {
    expect(seasonOn(almaty(iso))).toBe(season);
  });

  it('changes at midnight in Kazakhstan, not at midnight of the visitor', () => {
    // 1 February 00:30 in Karaganda is still 31 January in Moscow or Berlin
    expect(seasonOn(new Date('2027-01-31T19:30:00Z'))).toBe('spring');
    expect(seasonOn(new Date('2027-01-31T18:30:00Z'))).toBe('winter');
  });

  it('a link shows any season on any day', () => {
    const july = almaty('2027-07-10T12:00:00');
    expect(seasonNow('?season=winter', july)).toBe('winter');
    expect(seasonNow('?season=none', july)).toBe(null);
    expect(seasonNow('?season=bogus', july)).toBe('summer');
    expect(seasonNow('', july)).toBe('summer');
  });
});
