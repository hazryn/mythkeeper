/**
 * The story's clock: minutes since midnight of the current game day. The five times of day the table knows ("rano", "południe", "popołudnie", "wieczór", "noc") follow from it, and a time of day the story names sets the clock to its usual hour.
 */

export const MINUTES_A_DAY = 24 * 60;

/** The usual hour of each time of day, for a clock that starts from one: "rano" is seven in the morning. */
export const HOUR_OF: Record<string, number> = { rano: 7 * 60, południe: 12 * 60, popołudnie: 15 * 60, wieczór: 19 * 60, noc: 23 * 60 };

/** The times of day in the order they come. */
const PERIODS = ['rano', 'południe', 'popołudnie', 'wieczór', 'noc'];

/** The time of day a clock reading falls in. */
export function periodOf(clock: number): string {
  const h = Math.floor((((clock % MINUTES_A_DAY) + MINUTES_A_DAY) % MINUTES_A_DAY) / 60);
  if (h >= 5 && h < 10) return 'rano';
  if (h >= 10 && h < 13) return 'południe';
  if (h >= 13 && h < 18) return 'popołudnie';
  if (h >= 18 && h < 22) return 'wieczór';
  return 'noc';
}

/** "7:05", "23:40". */
export function clockLabel(clock: number): string {
  const m = ((Math.round(clock) % MINUTES_A_DAY) + MINUTES_A_DAY) % MINUTES_A_DAY;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

/** "23:05" in a campaign pack as minutes since midnight, or null. */
export function parseClock(text: string | null | undefined): number | null {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(text ?? '');
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

/** Where the clock stands now: its own reading, or the usual hour of the time of day the place shows. */
export function clockNow(clock: number | null | undefined, timeOfDay: string | null | undefined): number {
  return clock ?? HOUR_OF[timeOfDay ?? ''] ?? HOUR_OF['wieczór']!;
}

/**
 * Moves the clock after an exchange. Days slept or travelled start a new morning (or the time of day the story names); a time of day the story names that is not the current one (nor the one just gone) sets its usual hour, the next one to come; otherwise the minutes the exchange took. Returns the new reading and the days it rolled over midnight.
 */
export function advanceClock(clock: number, change: { days?: number; timeOfDay?: string | null; minutes?: number | null }): { clock: number; days: number } {
  const days = Math.max(0, change.days ?? 0);
  const target = change.timeOfDay ? HOUR_OF[change.timeOfDay] : undefined;
  if (days > 0) return { clock: target ?? HOUR_OF['rano']!, days };
  // The time of day just before the current one ("wieczór" at 23:05, already night) is the story's loose word for this same evening, not a jump to the next one, a day later: the clock goes on by the minutes.
  const before = PERIODS[(PERIODS.indexOf(periodOf(clock)) + PERIODS.length - 1) % PERIODS.length];
  if (target !== undefined && change.timeOfDay !== periodOf(clock) && change.timeOfDay !== before) return target > clock ? { clock: target, days: 0 } : { clock: target, days: 1 };
  const next = clock + Math.max(0, Math.round(change.minutes ?? 0));
  return { clock: next % MINUTES_A_DAY, days: Math.floor(next / MINUTES_A_DAY) };
}
