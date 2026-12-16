import type { NpcBonds } from './bonds';
import type { GameDate } from './calendar';
import type { Journey } from './journey';
/**
 * Contract between the API and the web app: REST DTOs and Socket.IO events on the `/game` namespace. Only types live here, so the web app can import them without pulling runtime code.
 */
import type { AttributeKey, RulesetTerms, SpellTier } from './ruleset';
import type { CharacterSheet } from './character';
import type { Outcome } from './check';
import type { Tone, WikiKind } from './content';
import type { WikiBlock } from './wiki';

export type CampaignPhase = 'lobby' | 'creation' | 'bond' | 'playing';
export type SeatNo = 1 | 2;
export type Role = 'table' | 'player';

/** A world on the home page's switch: its name, title, one line and a picture to stand for it. */
export interface WorldSummary {
  id: string;
  name: string;
  title: string;
  tagline: string | null;
  /** The cover of its first story, for the background. */
  cover: string | null;
  /** How many stories of the library happen there. */
  stories: number;
}

/** The ruleset's words the screens show: money, the strain pool, spells and the healing potion (rulesetTermsSchema). */
export type TableTerms = Pick<RulesetTerms, 'currency' | 'magicTitle' | 'strainShort' | 'strainShortGen' | 'spell' | 'spellGen' | 'spellPlural' | 'spellsGen' | 'cast' | 'tiers' | 'potionInstr' | 'healerInstr' | 'healerLabel' | 'spellHint' | 'potionShort' | 'strain' | 'elixir' | 'school' | 'schoolGen'>;

export interface CampaignPackSummary {
  id: string;
  worldId: string;
  worldName: string;
  title: string;
  tagline: string;
  description: string;
  cover: string | null;
  players: { min: number; max: number };
  evenings: { min: number; max: number };
  /** Written by the Game Master from the world wiki ("Nowa przygoda"): marked in the library and deletable there. */
  generated: boolean;
}

/** Where a new adventure being written stands: the TV shows the stage while it runs and the error when it fails. */
export type AdventureStage = 'reading' | 'concept' | 'cast' | 'locations' | 'chapters' | 'checking' | 'cover' | 'places' | 'portraits' | 'saving' | 'done' | 'failed';

export interface AdventureJobView {
  id: string;
  status: 'running' | 'done' | 'failed';
  stage: AdventureStage;
  /** What the Game Master is doing now, in Polish ("Obsadza role…"). */
  label: string;
  /** Steps of the current stage (portraits painted of all), when it has them. */
  step: { done: number; total: number } | null;
  place: { id: string; name: string; region: string };
  idea: string | null;
  /** The pack, once written. */
  packId: string | null;
  title: string | null;
  /** Why it failed, in Polish, for the TV. */
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

/** What the "Nowa przygoda" dialog offers: the places of the great map (with how many stories each already has) and the map itself, unfogged. */
export interface AdventureOptions {
  worldId: string;
  worldName: string;
  places: { id: string; name: string; region: string; regionName: string; about: string; stories: number }[];
  map: WorldMapView | null;
}

export interface CampaignSummary {
  id: string;
  packId: string;
  worldId: string;
  /** The story reached its end: the heroes may go on in another campaign of the same world. */
  completed: boolean;
  /** The campaign the heroes went on to, once they did. */
  sequelId: string | null;
  title: string;
  phase: CampaignPhase;
  cover: string | null;
  heroes: { name: string; portrait: string | null }[];
  updatedAt: string;
}

export interface VoiceSetting {
  voice: string;
  speed: number;
  pitch: number;
  exaggeration: number;
}

export interface CreatorDraftView {
  name: string | null;
  archetype: string | null;
  ancestry: string | null;
  strength: AttributeKey | null;
  concept: string | null;
  appearance: string | null;
  fear: string | null;
  pronouns: 'on' | 'ona' | 'ono' | null;
}

export type CreatorStage = 'concept' | 'archetype' | 'ancestry' | 'strength' | 'details' | 'confirm' | 'forging' | 'done';

export interface CreatorOption {
  id: string;
  label: string;
  hint?: string;
  art?: string | null;
}

export interface CreatorView {
  stage: CreatorStage;
  /** A finished hero the player has accepted; before that they may still change it by voice. */
  ready: boolean;
  say: string;
  options: CreatorOption[];
  draft: CreatorDraftView;
}

export interface HeroUpgrade {
  kind: 'attribute' | 'train' | 'master' | 'spell';
  key: string;
  cost: number;
  blocked: string | null;
}

/** A spell the hero knows or could learn, as the phone shows it. */
export interface HeroSpell {
  id: string;
  name: string;
  school: string;
  schoolName: string;
  tier: SpellTier;
  strain: number;
  level: number;
  effect: string;
  /** "1k8 obrażeń", "leczy 2k4"... */
  detail: string | null;
}

export interface HeroItem {
  name: string;
  kind: 'weapon' | 'armor' | 'potion' | 'gear';
  /** "k8", "×2"... */
  detail: string | null;
  image: string | null;
  /** What an elixir does. */
  about?: string;
  /** An open main goal of the heroes is about this thing (the priority unit to deliver): the phone frames it in gold. */
  quest?: boolean;
}

export interface HeroView {
  id: string;
  seatNo: SeatNo;
  name: string;
  archetype: string;
  archetypeName: string;
  ancestry: string;
  ancestryName: string;
  portrait: string | null;
  portraitPending: boolean;
  sheet: CharacterSheet;
  /** Spells the hero knows; spells to learn are among the upgrades (kind `spell`), described in `spellBook`. */
  spells: HeroSpell[];
  /** Every spell of the hero's schools not known yet, for the upgrade list. */
  spellBook: HeroSpell[];
  /** "bez szwanku", "ranny", "na krawędzi"... */
  condition: string;
  /** Experience still needed for the next level, or null at the top level. */
  xpToNext: number | null;
  /** How far through the current level, 0 to 1. */
  levelProgress: number;
  potions: number;
  /** Uses of the healer's hands left today, or null when the hero cannot heal that way. */
  healerUses: number | null;
  /** Can hurt foes with Echo magic (knows Żar, Popiół or Szept). */
  offensiveMagic: boolean;
  profile: { concept: string; backstory: string; appearance: string; personality: string; fear: string; goal: string; pronouns: string };
  /** Level points not yet spent. */
  points: number;
  /** What the points can buy now, attribute and skill raises with their price; `blocked` says why one cannot be bought. */
  upgrades: HeroUpgrade[];
  /** The gear as the phone shows it: weapons first, a picture each once painted (null until then). */
  items: HeroItem[];
}

export interface SeatView {
  seatNo: SeatNo;
  playerName: string | null;
  connected: boolean;
  /** The hero stepped out of the story for now: the GM leaves them out until the table brings them back. */
  away: boolean;
  creator: CreatorView | null;
  hero: HeroView | null;
}

export interface NpcView {
  id: string;
  /** How the table calls this person now, in one line: the stranger label until a name is heard. */
  name: string;
  /** The same, for a portrait: the first name (or the stranger label) and the surname once heard. */
  nameLines: [string, string | null];
  role: string;
  /** The role cut to a caption under the portrait ("Karczmarka"), so the table remembers who is who. */
  caption: string;
  portrait: string | null;
  /** Their portrait is being painted (a newcomer) or repainted (the story changed how they look): the screens show a loader on it. */
  portraitPending: boolean;
  /** Toward the whole party. */
  attitude: number;
  /** Toward one hero, by seat, where it differs from the party (a lover, an enemy). */
  bonds: NpcBonds;
  met: boolean;
  /** The place where the heroes last saw them, by name; null when the story never put them anywhere. */
  stayedAt: string | null;
  /** A group met in the story ("Pracownicy logistyczni"), not one person: the phone shows them only where they are. */
  group: boolean;
}

/** A page in the wiki's index. Pages of people and places from a story appear once the heroes meet them. */
export interface WikiPageSummary {
  id: string;
  title: string;
  kind: WikiKind;
  summary: string;
  image: string | null;
}

export interface WikiPageView extends WikiPageSummary {
  blocks: WikiBlock[];
  /** Pages that link here. */
  linkedFrom: { id: string; title: string }[];
}

export interface WikiIndex {
  world: { id: string; title: string; summary: string };
  pages: WikiPageSummary[];
  /** The great map as the reader knows it, or null when the world has none. */
  map: WorldMapView | null;
}

/** The world's great map as the table may see it: only the places its heroes have been to, the rest under fog. */
export interface WorldMapView {
  width: number;
  height: number;
  levels: { url: string; width: number }[];
  /** Tiles of the full picture, row by row. */
  tiles: { urls: string[][]; cols: number; rows: number } | null;
  /** Regions the heroes have set foot in. */
  regions: { id: string; name: string; x: number; y: number }[];
  places: { id: string; name: string; region: string; x: number; y: number; about: string; current: boolean }[];
}

/** What one faction thinks of the heroes; only factions that have an opinion are listed. */
export interface StandingView {
  id: string;
  title: string;
  value: number;
  label: string;
}

/** Something that happened in a place: a turning point, a clue found or a promise made there. */
export interface PlaceEvent {
  kind: 'milestone' | 'clue' | 'quest';
  text: string;
}

/** How many events each place remembers; older ones fade. */
export const PLACE_LOG = 12;

export interface MapView {
  /** The drawn map of the area; null for an adventure without one, which the screens draw as a schematic of places and roads. */
  image: string | null;
  /** remembered: found in an earlier story at this spot of the world, known to the heroes from then; story: the place has its longer story in the wiki; about: what the place is like, once visited; notes: lasting changes left in the place; history: what happened there, oldest first. */
  places: { id: string; name: string; x: number; y: number; visited: boolean; current: boolean; remembered: boolean; story: boolean; exits: string[]; about: string; notes: string[]; history: PlaceEvent[] }[];
}

export interface LocationView {
  id: string;
  name: string;
  image: string | null;
  mood: string;
  ambience: string;
  music: string;
  timeOfDay: string;
  weather: string;
  /** What the heroes changed here and left behind. */
  changes: string[];
  /** The place's picture is being drawn anew (what just happened in it) or painted for the first time. */
  imagePending: boolean;
}

export interface TranscriptLine {
  id: number;
  turnId: string;
  seq: number;
  speaker: string;
  speakerName: string;
  portrait: string | null;
  text: string;
  audioUrl: string | null;
  createdAt: string;
}

export interface JournalLine {
  id: number;
  seat: 'all' | '1' | '2';
  kind: 'clue' | 'quest' | 'note' | 'milestone' | 'chronicle' | 'chapter';
  text: string;
  createdAt: string;
}

export interface FoeView {
  uid: string;
  name: string;
  portrait: string | null;
  /** Descriptive wound level ("ranny", "ledwo stoi"); the table never shows foes' exact HP. */
  condition: string;
  hpPct: number;
  down: boolean;
  gone: boolean;
}

export interface EncounterView {
  round: number;
  foes: FoeView[];
  /** Seats that already acted this round; when every standing hero has acted, the foes strike. */
  acted: number[];
}

export interface GoalView {
  id: number;
  kind: 'main' | 'side';
  text: string;
  done: boolean;
  /** When it was reached, ISO, or null while open. */
  doneAt: string | null;
  /** Closed because the story made it impossible (the chance gone, the person dead), not reached: shown struck out, not ticked. */
  lost?: boolean;
  /** Of an open main goal: the next steps of the scene toward it ("Omiń strażnika przy bramie"), a step just done struck out for a while. */
  steps?: GoalStep[];
}

/** One step of the scene toward the main goal. */
export interface GoalStep {
  text: string;
  done: boolean;
  doneAt: string | null;
}

export interface CampaignState {
  id: string;
  packId: string;
  rulesetId: string;
  /** The world the story is in: its wiki and great map. */
  worldId: string;
  /** The world's short name and the title of its chronicles ("Eryndor", "Kroniki Eryndoru"). */
  worldName: string;
  worldTitle: string;
  /** The ruleset's words for the screens. */
  terms: TableTerms;
  /** The table's standing with the world's factions. */
  standing: StandingView[];
  /** Today in the world's calendar, or null when the world counts no days. */
  date: GameDate | null;
  /** The story's clock ("7:05"). */
  clock: string | null;
  /** For a finished story: the road to each other story of the world, by pack id (days and the regions crossed, by name). */
  journeys: Record<string, { days: number; via: string[] }>;
  title: string;
  tagline: string;
  cover: string | null;
  phase: CampaignPhase;
  tone: Tone;
  chapter: { id: string; title: string } | null;
  location: LocationView | null;
  /** The campaign map with what the heroes know of it, or null when the pack has no map. */
  map: MapView | null;
  /** The great map of the world, under fog where the heroes have not been. */
  worldMap: WorldMapView | null;
  npcsPresent: string[];
  /** Those of the present who travel with the heroes (a guide, a friend on the way home): the table shows them by the heroes, not among the people of the place. */
  companions: string[];
  npcs: NpcView[];
  seats: SeatView[];
  bondQuestion: string;
  bond: string | null;
  voices: Record<string, VoiceSetting>;
  speakers: { id: string; name: string; portrait: string | null }[];
  suggestions: Record<string, string[]>;
  journal: JournalLine[];
  /** What the heroes know they must do: open goals first, main before side; reached ones stay with done set (the screen shows them struck out for a while). */
  goals: GoalView[];
  transcript: TranscriptLine[];
  busy: boolean;
  publicOrigin: string;
  /** False when cloned voices are only for the workshop; speakers with a clone then talk with their Piper stand-in. */
  liveClones: boolean;
  /** Base URL of the world's audio folder: music-<id>.ogg, amb-<id>.ogg, sfx-<id>.ogg. */
  audioBase: string;
  /** The fight in progress, or null. */
  encounter: EncounterView | null;
  /** The story has been quiet for a while: the table may start with "Previously in..." once the sound is on. */
  recapDue: boolean;
  /** The epilogue once the campaign has ended, or null while it goes on. */
  finale: FinaleView | null;
  /** The last chapter is under way: the table may close the story by hand. */
  lastChapter: boolean;
  /** Earlier campaigns these heroes lived through in this world, oldest first. */
  legacy: LegacyEntry[];
  /** The heroes went on in this campaign: this story is closed for good, and screens should follow them. */
  sequelId: string | null;
  /** After the epilogue the table chose to stay in this story a while longer. */
  lingering: boolean;
}

export interface FinaleView {
  epilogue: string;
  fates: { hero: string; text: string }[];
}

/** What the world remembers of a finished campaign: carried into every sequel the same heroes play. */
export interface LegacyEntry {
  campaignId: string;
  /** Missing in entries written before packs were recorded. */
  packId?: string;
  /** The heroes who lived through it. */
  heroes?: string[];
  title: string;
  epilogue: string;
  facts: string[];
  /** The road the heroes took from this story to the next one, when both stand on the great map. */
  journey?: Journey;
}

export interface DiceRoll {
  turnId: string;
  seatNo: SeatNo;
  heroName: string;
  skill: string;
  skillName: string;
  dc: number;
  bonus: number;
  dice: number[];
  kept: number;
  total: number;
  edge: number;
  outcome: Outcome;
  outcomeLabel: string;
  explanation: string;
  /** Present when the roll was an attack: the result against the target's Defense and the damage dealt. */
  attack?: { target: string; weapon: string; hit: boolean; critical: boolean; damage: number; damageRolls: number[]; condition: string };
}

/** A foe's strike in the foes' turn, shown as a short line on the table. */
export interface FoeStrike {
  attacker: string;
  target: string;
  seatNo: number;
  attackName: string;
  kept: number;
  total: number;
  defense: number;
  hit: boolean;
  critical: boolean;
  damage: number;
  hpAfter: number;
  hpMax: number;
}

/** Any change to a hero's health outside the attack roll display: a foe's hit, a fall, a potion, a rest. */
export interface HeroChange {
  seatNo: SeatNo;
  heroName: string;
  delta: number;
  hp: number;
  hpMax: number;
  reason: string;
}

export interface NarrationSegmentEvent {
  turnId: string;
  seq: number;
  speaker: string;
  speakerName: string;
  portrait: string | null;
  text: string;
  audioUrl: string | null;
  /** A sound the narrator's line mentions (the bell over the door), played as the line starts; null for none. */
  sfx?: string | null;
}

/** Server to client events. */
export interface ServerEvents {
  state: (state: CampaignState) => void;
  'player.said': (e: { seatNo: SeatNo; heroName: string; text: string; turnId: string }) => void;
  /** What a player said turned out to be talk between the players, not a move: the table takes its subtitle down. */
  'player.unsaid': (e: { turnId: string }) => void;
  'gm.thinking': (e: { turnId: string; thinking: boolean; label?: string }) => void;
  'dice.rolled': (e: DiceRoll) => void;
  'narration.segment': (e: NarrationSegmentEvent) => void;
  'narration.done': (e: { turnId: string }) => void;
  /** The TV has started to read this line aloud: phones show it now, together with the TV's subtitles. */
  'narration.shown': (e: { turnId: string; seq: number }) => void;
  suggestions: (e: { seatNo: SeatNo; items: string[] }) => void;
  'private.message': (e: { seatNo: SeatNo; text: string }) => void;
  'journal.added': (e: JournalLine) => void;
  'asset.ready': (e: { kind: 'portrait'; heroId: string; url: string }) => void;
  'combat.started': (e: { turnId: string; foes: string[] }) => void;
  'combat.foes': (e: { turnId: string; strikes: FoeStrike[] }) => void;
  'combat.ended': (e: { turnId: string; how: 'victory' | 'over' | 'defeat' }) => void;
  'hero.changed': (e: HeroChange) => void;
  'hero.levelup': (e: { seatNo: SeatNo; heroName: string; level: number; hpGain: number; points: number; reason: string }) => void;
  /** `objective` is the chapter's main goal as the players see it, or null when the pack has none (the GM's own chapter goal holds secrets and never goes to the screens). */
  'chapter.started': (e: { number: number; title: string; objective: string | null }) => void;
  /** Time moved on in the story: the new day and the feast it falls on, if any. */
  'day.changed': (e: { label: string; feast: string | null }) => void;
  'campaign.completed': (e: { title: string; epilogue: string; fates: { hero: string; text: string }[] }) => void;
  /** The heroes went on in a new campaign: phones follow them there. */
  'campaign.sequel': (e: { id: string }) => void;
  'sfx': (e: { id: string }) => void;
  /** The TV is playing a voice (with a short tail for the room): phones listening hands-free hold their microphones. */
  'table.speaking': (e: { speaking: boolean }) => void;
  error: (e: { message: string }) => void;
}

/** Client to server events. */
export interface ClientEvents {
  join: (e: { campaignId: string; role: Role; seatNo?: SeatNo }, ack: (r: { ok: boolean; error?: string }) => void) => void;
  /** Sent by the table screen when its voice starts and stops. */
  'table.voice': (e: { speaking: boolean }) => void;
  /** Sent by the table screen when it starts reading a narration line, so phones show it at the same moment. */
  'table.line': (e: { turnId: string; seq: number }) => void;
}
