import { z } from 'zod';

/** A world's reckoning of days: months of equal length, then the days between years, and the feasts that fall on them. */
export const calendarSchema = z.object({
  /** The year the stories start in, and how the world writes it ("r. po P."). */
  year: z.number().int(),
  era: z.string(),
  monthDays: z.number().int().min(1).default(30),
  months: z.array(z.object({ name: z.string(), season: z.string() })).min(1),
  /** Days after the last month and before the first, outside any month ("Dni Pomiędzy"); their night before is the year's longest. */
  between: z.object({ name: z.string(), days: z.array(z.object({ name: z.string(), note: z.string() })) }).optional(),
  /** Feasts: month by name and the day in it (0 = the last day). */
  feasts: z.array(z.object({ name: z.string(), month: z.string(), day: z.number().int().min(0), note: z.string() })).default([]),
});
export type Calendar = z.infer<typeof calendarSchema>;

/** Where in the year a story starts: a month by name and a day of it. */
export const startDateSchema = z.object({ month: z.string(), day: z.number().int().min(1) });

export interface GameDate {
  year: number;
  /** "14 Orrin" or "Dzień Neris (Dni Pomiędzy)". */
  label: string;
  /** "14 Orrin 1013 r. po P.". */
  full: string;
  season: string;
  /** The feast today, if any. */
  feast: { name: string; note: string } | null;
  /** The next feast within a week, and in how many days. */
  coming: { name: string; note: string; inDays: number } | null;
}

const yearDays = (c: Calendar) => c.months.length * c.monthDays + (c.between?.days.length ?? 0);

/** The day number (from the first day of the calendar's year, 0-based) of a month's day. */
export function dayOf(c: Calendar, month: string, day: number): number {
  const m = c.months.findIndex((x) => x.name === month);
  if (m < 0) throw new Error(`unknown month ${month}`);
  return m * c.monthDays + (day === 0 ? c.monthDays : Math.min(day, c.monthDays)) - 1;
}

/** The feasts by day of the year, then a lookup ahead from a day. */
function feastDays(c: Calendar): { at: number; name: string; note: string }[] {
  const days = c.feasts.map((f) => ({ at: dayOf(c, f.month, f.day), name: f.name, note: f.note }));
  const between = c.between?.days ?? [];
  between.forEach((d, i) => days.push({ at: c.months.length * c.monthDays + i, name: d.name, note: d.note }));
  return days.sort((a, b) => a.at - b.at);
}

/** What a day number (counted from the first day of the start year) is in the world's reckoning. */
export function gameDate(c: Calendar, n: number): GameDate {
  const len = yearDays(c);
  const year = c.year + Math.floor(n / len);
  const d = ((n % len) + len) % len;
  const monthDays = c.months.length * c.monthDays;
  let label: string;
  let season: string;
  if (d < monthDays) {
    const m = c.months[Math.floor(d / c.monthDays)]!;
    label = `${(d % c.monthDays) + 1} ${m.name}`;
    season = m.season;
  } else {
    label = `${c.between!.days[d - monthDays]!.name} (${c.between!.name})`;
    season = c.months.at(-1)!.season;
  }
  const feasts = feastDays(c);
  const today = feasts.find((f) => f.at === d) ?? null;
  let coming: GameDate['coming'] = null;
  for (let ahead = 1; ahead <= 7 && !coming; ahead++) {
    const f = feasts.find((x) => x.at === (d + ahead) % len);
    if (f) coming = { name: f.name, note: f.note, inDays: ahead };
  }
  return { year, label, full: `${label} ${year} ${c.era}`, season, feast: today && { name: today.name, note: today.note }, coming };
}

/** The day a story stands on: the saved day once it has moved, else the pack's start date, else the first day of the year. */
export function storyDay(c: Calendar, saved: number | null | undefined, start?: { month: string; day: number }): number {
  return saved ?? (start ? dayOf(c, start.month, start.day) : 0);
}

/** The first day on or after `from` that falls on this month's day: a story bound to its season waits for it. */
export function nextOccurrence(c: Calendar, from: number, start: { month: string; day: number }): number {
  const len = c.months.length * c.monthDays + (c.between?.days.length ?? 0);
  const at = dayOf(c, start.month, start.day);
  const yearStart = Math.floor(from / len) * len;
  return yearStart + at >= from ? yearStart + at : yearStart + len + at;
}
