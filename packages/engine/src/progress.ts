import type { CharacterSheet } from './character';
import { ATTRIBUTE_KEYS, type AttributeKey, type Ruleset } from './ruleset';
import { SPELL_COST, spellOutOfReach } from './magic';

/**
 * Character growth following "Zasady gry: d20 Mythkeeper": experience comes from story milestones (a discovery, a resolved conflict, an important decision), not from killing. Twenty levels across the whole saga, slow on purpose: a level takes an evening or two at first and several evenings near the top. Each level adds 4 + Endurance health on its own and gives points the player spends on the phone: attributes and skills, so a level is a choice, not a number.
 */

/** Experience a level costs over the previous one: 6 for level 2, then two more for each level after. */
const STEP = (level: number) => 6 + 2 * (level - 2);
/** Total experience needed for each level: index 0 is level 1. */
export const LEVEL_XP: readonly number[] = Array.from({ length: 20 }, (_, i) => Array.from({ length: i }, (_, j) => STEP(j + 2)).reduce((a, b) => a + b, 0));
export const MAX_LEVEL = LEVEL_XP.length;
/** The highest an attribute can be raised with points; heroes start at most at the ruleset's starting cap. */
export const MAX_ATTRIBUTE = 5;
/** Points to spend for every level gained. */
export const POINTS_PER_LEVEL = 2;
/** Skill mastery adds the trained bonus once more, from this level on. */
export const MASTERY_LEVEL = 5;
/** A finished chapter is worth more than a single milestone. */
export const CHAPTER_XP = 2;

export function levelFor(xp: number): number {
  let level = 1;
  for (let i = 0; i < LEVEL_XP.length; i++) if (xp >= LEVEL_XP[i]) level = i + 1;
  return level;
}

/** Experience still missing for the next level, or null at the top. */
export function xpToNext(sheet: Pick<CharacterSheet, 'xp' | 'level'>): number | null {
  if (sheet.level >= MAX_LEVEL) return null;
  return LEVEL_XP[sheet.level] - sheet.xp;
}

/** How far the hero is through the current level, 0 to 1; 1 at the top. */
export function levelProgress(sheet: Pick<CharacterSheet, 'xp' | 'level'>): number {
  if (sheet.level >= MAX_LEVEL) return 1;
  const from = LEVEL_XP[sheet.level - 1];
  const to = LEVEL_XP[sheet.level];
  return Math.min(1, Math.max(0, (sheet.xp - from) / (to - from)));
}

export interface LevelUp {
  level: number;
  hpGain: number;
  points: number;
}

/** Adds experience and applies every level gained on the way: health at once, points to spend later. Mutates the sheet and returns the levels gained, in order. */
export function gainXp(_ruleset: Ruleset, sheet: CharacterSheet, amount: number): LevelUp[] {
  sheet.xp += Math.max(0, amount);
  const ups: LevelUp[] = [];
  while (sheet.level < MAX_LEVEL && sheet.xp >= LEVEL_XP[sheet.level]) {
    sheet.level += 1;
    const hpGain = 4 + Math.max(0, sheet.attributes.end);
    sheet.hpMax += hpGain;
    // A hero on the edge stays there: growing stronger does not replace a potion or a friend's hand.
    if (sheet.hp > 0) sheet.hp += hpGain;
    sheet.points = (sheet.points ?? 0) + POINTS_PER_LEVEL;
    ups.push({ level: sheet.level, hpGain, points: POINTS_PER_LEVEL });
  }
  return ups;
}

export type Purchase = { kind: 'attribute'; key: AttributeKey } | { kind: 'train'; key: string } | { kind: 'master'; key: string } | { kind: 'spell'; key: string };

/** Points a raise costs: at least 2 for an attribute, and the new value once it gets high; a skill costs 1 to train and 2 to master; a spell by its tier (1 a trick, 2 a spell, 3 a ritual). */
export function purchaseCost(ruleset: Ruleset, sheet: CharacterSheet, p: Purchase): number {
  if (p.kind === 'attribute') return Math.max(2, sheet.attributes[p.key] + 1);
  if (p.kind === 'spell') {
    const spell = ruleset.spells.find((s) => s.id === p.key);
    return spell ? SPELL_COST[spell.tier] : 1;
  }
  return p.kind === 'train' ? 1 : 2;
}

/** Why the purchase cannot be made now, or null when it can. */
export function purchaseBlocked(ruleset: Ruleset, sheet: CharacterSheet, p: Purchase): string | null {
  if (p.kind === 'attribute') {
    if (!ATTRIBUTE_KEYS.includes(p.key)) return 'Nie ma takiej cechy.';
    if (sheet.attributes[p.key] >= MAX_ATTRIBUTE) return `Wyżej niż +${MAX_ATTRIBUTE} się nie da.`;
  } else if (p.kind === 'spell') {
    const spell = ruleset.spells.find((s) => s.id === p.key);
    if (!spell) return 'Nie ma takiego czaru.';
    if ((sheet.spells ?? []).includes(spell.id)) return 'Ten czar już znasz.';
    const reach = spellOutOfReach(ruleset, sheet, spell);
    if (reach) return reach;
    if (sheet.level < spell.level) return `Ten czar od poziomu ${spell.level}.`;
  } else {
    if (!ruleset.skills.some((s) => s.key === p.key)) return 'Nie ma takiej umiejętności.';
    const trained = sheet.trained.includes(p.key);
    if (p.kind === 'train' && trained) return 'Ta umiejętność jest już wyszkolona.';
    if (p.kind === 'master') {
      if (!trained) return 'Najpierw trzeba ją wyszkolić.';
      if ((sheet.mastered ?? []).includes(p.key)) return 'Już opanowana do mistrzostwa.';
      if (sheet.level < MASTERY_LEVEL) return `Mistrzostwo od poziomu ${MASTERY_LEVEL}.`;
    }
  }
  if (purchaseCost(ruleset, sheet, p) > (sheet.points ?? 0)) return 'Za mało punktów.';
  return null;
}

/** Spends points on the purchase and keeps derived values in step (health, Echo, defense). Throws when it is blocked. */
export function spendPoints(ruleset: Ruleset, sheet: CharacterSheet, p: Purchase): void {
  const blocked = purchaseBlocked(ruleset, sheet, p);
  if (blocked) throw new Error(blocked);
  sheet.points = (sheet.points ?? 0) - purchaseCost(ruleset, sheet, p);
  if (p.kind === 'spell') {
    sheet.spells = [...(sheet.spells ?? []), p.key];
    return;
  }
  if (p.kind === 'train') {
    sheet.trained = [...sheet.trained, p.key];
    return;
  }
  if (p.kind === 'master') {
    sheet.mastered = [...(sheet.mastered ?? []), p.key];
    return;
  }
  sheet.attributes[p.key] += 1;
  // Endurance raises health as if the hero had always had it: the base part and one point for every level above the first.
  if (p.key === 'end') {
    const gain = ruleset.hpPerEndurance + (sheet.level - 1);
    sheet.hpMax += gain;
    if (sheet.hp > 0) sheet.hp += gain;
  }
  if (p.key === 'wit') sheet.echoMax += 1;
  if (p.key === 'agi' && sheet.armor !== 'heavy' && !(sheet.armor === 'medium' && sheet.attributes.agi > ruleset.armor.mediumAgiCap)) sheet.defense += 1;
}
