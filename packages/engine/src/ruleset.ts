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
  /** The name for a heroine ("Szwaczka" for "Szwacz"), when it differs. */
  nameFem: z.string().optional(),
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
  /** Healing potions in the starting kit; without it they are counted from the equipment ("2 mikstury lecznicze"). */
  potions: z.number().int().min(0).optional(),
  art: z.string().optional(),
  artPrompt: z.string().optional(),
});

export const ancestrySchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The name for a heroine ("Szwaczka" for "Szwacz"), when it differs. */
  nameFem: z.string().optional(),
  description: z.string(),
  /** Fixed attribute bonus; `any: 1` means the player chooses (used by humans). */
  attributes: attributeBonusSchema,
  anyAttribute: z.number().int().default(0),
  extraTrained: z.number().int().default(0),
  hpBonus: z.number().int().default(0),
  traits: z.array(z.object({ id: z.string(), name: z.string(), text: z.string() })).default([]),
  /** How someone of this people looks, in English, put before a portrait prompt (a wolf-folk hero is painted with a wolf's head, not as a man). Left out for humans. */
  look: z.string().optional(),
  /** A picture of someone of this people for the creator's tiles (a path in the ruleset's folder), and the prompt it was painted from. */
  art: z.string().optional(),
  artPrompt: z.string().optional(),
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

/**
 * The words a ruleset's world uses for its money, magic and medicine, in the Polish forms the prompts and screens need. The engine's names stay (spells, schools, Echo strain, elixirs); a world without magic calls them programs, packages and heat. The defaults are plain words; a ruleset pack sets its own.
 */
export const rulesetTermsSchema = z.object({
  /** Money after a number, genitive plural ("15 srebrnych koron"). */
  currency: z.string().default('monet'),
  /** Money after "w", locative plural ("delta w srebrnych koronach"). */
  currencyIn: z.string().default('monetach'),
  currencyShort: z.string().default('mon.'),
  /** Where the money is, capitalised nominative ("Sakiewka"), genitive ("do sakiewki") and locative ("w sakiewce"). */
  purse: z.string().default('Sakiewka'),
  purseGen: z.string().default('sakiewki'),
  purseIn: z.string().default('sakiewce'),
  /** What things cost, for the scribe who books payments. */
  prices: z.string().default('nocleg i posiłek to 1–2 monety, drobna przysługa 1–5, poważna nagroda za zadanie 20–60'),
  /** What casting is in this world, for the interpreter ("magia Echa"), and the heading on the hero sheet. */
  magic: z.string().default('magia'),
  magicTitle: z.string().default('Magia'),
  /** The strain pool: nominative (also the accusative), genitive, short label. */
  strain: z.string().default('Napięcie'),
  strainGen: z.string().default('Napięcia'),
  strainShort: z.string().default('Napięcie'),
  strainShortGen: z.string().default('Napięcia'),
  /** What happens when strain goes over the limit, for the GM to narrate. */
  strainPrice: z.string().default('moc bierze swoją cenę. Opisz ją krótko.'),
  /** A spell: nominative (also the accusative), genitive, plural, genitive plural. */
  spell: z.string().default('czar'),
  spellGen: z.string().default('czaru'),
  spellPlural: z.string().default('czary'),
  spellsGen: z.string().default('czarów'),
  /** Casting, first, second and third person ("Rzucam czar"). */
  cast: z.object({ me: z.string(), you: z.string(), they: z.string() }).default({ me: 'Rzucam', you: 'Rzucasz', they: 'rzuca' }),
  /** A school of spells: nominative and genitive ("szkoła Żar", "czar szkoły Żar"). */
  school: z.string().default('szkoła'),
  schoolGen: z.string().default('szkoły'),
  /** Schools in the genitive plural ("w granicach szkół"). */
  schoolsGen: z.string().default('szkół'),
  /** Names of the spell tiers, singular and as headings. */
  tiers: z.object({ sztuczka: z.string(), czar: z.string(), rytual: z.string() }).default({ sztuczka: 'sztuczka', czar: 'czar', rytual: 'rytuał' }),
  tierPlural: z.object({ sztuczka: z.string(), czar: z.string(), rytual: z.string() }).default({ sztuczka: 'Sztuczki', czar: 'Czary', rytual: 'Rytuały' }),
  /** The check a spell with a difficulty asks for, in the genitive after "test" ("test Wiedzy tajemnej"). */
  spellCheck: z.string().default('test Wiedzy tajemnej'),
  /** Kinds of healing the interpreter should recognise. */
  healing: z.string().default('leki, opatrywanie, magia życia, podnoszenie rannego'),
  /** How the scribe should recognise a cure for wounds among the elixirs. */
  remedy: z.string().default('lek na rany'),
  /** The plain healing potion: its elixir id, names (nominative lower case, title, genitive plural, instrumental) and the word stems that mean it. */
  healingElixir: z.string().default('mikstura-lecznicza'),
  potion: z.string().default('mikstura lecznicza'),
  potionTitle: z.string().default('Mikstura lecznicza'),
  /** The potion in one word, for "test Medycyny albo mikstura". */
  potionShort: z.string().default('mikstura'),
  potionsGen: z.string().default('mikstur'),
  potionInstr: z.string().default('miksturą leczniczą'),
  /** Healing with the healer's daily ability, in the instrumental ("mocą uzdrowiciela"). */
  healerInstr: z.string().default('mocą uzdrowiciela'),
  /** The healer's daily uses on the sheet ("Leczenie dłońmi: 2/3 dziś"). */
  healerLabel: z.string().default('Leczenie dłońmi'),
  /** The line under the hero's spells on the phone: how to cast and where the books are. */
  spellHint: z.string().default('Rzucasz czar, mówiąc, co robisz. Wszystkie czary szkół są w wiki: stuknij szkołę.'),
  potionWords: z.string().default('mikstur|eliksir|napar|wywar'),
  /** An elixir: nominative (also the accusative), genitive, plural, genitive plural, and what one does with it ("wypija", and without an object "pije"). */
  elixir: z.string().default('eliksir'),
  elixirGen: z.string().default('eliksiru'),
  elixirPlural: z.string().default('eliksiry'),
  elixirsGen: z.string().default('eliksirów'),
  drinks: z.string().default('wypija'),
  drink: z.string().default('pije'),
  /** An elixir already used, capitalised ("Wypity eliksir"). */
  used: z.string().default('Wypity'),
  /** The wiki page made for each school; {name}, {domain} and the tier costs {sztuczka}, {czar}, {rytual} are filled in. */
  book: z
    .object({ title: z.string(), summary: z.string(), intro: z.string() })
    .default({ title: 'Księga szkoły {name}', summary: 'Czary szkoły {name}: {domain}', intro: 'Sztuczki nie kosztują Napięcia, czary kosztują trochę, rytuały dużo i trwają. Nowych czarów bohater uczy się za punkty z poziomów: sztuczka kosztuje {sztuczka}, czar {czar}, rytuał {rytual}.' }),
  /** The wiki page made from the elixir list. */
  elixirPage: z
    .object({ id: z.string().regex(/^[a-z0-9-]+$/), title: z.string(), summary: z.string(), aliases: z.array(z.string()).default([]), intro: z.string() })
    .default({ id: 'eliksiry', title: 'Eliksiry', summary: 'Mikstury i eliksiry, które można kupić, znaleźć albo uwarzyć, i co robią.', aliases: ['mikstury', 'eliksir', 'mikstura'], intro: 'Pospolite eliksiry można kupić w każdym większym miasteczku, rzadkie trzeba znaleźć albo zamówić, legendarnych nie da się kupić.' }),
});
export type RulesetTerms = z.infer<typeof rulesetTermsSchema>;

/** A template with {name} slots filled from the values. */
export function fillTerm(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all));
}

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
  /** Schools of spells; an offensive one can hurt in a fight even with a spell the hero improvises. */
  schools: z.array(z.object({ id: z.string(), name: z.string(), domain: z.string(), offensive: z.boolean().optional() })).default([]),
  spells: z.array(spellSchema).default([]),
  elixirs: z.array(elixirSchema).default([]),
  terms: rulesetTermsSchema.default(rulesetTermsSchema.parse({})),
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
  if (ruleset.elixirs.length && !ruleset.elixirs.some((e) => e.id === ruleset.terms.healingElixir)) problems.push(`the healing elixir ${ruleset.terms.healingElixir} is not on the elixir list`);
  for (const s of ruleset.spells) if (!schoolIds.has(s.school)) problems.push(`spell ${s.id} of unknown school ${s.school}`);
  const attrKeys = new Set(ruleset.attributes.map((a) => a.key));
  if (attrKeys.size !== 6) problems.push('ruleset must define each of the 6 attributes exactly once');
  return problems;
}

/** A path's or a people's name in the hero's grammatical gender: "Przebudowana · Szwaczka" for a heroine. */
export function heroTitle(x: { name: string; nameFem?: string } | undefined, pronouns: string | undefined): string | undefined {
  return x && (pronouns === 'ona' && x.nameFem ? x.nameFem : x.name);
}
