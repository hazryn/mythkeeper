import { z } from 'zod';
import { ATTRIBUTE_KEYS } from './ruleset';
import { npcBioSchema } from './content';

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
  /** The things the hero must have on them for this ("pigułki" to sell, "lina" to climb down): checked against the hero's pack before the story lets it happen. */
  uses: z.array(z.string().max(60)).max(3).default([]),
  /** What the hero picks up, takes or finds in the scene this turn, as the player named it ("dziesięć tysięcy kredytów", "pistolet o długiej lufie"): checked against what the story showed, so a player cannot conjure it by saying it lies there (16.12.2026). */
  takes: z.array(z.string().max(60)).max(3).default([]),
  /** What the hero orders or buys from someone this turn ("piwo", "telefon"): it changes hands only for money, through an offer the seller named (16.12.2026). */
  buys: z.array(z.string().max(60)).max(3).default([]),
  /** The hero pays now ("płacę", "rzucam mu piątkę"): an open offer settles in code, the money and the goods at once or neither. */
  pays: z.boolean().default(false),
  sells: z.array(z.string().max(60)).max(3).default([]),
  /** The attempt cannot happen in this world at all, however lucky the hero (a swap of places by will, a flight to the moon, time turned back): no roll, the story shows the plain outcome (17.12.2026: a teleport got a roll and a leap onto the gallery). */
  impossible: z.boolean().default(false),
  /** The id of the person present whom the hero insults, mocks, threatens, strikes, robs before their eyes or openly defies this turn: their patience is counted in code (19.12.2026). */
  provokes: z.string().max(80).nullable().default(null),
});
export type Interpretation = z.infer<typeof interpretSchema>;

/** A hero's name in the Polish cases, worked out once for the GM. */
export const nameFormsSchema = z.object({ gen: z.string().min(2).max(80), dat: z.string().min(2).max(80), acc: z.string().min(2).max(80), ins: z.string().min(2).max(80), loc: z.string().min(2).max(80), voc: z.string().min(2).max(80) });

/** A person the narration showed in a place, as the scribe reports them: they join the cast with a portrait and a voice. */
export const extraSchema = z.object({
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
  /** The id of someone already in the cast when this is that same person seen again (the man by the fire now says he is Olav): they get the name, no one new joins. */
  same: z.string().max(60).nullable().default(null),
});

/** A person's life written by the GM model (a newcomer the story brought in, or a cast member without one), with the character and humour an extra lacks. */
export const npcBioAnswerSchema = npcBioSchema.extend({
  personality: z.string().max(300),
  humor: z.string().max(200),
});

/** The people the heroes found where they arrived, asked on its own when the scribe's long answer left them out. */
export const peopleHereSchema = z.object({ people: z.array(extraSchema).max(2).default([]) });

/** A place the story reached that the adventure does not have. */
export const newPlaceSchema = z.object({
  name: z.string().min(2).max(60),
  description: z.string().max(400),
  mood: z.string().max(80),
  picture: z.string().max(500),
  ambience: z.string().max(40).nullable().default(null),
  music: z.string().max(40).nullable().default(null),
  people: z.array(extraSchema).max(2).default([]),
  /** The place is the road itself (on a wagon, a sled, a boat, on foot along a track): the picture shows the travellers on their way. */
  road: z.boolean().default(false),
});

/** Places next door to one the heroes reach for the first time, made up so the map has somewhere to go: a staircase, a back room, a side street. */
export const nearbySchema = z.object({ places: z.array(newPlaceSchema.omit({ people: true, road: true })).max(2).default([]) });

/** The keeper of the heroes' main goal, after each turn: the main goal as it stands now (the same, made more exact, or a new one when none is open), with the line that says it, and the next few steps of the scene toward it, with those the exchange finished. */
export const goalKeeperSchema = z.object({
  evidence: z.string().max(400).default(''),
  goal: z.string().max(200).nullable().default(null),
  steps: z.array(z.string().max(120)).max(5).default([]),
  stepsDone: z.array(z.string().max(120)).max(5).default([]),
});

/** Who of those in the scene walked out of the place in this exchange, each with the quote that shows it: asked on its own when the story shows anyone going. */
export function goneSchema(ids: readonly string[]) {
  return z.object({ gone: z.array(z.object({ id: z.enum(ids as [string, ...string[]]), evidence: z.string().max(300) })).max(6).default([]) });
}

/** Where the heroes are when the exchange ends, asked on its own: the quote that shows it, then staying, one of the places they may go to (and nothing else), or a new place with what it looks like. */
export function whereSchema(places: readonly string[]) {
  return z.object({
    evidence: z.string().max(300),
    where: z.enum(['stay', 'new', ...places] as [string, ...string[]]),
    newPlace: z.array(newPlaceSchema).max(1).default([]),
  });
}
export type Where = z.infer<ReturnType<typeof whereSchema>>;

export const aftermathSchema = z.object({
  journal: z.array(z.object({ seat: z.enum(['all', '1', '2']), kind: z.enum(['clue', 'quest', 'note']), text: z.string() })).max(4),
  /** Changes in how a person stands with one hero (seat) or with the whole party (all); kind: a new bond with that hero (love, friend, hate, fear), none when it ended, null when it stays. */
  relations: z.array(z.object({ npc: z.string(), seat: z.enum(['all', '1', '2']).default('all'), delta: z.number().int(), kind: z.enum(['love', 'friend', 'hate', 'fear', 'none']).nullable().default(null), reason: z.string() })).max(4),
  /** Goals the heroes have just learned they must pursue (main: what moves the story; side: a request, an errand, a promise), in the heroes' own knowledge, never a secret. */
  goals: z.array(z.object({ kind: z.enum(['main', 'side']), text: z.string().min(3).max(140) })).max(2).default([]),
  moveTo: z.string().nullable(),
  /** The heroes reached a place the adventure does not have (a town gate, an inn in another village): it joins the story's places, with a picture painted for it, and the people seen there from the doorway (the innkeeper behind the counter) join the scene. */
  newPlace: z.array(newPlaceSchema).max(1).default([]),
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
  /** Days that passed in this exchange: a night's sleep is 1, a journey of several days its length; 0 within the same day. */
  daysPassed: z.number().int().min(0).max(30).default(0),
  /** The time of day after this exchange when it changed (a night's sleep, waiting until evening): rano, południe, popołudnie, wieczór or noc; null when it did not. */
  timeOfDay: z.string().max(20).nullable().default(null),
  /** How many minutes this exchange took, roughly: a word or a look 1–5, a walk through a building 5–15, a long search or a job as long as it took. Days slept or travelled go in daysPassed. */
  minutesPassed: z.number().int().min(0).max(1440).nullable().default(null),
  /** The table's name with a faction changed: the heroes clearly helped (positive) or harmed it (negative) in this exchange. */
  standing: z.array(z.object({ faction: z.string(), delta: z.number().int().min(-2).max(2), reason: z.string() })).max(2).default([]),
  /** People the GM brought into the story who are not in the cast yet and will matter again (they spoke, gave a name, offered help): they join the cast with a portrait and a voice. */
  extras: z.array(extraSchema).max(2).default([]),
  /** People in the scene whose look the story changed for good (fading away, wounded, soaked, hood off): the new look in Polish for the GM, and the change in English for repainting their portrait. */
  looks: z
    .array(z.object({ npc: z.string().max(60), look: z.string().max(240), change: z.string().max(300) }))
    .max(2)
    .default([]),
  /** Something the heroes did in this exchange that people will remember and talk about (an inn set on fire, a killing, a theft in plain sight, a life saved): who saw it, and how far word of it goes (0 only the witnesses, 1 the whole place and its neighbours, 2 farther, to other towns). */
  deed: z
    .object({ text: z.string().min(8).max(200), witnesses: z.array(z.string()).max(8).default([]), loud: z.number().int().min(0).max(2).default(1) })
    .nullable()
    .default(null),
  /** What anyone looking at the scene would now see differently (someone lying on the floor, a hand rising from the snow), as an English instruction for editing the scene picture, or null. */
  picture: z.string().nullable().default(null),
  /** The narration's sentence that shows the change in the picture, copied word for word: code checks it is there and that it happens in this place, not in a room the story only mentions. */
  pictureSeen: z.string().nullable().default(null),
});
export type Aftermath = z.infer<typeof aftermathSchema>;

/** What a turn changed in the game's books, each entry with its proof: `evidence` is a verbatim piece of this turn showing it happened, `consent` a verbatim piece of the player's own words agreeing to give something away. Code checks both (verifyLedger) before anything changes. */
const seat = z.enum(['1', '2']);
const quote = z.string().max(300);
export const ledgerSchema = z.object({
  coins: z.array(z.object({ seat, delta: z.number().int().min(-100000).max(100000), evidence: quote, consent: quote.nullable().default(null) })).max(3).default([]),
  items: z.array(z.object({ seat, name: z.string().min(2).max(80), count: z.number().int().min(1).max(50).default(1), gone: z.boolean().default(false), evidence: quote, consent: quote.nullable().default(null) })).max(3).default([]),
  elixirs: z.array(z.object({ seat, id: z.string(), count: z.number().int().min(-5).max(5), evidence: quote, consent: quote.nullable().default(null) })).max(3).default([]),
  goalsDone: z.array(z.object({ id: z.number().int(), evidence: quote })).max(3).default([]),
  goalsLost: z.array(z.object({ id: z.number().int(), evidence: quote })).max(3).default([]),
  companions: z.array(z.object({ npc: z.string().max(60), join: z.boolean(), evidence: quote })).max(2).default([]),
  /** Things the narration showed in the place and nobody gave the heroes (chips on the counter, a pistol in someone's belt, a crate by the door): the scene's things, the only ones a hero may pick up later (16.12.2026). holder: who has it in hand, owner: whose it is; amount: the money in it when the story said the sum. */
  shown: z.array(z.object({ name: z.string().min(2).max(80), holder: z.string().max(60).nullable().default(null), owner: z.string().max(60).nullable().default(null), amount: z.number().int().min(1).max(1000000).nullable().default(null), evidence: quote })).max(3).default([]),
  /** A price a seller named in this exchange for something the hero asked for: an open offer, settled in code when the hero pays. */
  offers: z.array(z.object({ npc: z.string().max(60), item: z.string().min(2).max(80), price: z.number().int().min(1).max(1000000), evidence: quote })).max(2).default([]),
  /** A thing in a hero's pack whose state the story changed this turn (opened, emptied, broken, something put inside): its whole state now, in a few words. */
  changed: z.array(z.object({ seat, name: z.string().min(2).max(80), state: z.string().min(2).max(80), evidence: quote })).max(3).default([]),
});
export type Ledger = z.infer<typeof ledgerSchema>;

/** A focused second look before the story runs ahead: has a later chapter's goal really happened, and what shows it. */
export const chapterCheckSchema = z.object({
  reached: z.boolean(),
  /** The event in the story that meets the goal, in one sentence, or an empty string. */
  evidence: z.string(),
});
export type ChapterCheck = z.infer<typeof chapterCheckSchema>;

/** Is a clue the scribe wrote worth the heroes' journal: does it move them toward a goal or a secret of the chapter? */
export const clueCheckSchema = z.object({
  helps: z.boolean(),
  /** Why, in a few words, for the log. */
  why: z.string().max(200),
});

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
/** The longest bound a grammar may carry: llama.cpp (Ollama 0.31) refuses to build a grammar with a repeat of 2000 or more ("failed to parse grammar"), which broke every adventure at its first step. */
export const GRAMMAR_MAX_REPEAT = 1999;

/** A longer bound leaves the grammar; the schema still checks the answer once it comes. */
function fitGrammar(node: unknown): void {
  if (Array.isArray(node)) return node.forEach(fitGrammar);
  if (!node || typeof node !== 'object') return;
  const o = node as Record<string, unknown>;
  for (const key of ['maxLength', 'maxItems']) if (typeof o[key] === 'number' && (o[key] as number) > GRAMMAR_MAX_REPEAT) delete o[key];
  for (const key of ['minLength', 'minItems']) if (typeof o[key] === 'number' && (o[key] as number) > GRAMMAR_MAX_REPEAT) o[key] = GRAMMAR_MAX_REPEAT;
  Object.values(o).forEach(fitGrammar);
}

export function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { target: 'draft-7' }) as Record<string, unknown>;
  delete json.$schema;
  fitGrammar(json);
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
