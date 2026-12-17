import { z } from 'zod';
import { calendarSchema, startDateSchema } from './calendar';

/** Tone profile of a story (see "Ton i styl narracji"), each scale 0..3. The table plays at full strength: there is no session zero to set it, every campaign gets MAX_TONE. */
export const toneSchema = z.object({
  horror: z.number().int().min(0).max(3),
  gore: z.number().int().min(0).max(3),
  humor: z.number().int().min(0).max(3),
  violence: z.number().int().min(0).max(3),
  swearing: z.number().int().min(0).max(3),
  erotica: z.number().int().min(0).max(3),
  lines: z.string().max(500).default(''),
  veils: z.string().max(500).default(''),
});
export type Tone = z.infer<typeof toneSchema>;

export const MAX_TONE: Tone = { horror: 3, gore: 3, humor: 3, violence: 3, swearing: 3, erotica: 3, lines: '', veils: '' };

const fraction = z.number().min(0).max(1);

/** The great painted map of a world: a few whole pictures for zooming out and tiles of the full picture for zooming in. Places sit at fractions of the width and height. */
export const worldMapSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  levels: z.array(z.object({ file: z.string(), width: z.number().int().positive() })).min(1),
  /** The full picture cut into a grid; `{row}` and `{col}` in the pattern count from 0. */
  tiles: z.object({ pattern: z.string(), cols: z.number().int().positive(), rows: z.number().int().positive() }).optional(),
  regions: z.array(z.object({ id: z.string().regex(/^[a-z0-9-]+$/), name: z.string(), x: fraction, y: fraction })).default([]),
  places: z.array(z.object({ id: z.string().regex(/^[a-z0-9-]+$/), name: z.string(), region: z.string(), x: fraction, y: fraction, about: z.string().default('') })).default([]),
  /** How many kilometres the map spans from west to east, and how far a party walks in a day: journeys take days. */
  kmWide: z.number().positive().default(1400),
  kmPerDay: z.number().positive().default(30),
});
export type WorldMap = z.infer<typeof worldMapSchema>;

/** Sound colourings the voice service can lay over a line, one per people that sounds unlike plain human speech. */
export const VOICE_COLORS = ['stone', 'growl', 'hiss', 'small', 'twin', 'cold', 'wet', 'airy', 'wood'] as const;
export type VoiceColor = (typeof VOICE_COLORS)[number];

/** How one people speaks: a manner the GM writes their lines in, and a colouring for the voice that reads them. */
export const speechSchema = z.object({
  manner: z.string().min(10),
  color: z.enum(VOICE_COLORS).optional(),
});
export type Speech = z.infer<typeof speechSchema>;

/**
 * How the Game Master writes for this world: the words the prompts would otherwise hard-code. Every field has a neutral default, so a world without the block still plays; Eryndor's block keeps its dark-fantasy wording.
 */
export const worldGmSchema = z.object({
  /** The genre in a few words, for quick inventions ("mroczne fantasy z czarnym humorem"). */
  genre: z.string().default('opowieść z czarnym humorem'),
  /** How invented names sound, after "brzmią" ("jak z fantasy"). */
  namesLike: z.string().default('jak z tego świata'),
  /** The GM's rule about names it invents (the last line of the GM rules). */
  names: z.string().default('Imiona i nazwy, które wymyślasz, pasują do świata, nigdy nie brzmią jak polskie (Jagna, Bogumił, Brzeziny).'),
  /** The same rule for the adventure writer, as a list line ("- Imiona..."). */
  adventureNames: z.string().default('- Imiona i nazwy, które wymyślasz, pasują do świata, nigdy nie brzmią jak polskie (Jagna, Bogumił, Wawrzyniec, Brzeziny).'),
  /** The tone line for the adventure writer ("Ton: ..."). */
  tone: z.string().default('Ton: groza i czarny humor. Zwykli ludzie żartują, handlują i kłamią, żeby nie oszaleć.'),
  /** What a hidden truth may come from, for the adventure writer ("Echo, istota, stronnictwo, czyjaś wina"). */
  truth: z.string().default('istota, stronnictwo, czyjaś wina'),
  /** Examples of adventure places, and of safe ones. */
  places: z.string().default('izba, przystań, piwnica, dach'),
  safePlaces: z.string().default('dom, schronienie'),
  /** A hero portrait's subject in English when the model gave none ("fantasy adventurer"). */
  hero: z.string().default('adventurer'),
  /** The picture style for item icons, in English. */
  itemStyle: z.string().optional(),
  /** Who a hero might be, offered as taps when the player shapes a new hero ("Lira, była złodziejka…"); without them the creator offers the shared fantasy examples. */
  conceptExamples: z.array(z.string()).optional(),
  /** Extra rules for the GM in this world, appended to the shared ones. */
  rules: z.array(z.string()).default([]),
});
export type WorldGm = z.infer<typeof worldGmSchema>;

export const worldSchema = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string(),
  /** One line under the title on the world switch. */
  tagline: z.string().optional(),
  ruleset: z.string(),
  summary: z.string(),
  artStyle: z.string(),
  narratorVoice: z.string(),
  /** The narrator's voice from the voice library when clones speak at the table (a second GPU); `narratorVoice` stays the Piper stand-in. */
  narratorClone: z.string().optional(),
  /** Opening words of "Previously in..." in the world's language, already declined. */
  previously: z.string().default('Poprzednio...'),
  map: worldMapSchema.optional(),
  /** How the world counts days; without it the story has no date. */
  calendar: calendarSchema.optional(),
  /** How each people speaks, by ancestry id (the same ids as the ruleset's ancestries and the wiki's people pages). */
  speech: z.record(z.string(), speechSchema).default({}),
  gm: worldGmSchema.default(worldGmSchema.parse({})),
});
export type World = z.infer<typeof worldSchema>;

export const WIKI_KINDS = ['world', 'region', 'place', 'people', 'person', 'faith', 'history', 'magic', 'faction', 'creature', 'rules', 'other'] as const;
export type WikiKind = (typeof WIKI_KINDS)[number];

/** A page of the world wiki (lore/**.md): its front matter and Markdown body. `gm` pages are for the Game Master only; any page may hide GM secrets in `:::gm` blocks. */
export const loreEntrySchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string(),
  access: z.enum(['public', 'regional', 'gm']),
  kind: z.enum(WIKI_KINDS).default('other'),
  /** One or two sentences: the list shows it, and it is what the AI gets when the page comes up in play. */
  summary: z.string().default(''),
  /** Other names the page goes by in play ("Bryndale" for the village, "wilczy lud" for the Fenrowie): any of them said at the table brings the page to the AI. */
  aliases: z.array(z.string()).default([]),
  /** A picture for the page (asset path in the world pack). */
  image: z.string().optional(),
  /** For factions: who stands with them and who against them. Earning a faction's favour sours its foes and, when it is great, warms its allies. */
  allies: z.array(z.string()).default([]),
  foes: z.array(z.string()).default([]),
  body: z.string(),
});
export type LoreEntry = z.infer<typeof loreEntrySchema>;

/**
 * Who a person is beyond their role in the story: their work, their life so far, what they like, hate and fear, what money they have, and what they did yesterday and do today (16.12.2026: every person read flat, the barman was only a barman). The GM hears it for the people in the scene; the table learns it only through play.
 */
export const npcBioSchema = z.object({
  /** Their trade ("barman i właściciel baru Rdza"). */
  job: z.string().max(100),
  /** What a day of theirs is made of. */
  daily: z.string().max(240),
  /** Their life so far, a few sentences: where from, what shaped them, what they carry. */
  life: z.string().max(600),
  /** How they look up close: body, face, clothes, marks, how they move and smell. */
  looks: z.string().max(400),
  likes: z.array(z.string().max(80)).max(4).default([]),
  dislikes: z.array(z.string().max(80)).max(4).default([]),
  fears: z.array(z.string().max(80)).max(3).default([]),
  /** The money they have on them, in the world's currency: what they can pay at most. */
  cash: z.number().int().min(0).max(10_000_000),
  /** Their means in words: savings, debts, who pays them. */
  wealth: z.string().max(160),
  yesterday: z.string().max(240),
  today: z.string().max(240),
});
export type NpcBio = z.infer<typeof npcBioSchema>;

export const npcSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  /** The true name, for the GM. The table sees it only part by part, as it is said at the table (see stranger). */
  name: z.string(),
  /** How the heroes know this person before anyone says a name ("Karczmarka", "Chłopak w kożuchu"). Left out: the name is known from the start (the dead man at his own wake). */
  stranger: z.string().optional(),
  /** The first name and the surname as the table learns them, each on its own once someone says it. A stranger without them stays a stranger. */
  given: z.string().optional(),
  family: z.string().optional(),
  /** The name is the story's riddle: hearing it in narration does not tell the table it is this person's (see names.ts). */
  nameIsMystery: z.boolean().optional(),
  aliases: z.array(z.string()).default([]),
  role: z.string(),
  appearance: z.string(),
  /** How this person can be in a scene when not in the flesh (the dead woman who is only a voice from the intercoms): the GM hears it wherever the person is listed, present or not, so a player's "Otwieraj!" does not bring her to the door. */
  presence: z.string().optional(),
  personality: z.string(),
  humor: z.string(),
  knows: z.array(z.string()).default([]),
  secrets: z.array(z.string()).default([]),
  attitude: z.number().int().min(-5).max(5).default(0),
  voice: z.string(),
  voiceStyle: z
    .object({ speed: z.number().min(0.5).max(2).default(1), pitch: z.number().min(-12).max(12).default(0), exaggeration: z.number().min(0).max(2).default(0.5) })
    .default({ speed: 1, pitch: 0, exaggeration: 0.5 }),
  /** Who would play this character in the voice library: a game with live clones casts a library voice of that gender and register; `voice` stays the Piper stand-in. Leave it out for a voice the library cannot give (a child). */
  cast: z.object({ gender: z.enum(['female', 'male']), register: z.enum(['low', 'mid', 'high']) }).optional(),
  /** Which people this character belongs to, by ancestry id: they speak in its manner and with its voice colouring. Without it, plain human speech. */
  people: z.string().optional(),
  portrait: z.string().optional(),
  portraitPrompt: z.string().optional(),
  /** Written for the cast of a pack by hand; the people the story brings in get one written by the GM model (npc_states.bio). */
  bio: npcBioSchema.optional(),
});
export type Npc = z.infer<typeof npcSchema>;
export type VoiceCast = NonNullable<Npc['cast']>;

export const locationSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string(),
  description: z.string(),
  mood: z.string(),
  timeOfDay: z.string().default('wieczór'),
  weather: z.string().default(''),
  image: z.string().optional(),
  imagePrompt: z.string().optional(),
  ambience: z.string().default('silence'),
  music: z.string().default('dread'),
  exits: z.array(z.string()).default([]),
  features: z.array(z.string()).default([]),
  /** Bestiary ids of creatures that may attack here. The GM can start a fight only with these. */
  threats: z.array(z.string()).default([]),
  /** Safe places allow a full rest. */
  safe: z.boolean().default(false),
  /** Where the place is drawn on the campaign map, in percent of its width and height. */
  pin: z.object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100) }).optional(),
  /** A secret place (a cellar under the well, a hidden passage): it stays off the map until the heroes have been there, instead of showing as a rumour next door. */
  hidden: z.boolean().default(false),
});
export type Location = z.infer<typeof locationSchema>;

export const chapterSchema = z.object({
  id: z.string(),
  title: z.string(),
  /** For the GM only: what has to happen for the chapter to close, secrets included. */
  goal: z.string(),
  /** The chapter's main goal as the players see it on the screens: what to do next, in the heroes' words, with nothing they have not found out yet. */
  objective: z.string().optional(),
  beats: z.array(z.string()).default([]),
  secrets: z.array(z.string()).default([]),
});

export const campaignPackSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  world: z.string(),
  title: z.string(),
  tagline: z.string(),
  description: z.string(),
  players: z.object({ min: z.number().int().min(1), max: z.number().int().min(1) }),
  /** How many evenings the story takes: 1 for a one-shot. Shown on the pack card so players can pick for tonight. */
  evenings: z.object({ min: z.number().int().min(1), max: z.number().int().min(1) }).default({ min: 1, max: 1 }),
  premise: z.string(),
  opening: z.string(),
  startLocation: z.string(),
  /** The day the story starts on, in the world's calendar (the first day of the year when left out). */
  startDate: startDateSchema.optional(),
  /** The hour the story starts at ("23:05"), so the clock and the time of day are right from the first scene. */
  startTime: z.string().regex(/^\d{1,2}:\d{2}$/).optional(),
  startNpcs: z.array(z.string()).default([]),
  cover: z.string().optional(),
  /** The place on the world's great map where this story happens. */
  worldPlace: z.string().optional(),
  /** A drawn map of the area (asset path); every location then needs a pin on it. */
  map: z.string().optional(),
  bondQuestion: z.string(),
  chapters: z.array(chapterSchema).min(1),
  gmSecrets: z.array(z.string()).default([]),
  /** Written by the Game Master from the world wiki at the players' request ("Nowa przygoda"), not by hand: the library marks it and lets the players delete it. */
  generated: z.boolean().default(false),
});
export type CampaignPack = z.infer<typeof campaignPackSchema>;

export interface LoadedCampaign {
  pack: CampaignPack;
  npcs: Npc[];
  locations: Location[];
}

/** Referential checks for a campaign pack: start location, start NPCs and exits must exist. */
export function validateCampaign(campaign: LoadedCampaign): string[] {
  const problems: string[] = [];
  const npcIds = new Set(campaign.npcs.map((n) => n.id));
  const locIds = new Set(campaign.locations.map((l) => l.id));
  if (npcIds.size !== campaign.npcs.length) problems.push('duplicate NPC ids');
  if (locIds.size !== campaign.locations.length) problems.push('duplicate location ids');
  if (!locIds.has(campaign.pack.startLocation)) problems.push(`unknown start location ${campaign.pack.startLocation}`);
  for (const n of campaign.pack.startNpcs) if (!npcIds.has(n)) problems.push(`unknown start NPC ${n}`);
  for (const l of campaign.locations) for (const e of l.exits) if (!locIds.has(e)) problems.push(`location ${l.id} has unknown exit ${e}`);
  if (campaign.pack.map) for (const l of campaign.locations) if (!l.pin) problems.push(`location ${l.id} has no pin on the map`);
  return problems;
}

export interface KnownPlace {
  id: string;
  name: string;
  x: number;
  y: number;
  /** The heroes have been here. Places not visited yet are known only as roads leading somewhere. */
  visited: boolean;
  current: boolean;
  /** Known roads from here: to places that are on the map. */
  exits: string[];
}

/**
 * What the heroes know of the map: places they have visited, and the places one road away from those, which they have heard of but not seen. Everything else stays under the fog.
 */
export function knownPlaces(locations: readonly Location[], visited: Iterable<string>, current: string | null): KnownPlace[] {
  const seen = new Set(visited);
  if (current) seen.add(current);
  const byId = new Map(locations.map((l) => [l.id, l]));
  // A road runs both ways: a place found during play knows the way back to where it was found, and that place now leads to it.
  const roads = new Map<string, string[]>(locations.map((l) => [l.id, [...l.exits]]));
  for (const l of locations) for (const e of l.exits) if (roads.has(e) && !roads.get(e)!.includes(l.id)) roads.get(e)!.push(l.id);
  const known = new Set<string>();
  for (const id of seen) {
    const l = byId.get(id);
    if (!l?.pin) continue;
    known.add(id);
    for (const e of roads.get(id) ?? []) {
      const next = byId.get(e);
      if (next?.pin && (!next.hidden || seen.has(e))) known.add(e);
    }
  }
  return locations
    .filter((l) => known.has(l.id))
    .map((l) => ({
      id: l.id,
      name: l.name,
      x: l.pin!.x,
      y: l.pin!.y,
      visited: seen.has(l.id),
      current: l.id === current,
      exits: (roads.get(l.id) ?? []).filter((e) => known.has(e)),
    }));
}

/** Checks campaign references into the world: every location threat must exist in the world's bestiary. */
export function validateThreats(campaign: LoadedCampaign, bestiaryIds: Set<string>): string[] {
  const problems: string[] = [];
  for (const l of campaign.locations) for (const t of l.threats) if (!bestiaryIds.has(t)) problems.push(`location ${l.id} has unknown threat ${t}`);
  return problems;
}
