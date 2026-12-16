import { describe, expect, it } from 'vitest';
import { advanceClock, clockLabel, clockNow, parseClock, periodOf } from '../src/clock';

describe('the story clock', () => {
  it('reads the time of day from the clock', () => {
    expect(periodOf(7 * 60)).toBe('rano');
    expect(periodOf(12 * 60 + 30)).toBe('południe');
    expect(periodOf(16 * 60)).toBe('popołudnie');
    expect(periodOf(20 * 60)).toBe('wieczór');
    expect(periodOf(23 * 60 + 5)).toBe('noc');
    expect(periodOf(3 * 60 + 17)).toBe('noc');
  });
  it('writes and reads hours', () => {
    expect(clockLabel(7 * 60 + 5)).toBe('7:05');
    expect(clockLabel(23 * 60 + 40)).toBe('23:40');
    expect(parseClock('23:05')).toBe(23 * 60 + 5);
    expect(parseClock('25:00')).toBeNull();
    expect(clockNow(null, 'rano')).toBe(7 * 60);
    expect(clockNow(125, 'rano')).toBe(125);
  });
  it('moves by the minutes an exchange took and rolls over midnight', () => {
    expect(advanceClock(23 * 60 + 50, { minutes: 15 })).toEqual({ clock: 5, days: 1 });
    expect(advanceClock(7 * 60, { minutes: 3 })).toEqual({ clock: 7 * 60 + 3, days: 0 });
  });
  it('jumps to the time of day the story names, the next one to come', () => {
    expect(advanceClock(8 * 60, { timeOfDay: 'wieczór' })).toEqual({ clock: 19 * 60, days: 0 });
    expect(advanceClock(23 * 60, { timeOfDay: 'rano' })).toEqual({ clock: 7 * 60, days: 1 });
    // Already that time of day: only the minutes count.
    expect(advanceClock(7 * 60, { timeOfDay: 'rano', minutes: 10 })).toEqual({ clock: 7 * 60 + 10, days: 0 });
    // The time of day just gone ("wieczór" at 23:05) is a loose word for this evening, not the next one a day later.
    expect(advanceClock(23 * 60 + 5, { timeOfDay: 'wieczór', minutes: 10 })).toEqual({ clock: 23 * 60 + 15, days: 0 });
    expect(advanceClock(10 * 60 + 30, { timeOfDay: 'rano' })).toEqual({ clock: 10 * 60 + 30, days: 0 });
    // A night slept starts a new morning.
    expect(advanceClock(22 * 60, { days: 1 })).toEqual({ clock: 7 * 60, days: 1 });
  });
});
