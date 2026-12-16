import type { LoreEntry } from './content';

/** How far the table's name can rise or fall with one faction. */
export const STANDING_MAX = 5;

export type Standing = Record<string, number>;

/** What a faction thinks of the heroes, in a word for the GM and the phone. */
export function standingLabel(value: number): string {
  if (value <= -4) return 'wrogowie';
  if (value <= -2) return 'nieufni';
  if (value >= 4) return 'sprzymierzeńcy';
  if (value >= 2) return 'życzliwi';
  return value < 0 ? 'chłodni' : value > 0 ? 'przychylni' : 'obojętni';
}

export interface StandingChange {
  faction: string;
  delta: number;
  /** direct: the heroes did it; foe: a foe of the faction they helped took offence; ally: a friend of the faction they helped took note. */
  cause: 'direct' | 'foe' | 'ally';
  value: number;
}

/**
 * The table's standing after what the heroes did: each change applied, then the ripples. A small help (one) stays between the heroes and that faction; a great service (two at once) sours each of its foes by one and warms each ally by one, because word of it gets around. A ripple never ripples further, and no faction moves more than once from ripples in one exchange.
 */
export function applyStanding(standing: Standing, factions: Pick<LoreEntry, 'id' | 'allies' | 'foes'>[], changes: { faction: string; delta: number }[]): { standing: Standing; changes: StandingChange[] } {
  const next: Standing = { ...standing };
  const out: StandingChange[] = [];
  const clamp = (v: number) => Math.max(-STANDING_MAX, Math.min(STANDING_MAX, v));
  const move = (faction: string, delta: number, cause: StandingChange['cause']) => {
    const before = next[faction] ?? 0;
    const value = clamp(before + delta);
    if (value === before) return;
    next[faction] = value;
    out.push({ faction, delta: value - before, cause, value });
  };
  const byId = new Map(factions.map((f) => [f.id, f]));
  const direct = changes.filter((c) => byId.has(c.faction) && c.delta);
  for (const c of direct) move(c.faction, Math.max(-2, Math.min(2, Math.trunc(c.delta))), 'direct');
  const touched = new Set(direct.map((c) => c.faction));
  // A guard let the heroes in for a joke: the guild across the street never hears of it.
  for (const c of direct) {
    if (c.delta < 2) continue;
    const f = byId.get(c.faction)!;
    for (const foe of f.foes) if (!touched.has(foe)) { touched.add(foe); move(foe, -1, 'foe'); }
    for (const ally of f.allies) if (!touched.has(ally)) { touched.add(ally); move(ally, 1, 'ally'); }
  }
  for (const k of Object.keys(next)) if (!next[k]) delete next[k];
  return { standing: next, changes: out };
}
