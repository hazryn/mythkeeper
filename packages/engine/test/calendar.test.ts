import { describe, expect, it } from 'vitest';
import { calendarSchema, dayOf, gameDate, nextOccurrence, storyDay } from '../src/calendar';

const cal = calendarSchema.parse({
  year: 1013,
  era: 'r. po P.',
  monthDays: 30,
  months: [{ name: 'Zimnik', season: 'zima' }, { name: 'Lato', season: 'lato' }],
  between: { name: 'Dni Pomiędzy', days: [{ name: 'Dzień Pierwszy', note: 'Myje się lampy.' }, { name: 'Dzień Drugi', note: 'Liczy się ziarno.' }] },
  feasts: [{ name: 'Noc Kukieł', month: 'Zimnik', day: 15, note: 'Topi się kukłę.' }, { name: 'Ostatni Snop', month: 'Lato', day: 0, note: 'Pije się do rana.' }],
});

describe('calendar', () => {
  it('names a day, its season and the year it falls in', () => {
    expect(gameDate(cal, 0)).toMatchObject({ year: 1013, label: '1 Zimnik', full: '1 Zimnik 1013 r. po P.', season: 'zima', feast: null });
    expect(gameDate(cal, dayOf(cal, 'Lato', 3))).toMatchObject({ label: '3 Lato', season: 'lato' });
    expect(gameDate(cal, 60)).toMatchObject({ label: 'Dzień Pierwszy (Dni Pomiędzy)', feast: { name: 'Dzień Pierwszy', note: 'Myje się lampy.' } });
    expect(gameDate(cal, 62)).toMatchObject({ year: 1014, label: '1 Zimnik' });
  });

  it('waits for a story\'s season: the next time its start date comes round', () => {
    expect(nextOccurrence(cal, 10, { month: 'Zimnik', day: 20 })).toBe(19);
    expect(nextOccurrence(cal, 19, { month: 'Zimnik', day: 20 })).toBe(19);
    expect(nextOccurrence(cal, 40, { month: 'Zimnik', day: 20 })).toBe(62 + 19);
    expect(storyDay(cal, null, { month: 'Lato', day: 2 })).toBe(31);
    expect(storyDay(cal, 7, { month: 'Lato', day: 2 })).toBe(7);
  });

  it('knows today\'s feast and the next one within a week, across the turn of the year', () => {
    expect(gameDate(cal, dayOf(cal, 'Zimnik', 15)).feast?.name).toBe('Noc Kukieł');
    expect(gameDate(cal, dayOf(cal, 'Zimnik', 12)).coming).toEqual({ name: 'Noc Kukieł', note: 'Topi się kukłę.', inDays: 3 });
    expect(dayOf(cal, 'Lato', 0)).toBe(59);
    expect(gameDate(cal, 59).feast?.name).toBe('Ostatni Snop');
    expect(gameDate(cal, 61).coming).toBeNull();
    expect(gameDate(cal, dayOf(cal, 'Zimnik', 1)).coming).toBeNull();
    expect(gameDate(cal, dayOf(cal, 'Lato', 25)).coming).toMatchObject({ name: 'Ostatni Snop', inDays: 5 });
  });
});
