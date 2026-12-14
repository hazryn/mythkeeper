import { z } from 'zod';
import type { CharacterSheet } from './character';
import { Edge, Rng, defaultRng, parseDice, rollD20, rollDice, rollDie } from './dice';
import type { Outcome } from './check';
import type { Weapon } from './ruleset';
import { fold } from './text';

/**
 * Combat and harm following "Zasady gry: d20 Mythkeeper v0": team initiative (heroes first, then foes), attack = k20 + attribute + 2 against Defense, natural 20 doubles the damage dice, 0 HP means "on the edge" instead of death. Every number is decided here, never by the language model.
 */

export const enemySchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string(),
  description: z.string(),
  /** How the creature fights and when it gives up; read by the Game Master. */
  tactics: z.string().default(''),
  /** 1 = nuisance, 2 = a real fight, 3 = deadly for two level-1 heroes. */
  threat: z.number().int().min(1).max(3).default(1),
  hp: z.number().int().min(1),
  defense: z.number().int().min(1),
  attack: z.number().int(),
  damage: z.string().regex(/^\d*k\d+([+-]\d+)?$/, 'damage must look like k6 or 2k4+1'),
  attackName: z.string().default('atak'),
  portrait: z.string().optional(),
  portraitPrompt: z.string().optional(),
});
export type Enemy = z.infer<typeof enemySchema>;

export interface Foe {
  uid: string;
  enemyId: string;
  name: string;
  hp: number;
  hpMax: number;
  defense: number;
  attack: number;
  damage: string;
  attackName: string;
  /** Ran away, surrendered or was talked down: out of the fight but not defeated. */
  gone: boolean;
}

export interface Encounter {
  round: number;
  foes: Foe[];
  /** Seats that have already acted in this round. */
  acted: number[];
}

/** Builds an encounter; repeated creatures are numbered ("Szeptacz 1", "Szeptacz 2"). Unknown ids are skipped. */
export function startEncounter(bestiary: Enemy[], ids: string[]): Encounter {
  const picked = ids.map((id) => bestiary.find((e) => e.id === id)).filter((e): e is Enemy => !!e);
  const counts = new Map<string, number>();
  for (const e of picked) counts.set(e.id, (counts.get(e.id) ?? 0) + 1);
  const seen = new Map<string, number>();
  const foes = picked.map((e) => {
    const n = (seen.get(e.id) ?? 0) + 1;
    seen.set(e.id, n);
    const numbered = (counts.get(e.id) ?? 0) > 1;
    return {
      uid: numbered ? `${e.id}-${n}` : e.id,
      enemyId: e.id,
      name: numbered ? `${e.name} ${n}` : e.name,
      hp: e.hp,
      hpMax: e.hp,
      defense: e.defense,
      attack: e.attack,
      damage: e.damage,
      attackName: e.attackName,
      gone: false,
    };
  });
  return { round: 1, foes, acted: [] };
}

export function activeFoes(enc: Encounter): Foe[] {
  return enc.foes.filter((f) => f.hp > 0 && !f.gone);
}

export function isEncounterOver(enc: Encounter): boolean {
  return activeFoes(enc).length === 0;
}

/** Finds the foe a player means: exact uid, then name, then the first word of the name, then any foe of that kind. Falls back to the first active foe. */
/**
 * The foe a hero means. The model's target comes first; then the player's own words, where a full numbered name ("Szeptacz 2", sent by the phone) beats the kind alone ("szeptacza"), which picks the first one standing.
 */
export function findFoe(enc: Encounter, target: string | null | undefined, text = ''): Foe | null {
  const live = activeFoes(enc);
  if (!live.length) return null;
  const t = (target ?? '').toLowerCase().trim();
  const said = fold(text);
  const exact = t ? live.find((f) => f.uid === t || f.name.toLowerCase() === t) : undefined;
  if (exact) return exact;
  const named = [...live].sort((a, b) => b.name.length - a.name.length).find((f) => new RegExp(`(^|[^\\p{L}\\d])${escapeRe(fold(f.name))}($|[^\\p{L}\\d])`, 'u').test(said));
  if (named) return named;
  if (t) {
    const kind = live.find((f) => f.enemyId === t || t.includes(f.name.toLowerCase().split(' ')[0]) || f.name.toLowerCase().startsWith(t));
    if (kind) return kind;
  }
  return live.find((f) => mentions(text, f.name)) ?? live[0];
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Descriptive wound level for foes; the table shows this instead of exact numbers. */
export function woundLabel(hp: number, hpMax: number): string {
  if (hp <= 0) return 'pokonany';
  const r = hp / hpMax;
  if (r >= 1) return 'bez szwanku';
  if (r > 0.66) return 'draśnięty';
  if (r > 0.33) return 'ranny';
  return 'ledwo stoi';
}

export function heroCondition(sheet: Pick<CharacterSheet, 'hp' | 'hpMax'>): string {
  if (sheet.hp <= 0) return 'na krawędzi';
  return woundLabel(sheet.hp, sheet.hpMax);
}

/** Attack bonus with a weapon: Strength in melee, Agility at range, the better of the two for finesse weapons; +2 because archetype weapons are trained. */
export function weaponAttack(sheet: Pick<CharacterSheet, 'attributes'>, weapon: Weapon): { attribute: 'str' | 'agi'; bonus: number; damageBonus: number } {
  const { str, agi } = sheet.attributes;
  const attribute = weapon.ranged ? 'agi' : weapon.finesse ? (agi >= str ? 'agi' : 'str') : 'str';
  const value = sheet.attributes[attribute];
  // Damage: weapon die + Strength in melee; finesse blades add the attribute they were swung with; bows and crossbows add nothing.
  const damageBonus = weapon.ranged ? 0 : Math.max(0, value);
  return { attribute, bonus: value + 2, damageBonus };
}


/** Polish inflects names ("wilka", "szeptaczowi"): compare the stem of the name's first word with every word of the text, ignoring diacritics. */
export function mentions(text: string, name: string): boolean {
  const first = fold(name).split(/[^a-z]+/).find(Boolean);
  if (!first) return false;
  const stem = first.slice(0, first.length >= 7 ? 5 : 4);
  return fold(text)
    .split(/[^a-z]+/)
    .some((w) => w.startsWith(stem));
}

/** Picks the weapon a player meant ("strzelam z łuku" picks the bow); defaults to the first one. Unarmed heroes punch for k2. */
export function pickWeapon(sheet: Pick<CharacterSheet, 'weapons'>, hint: string): Weapon {
  const h = fold(hint);
  const words = h.split(/[^a-z]+/).filter(Boolean);
  // Polish inflects weapon names ("nożem", "kuszą"), so compare word stems without diacritics.
  const byName = sheet.weapons.find((w) => {
    const stem = fold(w.name).split(' ')[0].slice(0, 4);
    return words.some((word) => word.startsWith(stem));
  });
  if (byName) return byName;
  if (/strzel|luk|kusz|belt|dystans/.test(h)) {
    const ranged = sheet.weapons.find((w) => w.ranged);
    if (ranged) return ranged;
  }
  return sheet.weapons[0] ?? { id: 'piesci', name: 'Pięści', damage: 'k2', finesse: false, ranged: false };
}

export interface AttackRoll {
  attacker: string;
  target: string;
  targetUid: string;
  weapon: string;
  dice: number[];
  kept: number;
  bonus: number;
  total: number;
  defense: number;
  hit: boolean;
  critical: boolean;
  damageRolls: number[];
  damage: number;
  hpBefore: number;
  hpAfter: number;
  hpMax: number;
}

/** Rolls damage; a critical hit rolls the dice twice as many times. A hit always deals at least 1. */
export function rollDamage(notation: string, bonus: number, critical: boolean, rng: Rng = defaultRng): { rolls: number[]; total: number } {
  const { count, sides, modifier } = parseDice(notation);
  const dice = critical ? count * 2 : count;
  const rolls = Array.from({ length: dice }, () => rollDie(sides, rng));
  return { rolls, total: Math.max(1, rolls.reduce((a, b) => a + b, 0) + modifier + bonus) };
}

function attackCore(input: { attacker: string; target: string; targetUid: string; weapon: string; bonus: number; defense: number; damage: string; damageBonus: number; hp: number; hpMax: number; edge?: Edge }, rng: Rng): AttackRoll {
  const { dice, kept } = rollD20(input.edge ?? 0, rng);
  const total = kept + input.bonus;
  const critical = kept === 20;
  const hit = critical || (kept !== 1 && total >= input.defense);
  const dmg = hit ? rollDamage(input.damage, input.damageBonus, critical, rng) : { rolls: [], total: 0 };
  return {
    attacker: input.attacker,
    target: input.target,
    targetUid: input.targetUid,
    weapon: input.weapon,
    dice,
    kept,
    bonus: input.bonus,
    total,
    defense: input.defense,
    hit,
    critical,
    damageRolls: dmg.rolls,
    damage: dmg.total,
    hpBefore: input.hp,
    hpAfter: Math.max(0, input.hp - dmg.total),
    hpMax: input.hpMax,
  };
}

/** A hero attacks a foe with a weapon. Mutates the foe's HP. */
export function heroAttack(hero: Pick<CharacterSheet, 'name' | 'attributes'>, weapon: Weapon, foe: Foe, edge: Edge = 0, rng: Rng = defaultRng): AttackRoll {
  const a = weaponAttack(hero, weapon);
  const roll = attackCore({ attacker: hero.name, target: foe.name, targetUid: foe.uid, weapon: weapon.name, bonus: a.bonus, defense: foe.defense, damage: weapon.damage, damageBonus: a.damageBonus, hp: foe.hp, hpMax: foe.hpMax, edge }, rng);
  foe.hp = roll.hpAfter;
  return roll;
}

/** Offensive Echo magic: k20 + Reason + 2 against Defense, k8 damage. The caller adds Echo strain. */
export const SPELL_DAMAGE = 'k8';
export function spellAttack(hero: Pick<CharacterSheet, 'name' | 'attributes'>, spellName: string, foe: Foe, edge: Edge = 0, rng: Rng = defaultRng, damage: string = SPELL_DAMAGE): AttackRoll {
  const roll = attackCore({ attacker: hero.name, target: foe.name, targetUid: foe.uid, weapon: spellName, bonus: hero.attributes.wit + 2, defense: foe.defense, damage, damageBonus: 0, hp: foe.hp, hpMax: foe.hpMax, edge }, rng);
  foe.hp = roll.hpAfter;
  return roll;
}

export interface CombatHero {
  seatNo: number;
  name: string;
  defense: number;
  hp: number;
  hpMax: number;
}

/** Marks a seat as having acted. Returns true when every standing hero has acted, i.e. the foes' turn is due. */
export function heroActed(enc: Encounter, seatNo: number, standingSeats: number[]): boolean {
  if (!enc.acted.includes(seatNo)) enc.acted.push(seatNo);
  return standingSeats.length === 0 || standingSeats.every((s) => enc.acted.includes(s));
}

/** Every active foe attacks a standing hero (chosen at random). Mutates hero HP in `heroes`, then starts the next round. */
export function foesTurn(enc: Encounter, heroes: CombatHero[], rng: Rng = defaultRng): AttackRoll[] {
  const out: AttackRoll[] = [];
  for (const foe of activeFoes(enc)) {
    const standing = heroes.filter((h) => h.hp > 0);
    if (!standing.length) break;
    const target = standing[Math.floor(rng() * standing.length)];
    const roll = attackCore({ attacker: foe.name, target: target.name, targetUid: `seat:${target.seatNo}`, weapon: foe.attackName, bonus: foe.attack, defense: target.defense, damage: foe.damage, damageBonus: 0, hp: target.hp, hpMax: target.hpMax }, rng);
    target.hp = roll.hpAfter;
    out.push(roll);
  }
  enc.round += 1;
  enc.acted = [];
  return out;
}

// Harm, healing, magic strain and rest outside the attack roll.

const RISK_DICE = ['', 'k4', 'k6', 'k10'] as const;

/** Damage from a failed risky action (a fall, a trap, a bite in the dark). Risk 0 never hurts; success at a cost hurts only when the risk is serious, and only half. Pass hp to keep a hero standing: below deadly risk a mishap leaves at least 1 hp, so only a fight or a deadly leap puts a hero on the edge. */
export function hazardDamage(risk: number, outcome: Outcome, rng: Rng = defaultRng, hp?: number): number {
  const r = Math.max(0, Math.min(3, Math.round(risk)));
  if (r === 0) return 0;
  const dice = RISK_DICE[r];
  let dmg = 0;
  if (outcome === 'failure') dmg = rollDice(dice, rng).total;
  else if (outcome === 'critical_failure') dmg = rollDamage(dice, 0, true, rng).total;
  else if (outcome === 'success_at_cost' && r >= 2) dmg = Math.ceil(rollDice(dice, rng).total / 2);
  if (hp !== undefined && r < 3) dmg = Math.min(dmg, Math.max(0, hp - 1));
  return dmg;
}

export function applyDamage(sheet: Pick<CharacterSheet, 'hp'>, amount: number): { before: number; after: number } {
  const before = sheet.hp;
  sheet.hp = Math.max(0, sheet.hp - Math.max(0, amount));
  return { before, after: sheet.hp };
}

export function heal(sheet: Pick<CharacterSheet, 'hp' | 'hpMax'>, amount: number): { before: number; after: number } {
  const before = sheet.hp;
  sheet.hp = Math.min(sheet.hpMax, sheet.hp + Math.max(0, amount));
  return { before, after: sheet.hp };
}

/** Schools of Echo that can hurt in a fight, with the name used in narration. */
export const OFFENSIVE_SCHOOLS: Record<string, string> = { zar: 'Żar', popiol: 'Popiół', szept: 'Szept' };

export const POTION_HEAL = '2k4+2';
export const HEALER_ABILITY = 'rece-uzdrowiciela';
export const HEALER_USES_PER_DAY = 3;

/** Healing potions a hero carries: the counter once set, otherwise read from the starting equipment ("2 mikstury lecznicze"). */
export function potionCount(sheet: Pick<CharacterSheet, 'potions' | 'equipment'>): number {
  if (typeof sheet.potions === 'number') return sheet.potions;
  let n = 0;
  for (const e of sheet.equipment) {
    const m = /^(\d+)?\s*mikstur/i.exec(e.trim());
    if (m) n += m[1] ? Number(m[1]) : 1;
  }
  return n;
}

export function healerUsesLeft(sheet: Pick<CharacterSheet, 'abilities' | 'spent'>): number {
  if (!sheet.abilities.some((a) => a.id === HEALER_ABILITY)) return 0;
  return Math.max(0, HEALER_USES_PER_DAY - (sheet.spent?.[HEALER_ABILITY] ?? 0));
}

/** Adds Echo strain. Going over the maximum triggers the price of magic; the pool then stays at the maximum. */
export function addStrain(sheet: Pick<CharacterSheet, 'echoStrain' | 'echoMax'>, amount = 1): { strain: number; price: boolean } {
  const next = sheet.echoStrain + amount;
  const price = next > sheet.echoMax;
  sheet.echoStrain = Math.min(sheet.echoMax, next);
  return { strain: sheet.echoStrain, price };
}

/** Long rest (a night in a safe place): full health, Echo strain cleared, daily abilities back. */
export function rest(sheet: CharacterSheet): void {
  sheet.hp = sheet.hpMax;
  sheet.echoStrain = 0;
  sheet.spent = {};
}

/** Short rest (an hour, or a night somewhere unsafe): heals k6 + Endurance once and takes 1 point of Echo strain off; daily abilities stay spent. */
export function shortRest(sheet: CharacterSheet, rng: Rng = defaultRng): number {
  const { before, after } = heal(sheet, rollDie(6, rng) + Math.max(0, sheet.attributes.end));
  sheet.echoStrain = Math.max(0, sheet.echoStrain - 1);
  return after - before;
}
