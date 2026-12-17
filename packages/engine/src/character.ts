import { z } from 'zod';
import { potionCount } from './combat';
import { ATTRIBUTE_KEYS, AttributeKey, Attributes, Ruleset, Weapon, attributeKeySchema } from './ruleset';

export const characterProfileSchema = z.object({
  concept: z.string().default(''),
  backstory: z.string().default(''),
  appearance: z.string().default(''),
  personality: z.string().default(''),
  fear: z.string().default(''),
  goal: z.string().default(''),
  pronouns: z.enum(['on', 'ona', 'ono']).default('on'),
});
export type CharacterProfile = z.infer<typeof characterProfileSchema>;

/** What the character creator (LLM conversation) decides. Numbers are never chosen by the model. */
export const characterChoiceSchema = z.object({
  name: z.string().trim().min(1).max(60),
  archetype: z.string(),
  ancestry: z.string(),
  strength: attributeKeySchema,
  /** Used only by ancestries with `anyAttribute` (humans). Defaults to `strength`'s neighbour when missing. */
  anyAttribute: attributeKeySchema.optional(),
  extraSkills: z.array(z.string()).default([]),
  profile: characterProfileSchema,
});
export type CharacterChoice = z.infer<typeof characterChoiceSchema>;

export interface CharacterSheet {
  name: string;
  archetype: string;
  ancestry: string;
  level: number;
  xp: number;
  attributes: Attributes;
  trained: string[];
  hpMax: number;
  hp: number;
  defense: number;
  echoMax: number;
  echoStrain: number;
  weapons: Weapon[];
  armor: 'none' | 'light' | 'medium' | 'heavy';
  shield: boolean;
  equipment: string[];
  /** What became of a thing in the pack, by its name in equipment: "otwarta, pusta", "w środku: jednostka priorytetowa" (16.12.2026: the crate opened again and again, and a chip hidden in a bottle was forgotten). */
  states?: Record<string, string>;
  abilities: { id: string; name: string; text: string }[];
  schools: string[];
  /** Side schools: tricks and spells up to level 10 only. Missing on older heroes: read from the archetype. */
  minorSchools?: string[];
  profile: CharacterProfile;
  /** Healing potions carried. Missing on heroes created before potions were counted: read from equipment then. */
  potions?: number;
  /** Silver crowns in the purse. Missing on heroes made before money: the archetype's starting purse. */
  coins?: number;
  /** Spells of the Art of Echo the hero knows (ids from the ruleset's spell book). */
  spells?: string[];
  /** Elixirs carried, by id, other than healing potions (those are `potions`). */
  elixirs?: Record<string, number>;
  /** Points from levels not yet spent on attributes or skills. */
  points?: number;
  /** Trained skills raised once more (the trained bonus counts twice). */
  mastered?: string[];
  /** Uses of daily abilities spent since the last rest, by ability id. */
  spent?: Record<string, number>;
  /** The hero's name declined (Gwidona, Gwidonowi, Gwidonie...), worked out once, so the GM does not invent forms like "Gwidonemu". */
  nameForms?: NameForms;
}

/** A name in the Polish cases other than the nominative. */
export interface NameForms {
  gen: string;
  dat: string;
  acc: string;
  ins: string;
  loc: string;
  voc: string;
}

/** An entry of the pack with how many of it: "Bukłak z wodą ×3" is three waterskins, a plain name is one. */
export function itemStack(entry: string): { name: string; count: number } {
  const m = /^(.*?)\s*×\s*(\d+)$/u.exec(entry.trim());
  return m ? { name: m[1]!, count: Number(m[2]) } : { name: entry.trim(), count: 1 };
}

/** The pack entry for so many of one thing: the name alone for one, "Bukłak z wodą ×3" for more. */
export function itemEntry(name: string, count: number): string {
  return count > 1 ? `${name} ×${count}` : name;
}

export class CharacterBuildError extends Error {}

function emptyAttributes(): Attributes {
  return Object.fromEntries(ATTRIBUTE_KEYS.map((k) => [k, 0])) as Attributes;
}

function addBonus(target: Attributes, bonus: Partial<Record<AttributeKey, number>>): void {
  for (const [k, v] of Object.entries(bonus)) target[k as AttributeKey] += v ?? 0;
}

/**
 * Builds a level-1 character sheet from creator choices according to the ruleset: archetype (+2/+1), ancestry (+1), strength (+1), capped at `maxStartingAttribute`. A capped bonus is moved to the highest-priority attribute below the cap so no point is lost.
 */
export function buildCharacter(ruleset: Ruleset, rawChoice: CharacterChoice): CharacterSheet {
  const choice = characterChoiceSchema.parse(rawChoice);
  const archetype = ruleset.archetypes.find((a) => a.id === choice.archetype);
  if (!archetype) throw new CharacterBuildError(`Nieznany archetyp: ${choice.archetype}`);
  const ancestry = ruleset.ancestries.find((a) => a.id === choice.ancestry);
  if (!ancestry) throw new CharacterBuildError(`Nieznany lud: ${choice.ancestry}`);

  const attributes = emptyAttributes();
  addBonus(attributes, archetype.attributes);
  addBonus(attributes, ancestry.attributes);
  if (ancestry.anyAttribute > 0) {
    const key = choice.anyAttribute ?? choice.strength;
    attributes[key] += ancestry.anyAttribute;
  }
  attributes[choice.strength] += 1;

  const cap = ruleset.maxStartingAttribute;
  let overflow = 0;
  for (const k of ATTRIBUTE_KEYS) {
    if (attributes[k] > cap) {
      overflow += attributes[k] - cap;
      attributes[k] = cap;
    }
  }
  // Spread lost points onto attributes the archetype cares about first, then the rest.
  const priority: AttributeKey[] = [
    ...(Object.keys(archetype.attributes) as AttributeKey[]),
    ...ATTRIBUTE_KEYS.filter((k) => !(k in archetype.attributes)),
  ];
  for (const k of priority) {
    while (overflow > 0 && attributes[k] < cap) {
      attributes[k] += 1;
      overflow -= 1;
    }
  }

  const skillKeys = new Set(ruleset.skills.map((s) => s.key));
  const trained = [...archetype.trained];
  const extras = choice.extraSkills.filter((s) => skillKeys.has(s) && !trained.includes(s));
  if (ancestry.extraTrained > 0) {
    const fallback = ruleset.skills.map((s) => s.key).filter((s) => !trained.includes(s) && !extras.includes(s));
    const picked = [...extras, ...fallback].slice(0, ancestry.extraTrained);
    trained.push(...picked);
  }

  const hpMax = ruleset.baseHp + ruleset.hpPerEndurance * attributes.end + archetype.hpBonus + ancestry.hpBonus;
  const armorBonus = ruleset.armor[archetype.armor];
  const agiPart = archetype.armor === 'heavy' ? 0 : archetype.armor === 'medium' ? Math.min(attributes.agi, ruleset.armor.mediumAgiCap) : attributes.agi;
  const defense = 10 + agiPart + armorBonus + (archetype.shield ? ruleset.armor.shield : 0);

  return {
    name: choice.name,
    archetype: archetype.id,
    ancestry: ancestry.id,
    level: 1,
    xp: 0,
    attributes,
    trained,
    hpMax: Math.max(1, hpMax),
    hp: Math.max(1, hpMax),
    defense,
    echoMax: ruleset.baseEcho + attributes.wit,
    echoStrain: 0,
    weapons: archetype.weapons,
    armor: archetype.armor,
    shield: archetype.shield,
    equipment: archetype.equipment,
    abilities: [...archetype.abilities, ...ancestry.traits],
    schools: archetype.schools,
    minorSchools: archetype.minorSchools,
    coins: archetype.coins,
    spells: archetype.spells,
    elixirs: {},
    profile: choice.profile,
    potions: archetype.potions ?? potionCount({ equipment: archetype.equipment }),
    spent: {},
  };
}

/** Bonus added to a k20 test: attribute + trained bonus (twice for a mastered skill). Unknown skills give 0. */
export function skillBonus(ruleset: Ruleset, sheet: Pick<CharacterSheet, 'attributes' | 'trained' | 'mastered'>, skill: string): number {
  const def = ruleset.skills.find((s) => s.key === skill);
  if (!def) return 0;
  const ranks = (sheet.trained.includes(skill) ? 1 : 0) + ((sheet.mastered ?? []).includes(skill) ? 1 : 0);
  return sheet.attributes[def.attribute] + ranks * ruleset.trainedBonus;
}

export function skillName(ruleset: Ruleset, skill: string): string {
  return ruleset.skills.find((s) => s.key === skill)?.name ?? skill;
}
