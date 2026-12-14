import { z } from 'zod';
import { ATTRIBUTE_KEYS } from './ruleset';

/**
 * Structured outputs of the Game Master model (see "Mistrz Gry AI: prompty i protokół"). JSON schemas for Ollama's `format` are generated from these zod schemas, so the prompt contract and the validator never drift.
 */

export const UTTERANCE_KINDS = ['GAME_ACTION', 'GM_QUESTION', 'TABLE_TALK', 'RULES_QUESTION'] as const;
export const ACTIONS = ['NPC_INTERACTION', 'SKILL_CHECK', 'EXAMINE', 'MOVE', 'ATTACK', 'CAST_SPELL', 'USE_ITEM', 'HEAL', 'REST', 'FLEE', 'NONE'] as const;

export const interpretSchema = z.object({
  kind: z.enum(UTTERANCE_KINDS),
  action: z.enum(ACTIONS),
  target: z.string().nullable(),
  skill: z.string(),
  difficulty: z.number().int().min(0).max(30),
  helped: z.boolean(),
  /** Physical danger if the action fails: 0 none, 1 bruises, 2 a real wound, 3 could kill. The engine rolls the damage. */
  risk: z.number().int().min(0).max(3).default(0),
  /** CAST_SPELL: the id of the hero's known spell the player means, or null for an improvised one. */
  spell: z.string().nullable().default(null),
  /** USE_ITEM or HEAL: the id of the elixir the hero drinks or gives, or null. */
  item: z.string().nullable().default(null),
  reason: z.string(),
});
export type Interpretation = z.infer<typeof interpretSchema>;

export const aftermathSchema = z.object({
  journal: z.array(z.object({ seat: z.enum(['all', '1', '2']), kind: z.enum(['clue', 'quest', 'note']), text: z.string() })).max(4),
  relations: z.array(z.object({ npc: z.string(), delta: z.number().int(), reason: z.string() })).max(4),
  /** Goals the heroes have just learned they must pursue (main: what moves the story; side: a request, an errand, a promise), in the heroes' own knowledge, never a secret. */
  goals: z.array(z.object({ kind: z.enum(['main', 'side']), text: z.string().min(3).max(140) })).max(2).default([]),
  /** Numbers of open goals reached in this exchange. */
  goalsDone: z.array(z.number().int()).max(3).default([]),
  moveTo: z.string().nullable(),
  /** The heroes reached a place the adventure does not have (a town gate, an inn in another village): it joins the story's places, with a picture painted for it. */
  newPlace: z.array(z.object({ name: z.string().min(2).max(60), description: z.string().max(400), mood: z.string().max(80), picture: z.string().max(500) })).max(1).default([]),
  npcsPresent: z.array(z.string()),
  suggestions1: z.array(z.string()).max(4),
  suggestions2: z.array(z.string()).max(4),
  privateMessages: z.array(z.object({ seat: z.enum(['1', '2']), text: z.string() })).max(2),
  /** Bestiary ids of creatures that have just attacked the heroes or that the heroes have just started fighting. */
  combat: z.array(z.string()).max(4).default([]),
  /** The fight ended without a winner by the sword: the foes fled, surrendered or were talked down. */
  combatOver: z.boolean().default(false),
  /** A story milestone reached in this exchange (a discovery, a resolved conflict, an important decision), in a few words, or null. Worth experience. */
  milestone: z.string().nullable().default(null),
  /** The goal of the current chapter has just been reached. */
  chapterDone: z.boolean().default(false),
  /** The heroes have run ahead of the plot: the id of the furthest later chapter whose goal the story has already reached, or null. Closes every chapter up to it. */
  chapterAhead: z.string().nullable().default(null),
  /** A lasting change the heroes left in the place where the exchange happened (a door broken in, a lamp lit again, a body left on the square), in one short sentence, or null. */
  placeChange: z.string().nullable().default(null),
  /** Elixirs a hero got in this exchange (found, bought, given), by elixir id; a negative count for one taken away or sold. */
  elixirs: z.array(z.object({ seat: z.enum(['1', '2']), id: z.string(), count: z.number().int().min(-5).max(5) })).max(3).default([]),
  /** Ordinary things a hero got (a letter, a key, a map, a ring, a tool) or gave away, lost or used up in this exchange: they go into or out of the hero's pack. */
  items: z.array(z.object({ seat: z.enum(['1', '2']), name: z.string().min(2).max(80), gone: z.boolean().default(false) })).max(3).default([]),
  /** Days that passed in this exchange: a night's sleep is 1, a journey of several days its length; 0 within the same day. */
  daysPassed: z.number().int().min(0).max(30).default(0),
  /** The table's name with a faction changed: the heroes clearly helped (positive) or harmed it (negative) in this exchange. */
  standing: z.array(z.object({ faction: z.string(), delta: z.number().int().min(-2).max(2), reason: z.string() })).max(2).default([]),
  /** Silver crowns a hero got (a reward, loot, pay) or paid (a purchase, a bribe) in this exchange; negative when paying. */
  coins: z.array(z.object({ seat: z.enum(['1', '2']), delta: z.number().int().min(-1000).max(1000), reason: z.string() })).max(3).default([]),
  /** People the GM brought into the story who are not in the cast yet and will matter again (they spoke, gave a name, offered help): they join the cast with a portrait and a voice. */
  extras: z
    .array(
      z.object({
        /** How the narration called them ("Starzec", "Kowal"). */
        label: z.string().min(2).max(40),
        /** Their name, once said at the table; otherwise null. */
        name: z.string().max(40).nullable(),
        role: z.string().max(120),
        /** What they look like, in Polish, one sentence. */
        look: z.string().max(240),
        /** The same for the portrait painter, in English. */
        portrait: z.string().max(300),
        gender: z.enum(['female', 'male']),
        /** Their people by ancestry id (czlowiek, durn, fenr...), when the narration showed it; otherwise null. */
        people: z.string().max(20).nullable().default(null),
      }),
    )
    .max(2)
    .default([]),
  /** What anyone looking at the scene would now see differently (someone lying on the floor, a hand rising from the snow), as an English instruction for editing the scene picture, or null. */
  picture: z.string().nullable().default(null),
});
export type Aftermath = z.infer<typeof aftermathSchema>;

/** A focused second look before the story runs ahead: has a later chapter's goal really happened, and what shows it. */
export const chapterCheckSchema = z.object({
  reached: z.boolean(),
  /** The event in the story that meets the goal, in one sentence, or an empty string. */
  evidence: z.string(),
});
export type ChapterCheck = z.infer<typeof chapterCheckSchema>;

export const creatorDraftSchema = z.object({
  name: z.string().nullable(),
  archetype: z.string().nullable(),
  ancestry: z.string().nullable(),
  strength: z.enum(ATTRIBUTE_KEYS).nullable(),
  concept: z.string().nullable(),
  appearance: z.string().nullable(),
  fear: z.string().nullable(),
  pronouns: z.enum(['on', 'ona', 'ono']).nullable(),
});
export type CreatorDraft = z.infer<typeof creatorDraftSchema>;

export const creatorTurnSchema = z.object({
  say: z.string(),
  options: z.array(z.string()).max(4),
  done: z.boolean(),
  draft: creatorDraftSchema,
});
export type CreatorTurn = z.infer<typeof creatorTurnSchema>;

export const creatorFinalSchema = z.object({
  name: z.string(),
  archetype: z.string(),
  ancestry: z.string(),
  strength: z.enum(ATTRIBUTE_KEYS),
  pronouns: z.enum(['on', 'ona', 'ono']),
  concept: z.string(),
  backstory: z.string(),
  appearance: z.string(),
  personality: z.string(),
  fear: z.string(),
  goal: z.string(),
  portraitPrompt: z.string(),
  reveal: z.string(),
});
export type CreatorFinal = z.infer<typeof creatorFinalSchema>;

/** A finished hero changed by what the player says before the story starts: the whole profile as it should be now, the choices only when the player changed them. */
export const creatorRefineSchema = z.object({
  name: z.string(),
  archetype: z.string().nullable().default(null),
  ancestry: z.string().nullable().default(null),
  strength: z.enum(ATTRIBUTE_KEYS).nullable().default(null),
  concept: z.string(),
  backstory: z.string(),
  appearance: z.string(),
  personality: z.string(),
  fear: z.string(),
  goal: z.string(),
  /** The portrait prompt, rewritten when the looks change. */
  portraitPrompt: z.string(),
  /** The looks changed: paint the portrait again. */
  repaint: z.boolean(),
  say: z.string(),
});
export type CreatorRefine = z.infer<typeof creatorRefineSchema>;

/** End of a play session: an entry for the chronicle and a hook to end the evening with. */
export const chronicleSchema = z.object({
  title: z.string(),
  text: z.string(),
  teaser: z.string(),
});
export type Chronicle = z.infer<typeof chronicleSchema>;

/** The end of a campaign: an epilogue read aloud, what became of each hero, and what the world will remember. */
export const finaleSchema = z.object({
  epilogue: z.string(),
  fates: z.array(z.object({ hero: z.string(), text: z.string() })),
  legacy: z.array(z.string()),
});
export type Finale = z.infer<typeof finaleSchema>;

export const bondSchema = z.object({
  bond: z.string(),
  say: z.string(),
});
export type Bond = z.infer<typeof bondSchema>;

/** JSON schema suitable for Ollama structured output. */
export function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { target: 'draft-7' }) as Record<string, unknown>;
  delete json.$schema;
  return json;
}

/**
 * Tolerant JSON extraction: some models wrap JSON in prose or code fences, or rename fields. Returns the first parseable object or null.
 */
export function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}
