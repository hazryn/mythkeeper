import { z } from 'zod';
import type { Enemy } from './combat';

/**
 * What a person does when a hero keeps provoking them. The story model only threatens: a barman raised his hammer turn after turn and never struck, and his glasses went one by one (16-19.12.2026). So the code counts the provocations, and when patience runs out the person acts; the model picks which way fits them, the dice say how it ends.
 */
export const REACTIONS = ['push', 'throw_out', 'fight', 'leave'] as const;
export type Reaction = (typeof REACTIONS)[number];

export const MIGHTS = ['weak', 'ordinary', 'strong'] as const;
export type Might = (typeof MIGHTS)[number];

/** How hard it is to keep one's feet or one's place against them: hard (15) against anyone ordinary. */
export const HOLD_DC: Record<Might, number> = { weak: 10, ordinary: 15, strong: 18 };

/** One provocation is answered with a warning, the second with a deed. */
export const PATIENCE = 2;

/** One entry of the quarrel between a person and a hero, oldest first: what the hero did (its weight) or what the person did about it. */
export type QuarrelEntry = { weight: number } | { act: Reaction; held: boolean };

/** What the person may do now, this turn's provocation (its weight) included; empty while they only warn. Someone who has acted once has no patience left, and never goes back to a milder deed. Words and a stolen glass earn a shove or the door first; fists come first only for a hero who struck first. */
export function reactionsDue(quarrel: readonly QuarrelEntry[], weight: number, struck = false): Reaction[] {
  if (weight <= 0) return [];
  const last = [...quarrel].reverse().find((q): q is { act: Reaction; held: boolean } => 'act' in q);
  if (!last) return quarrel.reduce((sum, q) => sum + ('weight' in q ? q.weight : 0), weight) >= PATIENCE ? REACTIONS.filter((r) => struck || r !== 'fight') : [];
  if (last.act === 'push') return ['throw_out', 'fight', 'leave'];
  // A hero who would not be thrown out gets a fight; one who was and came back for more is thrown out again or fought.
  if (last.act === 'throw_out') return last.held ? ['fight', 'leave'] : ['throw_out', 'fight'];
  return ['fight', 'leave'];
}

export function reactionSchema(acts: readonly Reaction[]) {
  return z.object({ why: z.string().max(200), might: z.enum(MIGHTS), act: z.enum(acts as [Reaction, ...Reaction[]]) });
}

const FIGHTER: Record<Might, Pick<Enemy, 'threat' | 'hp' | 'defense' | 'attack' | 'damage'>> = {
  weak: { threat: 1, hp: 6, defense: 10, attack: 2, damage: 'k4' },
  ordinary: { threat: 1, hp: 9, defense: 11, attack: 3, damage: 'k4' },
  strong: { threat: 2, hp: 13, defense: 12, attack: 4, damage: 'k6' },
};

const PERSON_FOE = 'person-';

/** A foe sheet for a person from the cast, who has none: they fight with their fists and what is at hand. */
export function personFoe(npc: { id: string; description: string }, name: string, might: Might): Enemy {
  return { id: `${PERSON_FOE}${npc.id}`, name, description: npc.description, tactics: 'To człowiek, nie potwór: bije się tym, co ma pod ręką, a pokonany leży ogłuszony, nie martwy.', attackName: 'pięści', ...FIGHTER[might] };
}

/** The cast id behind a foe made of a person, or null for a creature. */
export function personOfFoe(enemyId: string): string | null {
  return enemyId.startsWith(PERSON_FOE) ? enemyId.slice(PERSON_FOE.length) : null;
}
