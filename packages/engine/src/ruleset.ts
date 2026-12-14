import { z } from 'zod';

/** Attribute keys are fixed by the engine; their names and descriptions come from the ruleset pack. */
export const ATTRIBUTE_KEYS = ['str', 'agi', 'end', 'wit', 'per', 'cha'] as const;
export type AttributeKey = (typeof ATTRIBUTE_KEYS)[number];
export const attributeKeySchema = z.enum(ATTRIBUTE_KEYS);

export type Attributes = Record<AttributeKey, number>;

const attributeBonusSchema = z.partialRecord(attributeKeySchema, z.number().int());

export const weaponSchema = z.object({
  id: z.string(),
  name: z.string(),
  damage: z.string().regex(/^k\d+$/, 'damage must look like k6'),
  finesse: z.boolean().default(false),
  ranged: z.boolean().default(false),
});

export const archetypeSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  attributes: attributeBonusSchema,
  trained: z.array(z.string()).min(1),
  hpBonus: z.number().int().default(0),
  weapons: z.array(weaponSchema).default([]),
  armor: z.enum(['none', 'light', 'medium', 'heavy']).default('none'),
  shield: z.boolean().default(false),
  equipment: z.array(z.string()).default([]),
  abilities: z.array(z.object({ id: z.string(), name: z.string(), text: z.string() })).default([]),
  schools: z.array(z.string()).default([]),
  /** Silver crowns in the purse at the start. */
  coins: z.number().int().min(0).default(15),
  /** A side school: its tricks and spells up to MINOR_SCHOOL_MAX_LEVEL, never its rituals. Every path has a little magic. */
  minorSchools: z.array(z.string()).default([]),
  /** Spells the archetype starts with (ids from the ruleset's spell book), all of its own schools. */
  spells: z.array(z.string()).default([]),
  art: z.string().optional(),
  artPrompt: z.string().optional(),
});

export const ancestrySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  /** Fixed attribute bonus; `any: 1` means the player chooses (used by humans). */
  attributes: attributeBonusSchema,
  anyAttribute: z.number().int().default(0),
  extraTrained: z.number().int().default(0),
  hpBonus: z.number().int().default(0),
  traits: z.array(z.object({ id: z.string(), name: z.string(), text: z.string() })).default([]),
  /** How someone of this people looks, in English, put before a portrait prompt (a wolf-folk hero is painted with a wolf's head, not as a man). Left out for humans. */
  look: z.string().optional(),
});

export const SPELL_TIERS = ['sztuczka', 'czar', 'rytual'] as const;
export type SpellTier = (typeof SPELL_TIERS)[number];

/** A spell of the Art of Echo. Tricks cost no Echo strain, spells one or two, rituals more and take time. `damage` makes it an attack in a fight, `heal` restores health; anything else is a fact for the Game Master to narrate (`effect`). */
export const spellSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string(),
  school: z.string(),
  tier: z.enum(SPELL_TIERS),
  /** The lowest hero level that can learn it. */
  level: z.number().int().min(1).max(20).default(1),
  strain: z.number().int().min(0).max(5),
  /** Difficulty of the Arcana check when the outcome is in doubt; 0 means it simply works. */
  dc: z.number().int().min(0).max(30).default(0),
  damage: z.string().optional(),
  heal: z.string().optional(),
  /** What it does, in one or two sentences: the phone shows it and the GM narrates by it. */
  effect: z.string(),
});
export type Spell = z.infer<typeof spellSchema>;

/** An elixir a hero can carry and drink. `heal` restores health; anything else is told to the GM as `effect`. */
export const elixirSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string(),
  effect: z.string(),
  heal: z.string().optional(),
  /** How hard it is to come by: common ones sell in any town, rare ones are found or brewed by masters. */
  rarity: z.enum(['pospolity', 'rzadki', 'legendarny']).default('pospolity'),
  /** Price in silver crowns, for the GM when someone sells it. */
  price: z.number().int().min(0).default(0),
});
export type Elixir = z.infer<typeof elixirSchema>;

/** The elixir every healer's bag and every starting kit counts: the plain healing potion. */
export const HEALING_ELIXIR = 'mikstura-lecznicza';

export const rulesetSchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  attributes: z.array(z.object({ key: attributeKeySchema, name: z.string(), short: z.string(), description: z.string() })).length(6),
  skills: z.array(z.object({ key: z.string(), name: z.string(), attribute: attributeKeySchema, description: z.string() })).min(1),
  difficulties: z.array(z.object({ dc: z.number().int(), name: z.string() })).min(1),
  armor: z.object({ none: z.number().int(), light: z.number().int(), medium: z.number().int(), heavy: z.number().int(), shield: z.number().int(), mediumAgiCap: z.number().int() }),
  baseHp: z.number().int(),
  hpPerEndurance: z.number().int(),
  baseEcho: z.number().int(),
  maxStartingAttribute: z.number().int(),
  trainedBonus: z.number().int(),
  archetypes: z.array(archetypeSchema).min(1),
  ancestries: z.array(ancestrySchema).min(1),
  schools: z.array(z.object({ id: z.string(), name: z.string(), domain: z.string() })).default([]),
  spells: z.array(spellSchema).default([]),
  elixirs: z.array(elixirSchema).default([]),
});

export type Ruleset = z.infer<typeof rulesetSchema>;
export type Archetype = z.infer<typeof archetypeSchema>;
export type Ancestry = z.infer<typeof ancestrySchema>;
export type Weapon = z.infer<typeof weaponSchema>;

/**
 * Cross-checks a parsed ruleset: every skill referenced by archetypes exists, ids are unique. Returns a list of human-readable problems (empty when the ruleset is consistent).
 */
export function validateRuleset(ruleset: Ruleset): string[] {
  const problems: string[] = [];
  const skillKeys = new Set(ruleset.skills.map((s) => s.key));
  const dup = (ids: string[], label: string) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) problems.push(`duplicate ${label} id: ${id}`);
      seen.add(id);
    }
  };
  dup(ruleset.skills.map((s) => s.key), 'skill');
  dup(ruleset.archetypes.map((a) => a.id), 'archetype');
  dup(ruleset.ancestries.map((a) => a.id), 'ancestry');
  const schoolIds = new Set(ruleset.schools.map((s) => s.id));
  for (const a of ruleset.archetypes) {
    for (const s of a.trained) if (!skillKeys.has(s)) problems.push(`archetype ${a.id} trains unknown skill ${s}`);
    for (const s of [...a.schools, ...a.minorSchools]) if (!schoolIds.has(s)) problems.push(`archetype ${a.id} knows unknown school ${s}`);
    for (const id of a.spells) {
      const spell = ruleset.spells.find((x) => x.id === id);
      if (!spell) problems.push(`archetype ${a.id} starts with unknown spell ${id}`);
      else if (!a.schools.includes(spell.school) && !a.minorSchools.includes(spell.school)) problems.push(`archetype ${a.id} starts with spell ${id} of a school it does not know`);
    }
  }
  dup(ruleset.spells.map((s) => s.id), 'spell');
  dup(ruleset.elixirs.map((e) => e.id), 'elixir');
  for (const s of ruleset.spells) if (!schoolIds.has(s.school)) problems.push(`spell ${s.id} of unknown school ${s.school}`);
  const attrKeys = new Set(ruleset.attributes.map((a) => a.key));
  if (attrKeys.size !== 6) problems.push('ruleset must define each of the 6 attributes exactly once');
  return problems;
}
