import { BeforeApplicationShutdown, Injectable, Logger, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Like, MoreThan, Not, Repository } from 'typeorm';
import { shutdown } from '../lifecycle';
import { personOfFoe, sequelBondQuestion, joinVoiced, addressHero, type AddressedHero, clockLabel, HOUR_OF, parseClock, periodOf, SOUND_CUES, audioCueRules, loadAudioPack, type SoundCue, fold, itemStack, overusedTics, stalledThreat, ATTRIBUTE_KEYS, HEALER_ABILITY, isOffensiveSchool, purchaseBlocked, purchaseCost, heardNames, nameLabel, nameLines, portraitCaption, healerUsesLeft, heroCondition, knownPlaces, placePins, fitSchematic, placeHistory, standingLabel, EXTRA_SPEAKER, gameDate, type VoiceColor, storyDay, journey, type GameDate, type LoreEntry, type Location, heroTitle, type StandingView, potionCount, woundLabel, xpToNext, levelProgress, type CampaignState, type CampaignSummary, type GoalView, type CharacterSheet, type LoadedWorld, type EncounterView, type Enemy, type HeroItem, type HeroUpgrade, type HeroSpell, type HeroView, type Spell, learnableSpells, knownSpells, carriedElixirs, type MapView, type WorldMapView, type Npc, type Purchase, type Ruleset, type SeatNo, type SeatView, type TableTerms, type TranscriptLine, type VoiceSetting } from '@mythkeeper/engine';
import { castFor, crowdLabel } from './cast';
import { areaOf, placeKey } from './world-places';
import { PortraitJobs, SceneJobs } from './painting-jobs';
import { ContentService, PackBundle } from '../content/content.service';
import { Campaign, Character, GameEvent, JournalEntry, NpcState, Seat, TranscriptEntry, WorldPlace } from '../entities';
import { existsSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { config } from '../config';
import type { GameContext, ItemStory } from '../llm/prompts';
import { mentionsThing, thingWords } from './belongings';
import { Broadcaster } from './broadcaster.service';
import { ItemArtService } from './item-art.service';
import { GM_WIKI_MEANT, GM_WIKI_PAGES, gmWiki, WIKI_MEANT_LINES, wikiMatchPages } from './wiki-gm';
import { VoiceClient } from '../voice/voice.client';
import { creatorView } from './creator.view';

/** A seat whose hero is in the story: made and accepted by its player (one still being changed by voice stays out of the scene, the fights and the GM's eyes). */
/** Today in the world's calendar for this story, or null when the world counts no days. */
export function today(l: Pick<Loaded, 'bundle' | 'campaign'>): GameDate | null {
  const cal = l.bundle.world.world.calendar;
  return cal ? gameDate(cal, storyDay(cal, l.campaign.gameDay, l.bundle.campaign.pack.startDate)) : null;
}

/** The factions that have an opinion of the table, the warmest first. */
export function standingView(lore: LoreEntry[], standing: Record<string, number>): StandingView[] {
  return lore
    .filter((p) => p.kind === 'faction' && standing[p.id])
    .map((p) => ({ id: p.id, title: p.title, value: standing[p.id]!, label: standingLabel(standing[p.id]!) }))
    .sort((a, b) => b.value - a.value);
}

/** A hero who is in the story now: made, accepted by their player and not stepped out. */
export function inStory(s: Seat): boolean {
  return !!s.character && s.creator?.ready !== false && !s.away;
}

/** Every raise the hero's points could buy, with its price and what stands in the way. */
function upgrades(r: Ruleset, sheet: CharacterSheet): HeroUpgrade[] {
  const all: Purchase[] = [
    ...ATTRIBUTE_KEYS.map((key) => ({ kind: 'attribute' as const, key })),
    ...r.skills.map((s) => ({ kind: sheet.trained.includes(s.key) ? ('master' as const) : ('train' as const), key: s.key })),
    ...learnableSpells(r, sheet).map((s) => ({ kind: 'spell' as const, key: s.id })),
  ];
  return all.map((p) => ({ kind: p.kind, key: p.key, cost: purchaseCost(r, sheet, p), blocked: purchaseBlocked(r, sheet, p) }));
}

function spellView(r: Ruleset, s: Spell): HeroSpell {
  const detail = s.damage ? `${s.damage} obrażeń` : s.heal ? `leczy ${s.heal}` : null;
  return { id: s.id, name: s.name, school: s.school, schoolName: r.schools.find((x) => x.id === s.school)?.name ?? s.school, tier: s.tier, strain: s.strain, level: s.level, effect: s.effect, detail };
}

const ARMOR_RE = /kolczug|zbroj|pancerz|tarcz|kirys|przeszywanic|skórzni/i;

export interface Loaded {
  campaign: Campaign;
  seats: Seat[];
  bundle: PackBundle;
}

/** The last exchanges in the GM's context: at least this many lines, and the window only grows until RECENT_STEP more have come, then jumps forward. A window that slid by every line would change the GM prompt from its start every turn, and the model would read it all again (see contextLayers). */
const RECENT_LINES = 10;
const RECENT_STEP = 20;
/** The lines the wiki is chosen from: what was just said, not the whole window. */
const WIKI_LINES = 12;

/** The heroes' goals as the screens show them: the story's own, the main one with its steps toward it. The chapters' goals stay the GM's (16.12.2026): the players see no chapters, and a chapter's goal on the screen went stale as the story moved on. */
export function tableGoals(campaign: Pick<Campaign, 'goals'>): GoalView[] {
  return (campaign.goals ?? []).map((g) => ({ ...g, steps: g.kind === 'main' && !g.done ? (g.steps ?? []) : undefined }));
}

/** How many of the latest lines the GM sees when the transcript has `count`: from RECENT_LINES up to RECENT_LINES + RECENT_STEP - 1, so the first line shown stays put for RECENT_STEP lines. */
export function recentShown(count: number): number {
  return count <= RECENT_LINES ? count : RECENT_LINES + ((count - RECENT_LINES) % RECENT_STEP);
}
/** The GM's own latest lines searched for stock gestures it keeps repeating. */
const TICS_LINES = 40;
/** Milestones in the GM's context: the whole spine of a long campaign, a line each. */
const MILESTONES = 16;

/** Loads campaigns, builds the model context and the client state, and serialises work per campaign. */
/** After this long without a word, opening the table brings "Previously in...". */
export const RECAP_AFTER_MS = 30 * 60 * 1000;

/** How long a restart waits for the tables to finish their current work. */
const SHUTDOWN_GRACE_MS = 120_000;

/** A deed of the heroes as the scribe recorded it, with the place and the day it happened. */
export interface DeedRecord {
  text: string;
  witnesses: string[];
  loud: number;
  place: string | null;
  day: number | null;
}

/** How many of the latest deeds are read, and how many reach the GM at most. */
const DEEDS_READ = 30;
const DEEDS_SHOWN = 6;

/** The heroes' deeds that matter in this scene: done right here, seen by someone who is here now, or loud enough to have travelled (a burnt inn is talked about in the next town). The newest last. */
export function rememberedDeeds(all: DeedRecord[], here: string | null, present: readonly string[]): GameContext['deeds'] {
  return all
    .map((d) => ({ text: d.text, here: !!here && d.place === here, witnesses: d.witnesses.filter((w) => present.includes(w)), rumour: d.loud >= 2 && d.place !== here }))
    .filter((d) => d.here || d.witnesses.length || d.rumour)
    .slice(-DEEDS_SHOWN);
}

/** A pack entry that is one of the hero's weapons, which the card already shows: "Noże", "Dwa noże" or "Para noży" for the weapon "Noże". */
export function isWeaponEntry(entry: string, weapon: string): boolean {
  const bare = entry.toLowerCase().replace(/^(?:dwa|dwie|trzy|cztery|para|komplet|zestaw)\s+/u, '');
  const w = weapon.toLowerCase();
  // "noży" and "noże" share the stem (the word without its last letter, at least three letters).
  const stem = w.slice(0, Math.max(3, w.length - 1));
  return bare.startsWith(w) || (w.length >= 4 && bare.split(/\s+/)[0]!.startsWith(stem));
}

/** How many lines of the story an item's description may read, and how many of them are the first ones that named it (the rest are the latest). */
const ITEM_LINES = 20;
const ITEM_LINES_FIRST = 6;

/** A thing in the pack that is not the archetype's starting gear: it came from the story or from the hero's own past, so its description is this story's, not one shared by every table. Weapons and elixirs keep the shared one. */
export function storyThing(ruleset: Ruleset, sheet: CharacterSheet, item: Pick<HeroItem, 'name' | 'kind'>): boolean {
  if (item.kind === 'weapon' || item.kind === 'potion') return false;
  const kit = ruleset.archetypes.find((a) => a.id === sheet.archetype)?.equipment ?? [];
  return !kit.some((k) => fold(itemStack(k).name) === fold(item.name));
}

/** Words that say nothing of a man or a woman ("Ktoś", "Głos zza drzwi", "Dziecko"), folded. */
const SEXLESS = /^(?:ktos|cos|glos|dziecko|osoba|postac|istota|stworzenie|cien|echo|tlum)$/;
/** Men's nouns that end like a woman's ("Mężczyzna", "Kierowca", "Zabójca"), folded; a woman's "-ica" ("Carica") is not one. */
const HE_IN_A = /^(?:mezczyzna|starosta|poeta|sedzia|hrabia|wojewoda|sluga|kaleka)$|(?<!i)ca$/;

/**
 * Whether the GM's label for someone not in the cast yet calls a man or a woman, by its first word in Polish: a word ending in a consonant or a man's adjective ("Barman", "Wysoki strażnik") is a man, one ending in "-a" ("Kobieta", "Wysoka", "Barmanka") a woman, save the men's nouns that end so too ("Mężczyzna w kurtce"); null when the label does not say. Their first lines are spoken before the scribe adds them to the cast with a voice of their own: a man in a jacket spoke in a woman's voice (16.12.2026).
 */
export function labelGender(label: string): 'male' | 'female' | null {
  const first = fold(label).match(/\p{L}+/u)?.[0];
  if (!first || SEXLESS.test(first)) return null;
  if (first === 'pani') return 'female';
  if (HE_IN_A.test(first)) return 'male';
  if (first.endsWith('a')) return 'female';
  if (/[yi]$/.test(first) || /[^aeiouy]$/.test(first)) return 'male';
  return null;
}

/** A thing the heroes' open main goal is about ("Jednostka priorytetowa" for "Dostarczyć jednostkę priorytetową do doków"): every longer word of its name, two at most, is in the goal in any form, so one shared word ("Kartka z adresem doków") is not enough. */
export function questItem(name: string, goals: readonly string[]): boolean {
  const words = thingWords(itemStack(name).name).filter((w) => w.length >= 4).length;
  return words > 0 && goals.some((g) => mentionsThing(g, name) >= Math.min(2, words));
}

/** A goal that hands a thing over: deliver, give, bring, return, sell ("Dostarczyć jednostkę…", "Oddaj list…"). */
const HAND_OVER = /^(?:dostarcz|przekaz|odda|zanies|donies|odnies|przynies|zwroc|wrecz|podrzuc|sprzeda)/;

/** What a reached goal took from the heroes: the thing it hands over ("Jednostka priorytetowa" for "Dostarczyć jednostkę priorytetową do doków"), whole, from whoever carried it. The books missed it when the unit was left in the warehouse (16.12.2026), and it stayed in the pack. */
export function deliveredThings(goal: string, carried: Partial<Record<'1' | '2', readonly string[]>>): { seat: '1' | '2'; name: string; count: number }[] {
  if (!HAND_OVER.test(fold(goal).trim())) return [];
  return (['1', '2'] as const).flatMap((seat) => (carried[seat] ?? []).filter((e) => questItem(e, [goal])).map((e) => ({ seat, name: itemStack(e).name, count: itemStack(e).count })));
}

@Injectable()
export class SessionService implements BeforeApplicationShutdown, OnApplicationBootstrap {
  private readonly log = new Logger(SessionService.name);
  private readonly cuesByDir = new Map<string, { available: ReadonlySet<string>; rules: readonly SoundCue[] }>();
  private readonly queues = new Map<string, Promise<unknown>>();
  /** Work that runs beside the queues (portraits, scene art): a restart waits for it too. */
  private readonly background = new Set<Promise<unknown>>();
  private readonly busy = new Map<string, number>();

  constructor(
    @InjectRepository(Campaign) private readonly campaigns: Repository<Campaign>,
    @InjectRepository(Seat) private readonly seats: Repository<Seat>,
    @InjectRepository(TranscriptEntry) private readonly transcript: Repository<TranscriptEntry>,
    @InjectRepository(JournalEntry) private readonly journal: Repository<JournalEntry>,
    @InjectRepository(NpcState) private readonly npcStates: Repository<NpcState>,
    @InjectRepository(GameEvent) private readonly gameEvents: Repository<GameEvent>,
    @InjectRepository(WorldPlace) private readonly worldPlaces: Repository<WorldPlace>,
    private readonly content: ContentService,
    private readonly bus: Broadcaster,
    private readonly itemArt: ItemArtService,
    private readonly portraitJobs: PortraitJobs,
    private readonly sceneJobs: SceneJobs,
    private readonly voice: VoiceClient,
  ) {
    this.itemArt.onReady((ids) => ids.forEach((id) => void this.broadcast(id)));
  }

  /** Runs jobs for one campaign strictly one after another (a player speaking while the GM narrates waits for their turn). */
  enqueue<T>(campaignId: string, job: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(campaignId) ?? Promise.resolve();
    this.busy.set(campaignId, (this.busy.get(campaignId) ?? 0) + 1);
    const run = prev.then(job, job).finally(() => {
      const left = (this.busy.get(campaignId) ?? 1) - 1;
      this.busy.set(campaignId, left);
      // The last state the phones got may have been sent mid-job (the creator's question goes out before it is read aloud), so they would keep showing a busy table; an idle table tells them once more.
      if (left === 0) void this.broadcast(campaignId);
    });
    this.queues.set(
      campaignId,
      run.catch(() => undefined),
    );
    return run;
  }

  /** Keeps a piece of background work in sight until it settles, so a restart does not cut it off. */
  track<T>(work: Promise<T>): Promise<T> {
    const held = work.catch(() => undefined);
    this.background.add(held);
    void held.finally(() => this.background.delete(held));
    return work;
  }

  /** The voice service embeds each world's pages once, a few seconds of CPU: done now rather than in the first turn, which would go without them. */
  onApplicationBootstrap(): void {
    for (const w of this.content.worlds()) void this.voice.wikiPrepare(wikiMatchPages(this.content.world(w.id).lore));
  }

  /** A restart (a deploy, a code change in dev) lets the tables finish what they are doing first: a turn or a hero half made is not lost. Bounded, so a hung model cannot hold the restart forever. */
  async beforeApplicationShutdown(): Promise<void> {
    shutdown.requested = true;
    const pending = () => [...this.busy].filter(([, n]) => n > 0).map(([id]) => this.queues.get(id));
    if (!pending().length && !this.background.size) return;
    this.log.log(`finishing ${pending().length} table(s) and ${this.background.size} other job(s) before shutdown`);
    const limit = new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), SHUTDOWN_GRACE_MS).unref());
    // Work leads to more work: a player's words still being transcribed queue a turn, a turn starts pictures. Wait until nothing is left.
    const all = (async () => {
      for (;;) {
        const left = [...pending(), ...this.background];
        if (!left.length) return 'done' as const;
        await Promise.all(left);
        // Let finished work leave the lists before looking again.
        await new Promise((r) => setTimeout(r, 20));
      }
    })();
    const done = await Promise.race([all, limit]);
    this.log.log(done === 'done' ? 'tables finished, shutting down' : `shutting down with work still running after ${SHUTDOWN_GRACE_MS / 1000}s`);
  }

  isBusy(campaignId: string): boolean {
    return (this.busy.get(campaignId) ?? 0) > 0;
  }

  async load(id: string): Promise<Loaded> {
    const campaign = await this.campaigns.findOne({ where: { id } });
    if (!campaign) throw new NotFoundException('campaign not found');
    const seats = await this.seats.find({ where: { campaignId: id }, order: { seatNo: 'ASC' } });
    // The people the GM brought into this story stand in its cast beside the pack's own.
    const l = { campaign, seats, bundle: castFor(this.content.bundle(campaign.packId), campaign) };
    if (!campaign.knownNames) await this.recallNames(l);
    // Heroes made before spells and side schools know their path's starting spells and side school; the sheet keeps them from the next save on.
    for (const s of seats) {
      const sheet = s.character?.sheet;
      const path = sheet && l.bundle.ruleset.archetypes.find((a) => a.id === sheet.archetype);
      if (!sheet || !path) continue;
      sheet.coins ??= path.coins;
      if (sheet.minorSchools) continue;
      sheet.minorSchools = path.minorSchools;
      sheet.spells = [...new Set([...(sheet.spells ?? []), ...path.spells])];
    }
    return l;
  }

  /** A story from before names were tracked: whatever was said at the table so far, the heroes heard. */
  private async recallNames(l: Loaded): Promise<void> {
    const [lines, notes] = await Promise.all([
      this.transcript.find({ where: { campaignId: l.campaign.id }, select: { text: true } }),
      this.journal.find({ where: { campaignId: l.campaign.id }, select: { text: true } }),
    ]);
    const text = [...lines, ...notes].map((x) => x.text).join('\n');
    l.campaign.knownNames = heardNames(l.bundle.campaign.npcs, {}, text);
    await this.campaigns.update(l.campaign.id, { knownNames: l.campaign.knownNames });
  }

  /** Names said in this text (by this speaker, when known) become known to the table. True when something new was heard (the screens then need the new names). */
  async hearNames(l: Loaded, text: string, speaker?: string): Promise<boolean> {
    const heard = heardNames(l.bundle.campaign.npcs, l.campaign.knownNames ?? {}, text, speaker);
    if (!Object.keys(heard).length) return false;
    l.campaign.knownNames = { ...(l.campaign.knownNames ?? {}), ...heard };
    await this.campaigns.update(l.campaign.id, { knownNames: l.campaign.knownNames });
    return true;
  }

  /** The redrawn picture of a place, if the story has changed it: the moment on screen while the heroes are there, else the lasting one. */
  sceneImage(l: Loaded, locationId: string): string | null {
    const art = l.campaign.sceneArt;
    if (art?.now?.location === locationId) return art.now.url;
    return art?.base?.[locationId] ?? null;
  }

  /** How the table calls this person now: the stranger label until a name is heard. */
  npcLabel(l: Loaded, npc: Npc): string {
    return nameLabel(npc, l.campaign.knownNames?.[npc.id]);
  }

  seat(l: Loaded, seatNo: number): Seat {
    const s = l.seats.find((x) => x.seatNo === seatNo);
    if (!s) throw new NotFoundException('seat not found');
    return s;
  }

  /** The bond question as this table hears it: heroes back together from the last story are not asked what binds them. */
  bondQuestion(l: Loaded): string {
    const heroes = l.seats.map((s) => s.character?.name).filter((n): n is string => !!n);
    return sequelBondQuestion(l.bundle.campaign.pack.bondQuestion, l.campaign.legacy ?? [], heroes);
  }

  heroName(l: Loaded, seatNo: SeatNo): string {
    return this.seat(l, seatNo).character?.name ?? this.seat(l, seatNo).playerName ?? `Gracz ${seatNo}`;
  }

  npcsPresent(l: Loaded): Npc[] {
    return l.campaign.npcsPresent.map((id) => this.content.npc(l.bundle, id)).filter((n): n is Npc => !!n);
  }

  /** Player actions (GAME_ACTION) since the last event of a type, or since the start when there is none; `last` is that event's payload. */
  async actionsSince(campaignId: string, type: string): Promise<{ count: number; found: boolean; last: Record<string, unknown> | null }> {
    const last = await this.gameEvents.findOne({ where: { campaignId, type }, order: { id: 'DESC' } });
    const rows = await this.gameEvents.find({ where: { campaignId, type: 'interpret', ...(last ? { id: MoreThan(last.id) } : {}) }, select: { id: true, payload: true } });
    return { count: rows.filter((r) => r.payload.kind === 'GAME_ACTION').length, found: !!last, last: last?.payload ?? null };
  }

  /** Has the voice service read the newest lines for the wiki pages they mean, while the turn does other work (the interpreter needs no wiki): the narration's context then finds them ready. */
  warmWiki(l: Loaded): void {
    void this.transcript
      .find({ where: { campaignId: l.campaign.id, channel: 'play' }, order: { id: 'DESC' }, take: WIKI_MEANT_LINES, select: { id: true, text: true } })
      .then((rows) => this.voice.wikiMatch(wikiMatchPages(l.bundle.world.lore), rows.reverse().map((r) => r.text), GM_WIKI_PAGES + GM_WIKI_MEANT))
      .catch((e: Error) => this.log.warn(`wiki warm-up failed: ${e.message}`));
  }

  /** `wiki: false` leaves out the pages meant by the last lines, for a prompt that has no wiki (the interpreter): it does not wait for the voice service. */
  async context(l: Loaded, opts: { wiki?: boolean } = {}): Promise<GameContext> {
    const [lastLines, lineCount, journal, milestones, states, chapter, places, deeds, told] = await Promise.all([
      this.transcript.find({ where: { campaignId: l.campaign.id, channel: 'play' }, order: { id: 'DESC' }, take: RECENT_LINES + RECENT_STEP - 1 }),
      this.transcript.count({ where: { campaignId: l.campaign.id, channel: 'play' } }),
      this.journal.find({ where: { campaignId: l.campaign.id, kind: Not(In(['chapter', 'milestone'])) }, order: { id: 'DESC' }, take: 10 }),
      this.journal.find({ where: { campaignId: l.campaign.id, kind: 'milestone' }, order: { id: 'DESC' }, take: MILESTONES }),
      this.npcStates.find({ where: { campaignId: l.campaign.id } }),
      this.actionsSince(l.campaign.id, 'chapter'),
      this.places(l),
      this.gameEvents.find({ where: { campaignId: l.campaign.id, type: 'deed' }, order: { id: 'DESC' }, take: DEEDS_READ }),
      this.transcript.find({ where: { campaignId: l.campaign.id, channel: 'play', speaker: Not(Like('seat:%')) }, order: { id: 'DESC' }, take: TICS_LINES, select: { id: true, text: true } }),
    ]);
    const recent = joinVoiced(lastLines.slice(0, recentShown(lineCount)).reverse());
    const you = this.addressed(l);
    const said = recent.slice(-WIKI_LINES).map((r) => r.text);
    // Room for the pages named and the ones meant: the voice service returns the best first, gmWiki drops those already named.
    const meant = opts.wiki === false ? [] : await this.voice.wikiMatch(wikiMatchPages(l.bundle.world.lore), said.slice(-WIKI_MEANT_LINES), GM_WIKI_PAGES + GM_WIKI_MEANT);
    return {
      bundle: l.bundle,
      sounds: this.placeSounds(l),
      tone: l.campaign.tone,
      chapterId: l.campaign.chapterId,
      location: this.here(l) ?? null,
      // A life the GM model wrote in this story, or the pack's, as it stands now (npc_states.bio).
      npcsPresent: this.npcsPresent(l).map((n) => {
        // The story's own copy first: what they carry changes as they pay and get paid (BioService.purses).
        const bio = states.find((s) => s.npcId === n.id)?.bio ?? n.bio;
        return bio ? { ...n, bio } : n;
      }),
      companions: (l.campaign.companions ?? []).filter((n) => l.campaign.npcsPresent.includes(n)),
      npcAttitudes: Object.fromEntries(states.map((s) => [s.npcId, { attitude: s.attitude, met: s.met, bonds: s.bonds ?? {} }])),
      heroes: l.seats.filter(inStory).map((s) => ({ seatNo: s.seatNo, sheet: s.character!.sheet, playerName: s.playerName })),
      bond: l.campaign.bond,
      summary: l.campaign.summary,
      knownNames: l.campaign.knownNames ?? {},
      journal: journal.reverse().map((j) => j.text),
      goals: tableGoals(l.campaign).filter((g) => !g.done).map(({ id, kind, text }) => ({ id, kind, text })),
      reached: tableGoals(l.campaign).filter((g) => g.done).map((g) => g.text),
      milestones: milestones.reverse().map((j) => j.text),
      // The lines read back as the hero heard them: a line about the hero in the third person ("Śruba sięga") left in the story is copied by the model in every answer after it.
      recent: recent.map((r) => ({ speakerName: r.speakerName, text: r.speaker === 'narrator' && you ? addressHero(r.text, you) : r.text })),
      encounter: l.campaign.encounter,
      threats: this.threats(l),
      legacy: l.campaign.legacy ?? [],
      date: today(l),
      clock: this.clock(l),
      standing: standingView(l.bundle.world.lore, l.campaign.standing ?? {}).map((f) => `${f.title}: ${f.label} (${f.value > 0 ? '+' : ''}${f.value})`),
      placeNotes: (l.campaign.locationId && l.campaign.placeNotes?.[l.campaign.locationId]) || [],
      placeHistory: placeHistory(l.campaign.placeLog ?? {}, l.campaign.locationId, (id) => l.bundle.campaign.locations.find((x) => x.id === id)?.name ?? null),
      chapterActions: chapter.count,
      places,
      factions: l.bundle.world.lore.filter((p) => p.kind === 'faction').map((p) => `${p.id} (${p.title})`),
      // The world's wiki for what is in play: where the story is, the heroes' peoples and what was just named.
      wiki: gmWiki(l, said, meant.map((m) => m.id)),
      tics: overusedTics(told.map((t) => t.text)),
      // The newest lines come first: a threat repeated in the last few turns.
      stalled: stalledThreat(told.slice(0, 15).map((t) => t.text)),
      stayedAt: Object.fromEntries(Object.entries(l.campaign.whereabouts ?? {}).flatMap(([npc, at]) => { const name = this.content.location(l.bundle, at)?.name; return name ? [[npc, name]] : []; })),
      deeds: rememberedDeeds(deeds.reverse().map((d) => d.payload as unknown as DeedRecord), l.campaign.locationId, l.campaign.npcsPresent ?? []),
    };
  }

  /** Places the heroes can go to now: every ordinary one, and a hidden one once they have been inside or stand next door to it (the well is entered from the square, not from the inn). */
  async places(l: Loaded): Promise<string[]> {
    const { locations } = l.bundle.campaign;
    const here = l.campaign.locationId ?? '';
    let been = new Set<string>();
    const madeUp = (l.campaign.places ?? []).some((p) => p.id === here);
    const moves = locations.some((x) => x.hidden) || madeUp ? await this.gameEvents.find({ where: { campaignId: l.campaign.id, type: 'move' }, select: { payload: true } }) : [];
    if (locations.some((x) => x.hidden)) been = new Set(moves.map((m) => String(m.payload.to)));
    const near = new Set(locations.find((x) => x.id === here)?.exits ?? []);
    // A place the story made up on the road (a town a day's walk away) is not on the adventure's map: from there only its neighbours are a step away, not the inn back in the village. The heroes' own steps make neighbours too: from the hall they once walked into the casino, the casino is next door (16.12.2026 they walked in again, and the question had only the corridor to offer).
    if (madeUp) {
      // Only where they went from here: where they came from may lie far off, as the story sometimes skips a whole walk in one sentence.
      for (const m of moves) if (m.payload.from === here) near.add(String(m.payload.to));
      return locations.filter((x) => x.id === here || near.has(x.id) || x.exits.includes(here)).map((x) => x.id);
    }
    return locations.filter((x) => !x.hidden || x.id === here || been.has(x.id) || near.has(x.id) || x.exits.includes(here)).map((x) => x.id);
  }

  /** The hero the narrator talks to as "ty": the acting seat's, or the only one in the story; null when two play and nobody acts (an opening, a recap). */
  addressed(l: Loaded, actor?: number): AddressedHero | null {
    const seats = l.seats.filter(inStory);
    const s = actor ? seats.find((x) => x.seatNo === actor) : seats.length === 1 ? seats[0] : undefined;
    const c = s?.character;
    return c ? { name: c.name, forms: c.sheet.nameForms, pronouns: c.sheet.profile?.pronouns } : null;
  }

  /** The heroes' place as it is now: the story's clock (morning after a night slept) stands over the place's own time of day. */
  here(l: Loaded): Location | undefined {
    const loc = this.content.location(l.bundle, l.campaign.locationId);
    const start = parseClock(l.bundle.campaign.pack.startTime);
    const hour = l.campaign.timeOfDay ?? (start === null ? null : periodOf(start));
    return loc && hour ? { ...loc, timeOfDay: hour } : loc;
  }

  /** The story's clock in minutes: its own reading, the usual hour of the time of day the story reached, or the hour the story starts at; null when none is known. */
  clockOf(l: Pick<Loaded, 'bundle' | 'campaign'>): number | null {
    if (l.campaign.clock !== null && l.campaign.clock !== undefined) return l.campaign.clock;
    if (l.campaign.timeOfDay) return HOUR_OF[l.campaign.timeOfDay] ?? null;
    return parseClock(l.bundle.campaign.pack.startTime);
  }

  /** The story's clock as the screens show it ("23:05"). */
  clock(l: Pick<Loaded, 'bundle' | 'campaign'>): string | null {
    const now = this.clockOf(l);
    return now === null ? null : clockLabel(now);
  }

  /** Creatures that may attack in the current location. */
  threats(l: Loaded): Enemy[] {
    const loc = this.content.location(l.bundle, l.campaign.locationId);
    return (loc?.threats ?? []).map((id) => l.bundle.world.bestiary.find((e) => e.id === id)).filter((e): e is Enemy => !!e);
  }

  encounterView(l: Loaded): EncounterView | null {
    const enc = l.campaign.encounter;
    if (!enc) return null;
    return {
      round: enc.round,
      acted: enc.acted,
      foes: enc.foes.map((f) => {
        const kind = l.bundle.world.bestiary.find((e) => e.id === f.enemyId);
        const person = personOfFoe(f.enemyId);
        return { uid: f.uid, name: f.name, portrait: person ? this.speakerInfo(l, person).portrait : this.content.assetUrl(l.bundle.world.dir, kind?.portrait), condition: f.gone ? 'wycofał się' : woundLabel(f.hp, f.hpMax), hpPct: Math.round((Math.max(0, f.hp) / f.hpMax) * 100), down: f.hp <= 0, gone: f.gone };
      }),
    };
  }

  /** Where the world's music, ambience and sound effects are served from. */
  audioBase(l: Loaded): string {
    return `/media/content/${relative(config.contentDir, l.bundle.world.dir)}/audio`;
  }

  /** Ambience and music the world has recordings for (audio/amb-*.ogg, audio/music-*.ogg), for places the story makes up; the title and fight music are not for places. */
  placeSounds(l: Loaded): { ambience: string[]; music: string[] } {
    const dir = join(l.bundle.world.dir, 'audio');
    const files = existsSync(dir) ? readdirSync(dir) : [];
    const of = (prefix: string) => files.filter((f) => f.startsWith(prefix) && f.endsWith('.ogg')).map((f) => f.slice(prefix.length, -4));
    return { ambience: [...new Set(['silence', ...of('amb-')])], music: of('music-').filter((m) => m !== 'title' && m !== 'combat') };
  }

  /**
   * The narration cues the world has sound files for (audio/sfx-<cue>.ogg) and the words that call them, read once per world. A world whose audio.yaml gives a cue its own words is heard by its pack (audioCueRules); otherwise the built-in Polish words of SOUND_CUES apply, as in Eryndor.
   */
  soundCues(l: Loaded): { available: ReadonlySet<string>; rules: readonly SoundCue[] } {
    const dir = join(l.bundle.world.dir, 'audio');
    let cues = this.cuesByDir.get(dir);
    if (!cues) {
      const files = existsSync(dir) ? readdirSync(dir) : [];
      let rules: readonly SoundCue[] = SOUND_CUES;
      try {
        const pack = loadAudioPack(l.bundle.world.dir);
        if (pack?.tracks.some((t) => t.cue && t.words?.length)) rules = audioCueRules(pack);
      } catch (e) {
        this.log.warn(`cue words of ${dir} not read (${(e as Error).message}), using the built-in ones`);
      }
      cues = { available: new Set(rules.map((c) => c.cue).filter((c) => files.includes(`sfx-${c}.ogg`))), rules };
      this.cuesByDir.set(dir, cues);
    }
    return cues;
  }

  /** Speaker id to display name and portrait (narrator, NPC ids, seat:N). */
  speakerInfo(l: Loaded, speaker: string): { name: string; portrait: string | null } {
    if (speaker === 'narrator') return { name: 'Narrator', portrait: null };
    if (speaker.startsWith(EXTRA_SPEAKER)) {
      // Someone who spoke before the scribe added them to the cast ("extra:Maya") has a face once they joined: a replay and the transcript show it (those here first, when two share the label).
      const label = fold(speaker.slice(EXTRA_SPEAKER.length));
      const present = new Set(l.campaign.npcsPresent ?? []);
      const joined = (l.campaign.extras ?? []).filter((e) => [e.name, e.stranger, ...e.aliases].some((x) => !!x && fold(x) === label)).sort((a, b) => Number(present.has(b.id)) - Number(present.has(a.id)))[0];
      return { name: speaker.slice(EXTRA_SPEAKER.length), portrait: (joined?.portrait && this.content.assetUrl(l.bundle.campaign.dir, joined.portrait)) || null };
    }
    if (speaker.startsWith('seat:')) {
      const seat = l.seats.find((s) => `seat:${s.seatNo}` === speaker);
      return { name: seat?.character?.name ?? seat?.playerName ?? speaker, portrait: seat?.character?.portrait ?? null };
    }
    const npc = this.content.npc(l.bundle, speaker);
    return npc ? { name: this.npcLabel(l, npc), portrait: this.content.assetUrl(l.bundle.campaign.dir, npc.portrait) } : { name: speaker, portrait: null };
  }

  /** The sound of the speaker's people laid over their voice, if their people has one. The narrator and the heroes sound as they are. */
  colorFor(l: Loaded, speaker: string): VoiceColor | undefined {
    const people = speaker.startsWith('seat:') ? l.seats.find((s) => `seat:${s.seatNo}` === speaker)?.character?.sheet.ancestry : l.bundle.campaign.npcs.find((n) => n.id === speaker)?.people;
    return people ? l.bundle.world.world.speech[people]?.color : undefined;
  }

  voiceFor(l: Loaded, speaker: string): VoiceSetting {
    const own = l.campaign.voices[speaker];
    if (own) return own;
    // Someone not in the cast yet still gets a voice of their own, the same each time, not the narrator's.
    if (speaker.startsWith(EXTRA_SPEAKER)) {
      const narrator = l.campaign.voices.narrator ?? defaultVoices(l.bundle).narrator;
      const men = ['piper:pl_PL-darkman-medium', 'piper:pl_PL-mc_speech-medium'];
      const women = ['piper:pl_PL-gosia-medium'];
      // A man by the label speaks in a man's voice, a woman in a woman's; one the label does not tell may get either.
      const sex = labelGender(speaker.slice(EXTRA_SPEAKER.length));
      const all = (sex === 'male' ? men : sex === 'female' ? women : [...men, ...women]).filter((v) => v !== narrator.voice);
      const pool = all.length ? all : sex === 'male' ? men : women;
      const h = [...speaker].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
      return { voice: pool[h % pool.length]!, speed: 1, pitch: (h % 5) - 2, exaggeration: 0.5 };
    }
    if (speaker.startsWith('seat:')) return this.heroStandIn(l, speaker);
    // Someone of the cast without a voice dealt for this story (they joined the pack after it began) speaks with the pack's own voice for them, never the narrator's.
    const defaults = defaultVoices(l.bundle);
    return defaults[speaker] ?? l.campaign.voices.narrator ?? defaults.narrator;
  }

  /** A hero's Piper voice until the player's own is cloned: by pronouns, never the narrator's, a little apart for each seat. */
  private heroStandIn(l: Loaded, speaker: string): VoiceSetting {
    const seat = l.seats.find((s) => `seat:${s.seatNo}` === speaker);
    const narrator = (l.campaign.voices.narrator ?? defaultVoices(l.bundle).narrator).voice;
    const she = seat?.character?.sheet.profile.pronouns === 'ona';
    const pool = (she ? ['piper:pl_PL-gosia-medium'] : ['piper:pl_PL-mc_speech-medium', 'piper:pl_PL-darkman-medium']).filter((v) => v !== narrator);
    const seatNo = seat?.seatNo ?? 1;
    return { voice: pool[(seatNo - 1) % pool.length] ?? 'piper:pl_PL-gosia-medium', speed: 1, pitch: seatNo % 2 ? 1 : -1, exaggeration: 0.5 };
  }

  /** The Piper voice, with its own style from the pack, that stands in for a speaker's clone when no clone can be made (no room on the GPU, the clone server is off). */
  fallbackVoice(l: Loaded, speaker: string): VoiceSetting {
    if (speaker.startsWith('seat:')) return this.heroStandIn(l, speaker);
    const defaults = defaultVoices(l.bundle);
    const own = defaults[speaker];
    return own?.voice.startsWith('piper:') ? own : { ...defaults.narrator, voice: l.bundle.world.world.narratorVoice };
  }

  hero(l: Loaded, seat: Seat): HeroView | null {
    const c = seat.character;
    if (!c) return null;
    const r = l.bundle.ruleset;
    const p = c.sheet.profile;
    return {
      id: c.id,
      seatNo: seat.seatNo,
      name: c.name,
      archetype: c.sheet.archetype,
      archetypeName: heroTitle(r.archetypes.find((a) => a.id === c.sheet.archetype), p.pronouns) ?? c.sheet.archetype,
      ancestry: c.sheet.ancestry,
      ancestryName: heroTitle(r.ancestries.find((a) => a.id === c.sheet.ancestry), p.pronouns) ?? c.sheet.ancestry,
      portrait: c.portrait,
      portraitPending: c.portraitPending,
      sheet: c.sheet,
      condition: heroCondition(c.sheet),
      xpToNext: xpToNext(c.sheet),
      levelProgress: levelProgress(c.sheet),
      potions: potionCount(c.sheet),
      healerUses: c.sheet.abilities.some((a) => a.id === HEALER_ABILITY) ? healerUsesLeft(c.sheet) : null,
      offensiveMagic: c.sheet.schools.some((s) => isOffensiveSchool(r, s)),
      profile: { concept: p.concept, backstory: p.backstory, appearance: p.appearance, personality: p.personality, fear: p.fear, goal: p.goal, pronouns: p.pronouns },
      items: this.items(l, c.sheet),
      points: c.sheet.points ?? 0,
      upgrades: upgrades(r, c.sheet),
      spells: knownSpells(r, c.sheet).map((s) => spellView(r, s)),
      spellBook: learnableSpells(r, c.sheet).map((s) => spellView(r, s)),
    };
  }

  private items(l: Loaded, sheet: CharacterSheet): HeroItem[] {
    const art = (name: string) => this.itemArt.url(l.campaign.id, l.bundle.ruleset.id, name, l.bundle.world.world.summary, l.bundle.world.world.gm.itemStyle);
    const weapons: HeroItem[] = sheet.weapons.map((w) => ({ name: w.name, kind: 'weapon', detail: `${w.damage}${w.ranged ? ', z dystansu' : ''}`, image: art(w.name) }));
    // One row per kind of thing with how many the hero carries next to it ("Bukłak z wodą ×3"), and the picture shows one of them.
    const potions = l.bundle.ruleset.terms.potionsGen.toLowerCase();
    const gear: HeroItem[] = sheet.equipment
      .map(itemStack)
      .filter(({ name }) => !sheet.weapons.some((w) => isWeaponEntry(name, w.name)) && !name.toLowerCase().includes(potions))
      // A thing whose state the story changed shows it, and its picture is painted anew for that state (the crate opened, the bottle with a chip inside, 16.12.2026).
      .map(({ name, count }) => {
        const state = sheet.states?.[name];
        return { name, kind: ARMOR_RE.test(name) ? 'armor' : 'gear', detail: [count > 1 ? `×${count}` : '', state ?? ''].filter(Boolean).join(', ') || null, image: art(state ? `${name} (${state})` : name) };
      });
    const r = l.bundle.ruleset;
    // Elixirs from the ruleset's list; a ruleset without one still counts the plain healing potions.
    const bottles: HeroItem[] = r.elixirs.length
      ? carriedElixirs(r, sheet).map(({ elixir, count }) => ({ name: elixir.name, kind: 'potion', detail: `×${count}`, image: art(elixir.name), about: elixir.effect }))
      : potionCount(sheet)
        ? [{ name: r.terms.potionTitle, kind: 'potion', detail: `×${potionCount(sheet)}`, image: art(r.terms.potionTitle) }]
        : [];
    // Descriptions written earlier for any table come along; elixirs carry their effect from the ruleset. A thing from the story has its own, written for this table.
    const described = [...weapons, ...gear, ...bottles].map((i) => (i.about ? i : { ...i, about: (storyThing(r, sheet, i) ? this.itemArt.knownStoryAbout(l.campaign.id, i.name) : this.itemArt.knownAbout(r.id, i.name)) ?? undefined }));
    // What the heroes' main goal is about stands out in the pack; an elixir never is the goal itself.
    const aims = tableGoals(l.campaign).filter((g) => !g.done && g.kind === 'main').map((g) => g.text);
    return described.map((i) => (i.kind !== 'potion' && questItem(i.name, aims) ? { ...i, quest: true } : i));
  }

  /** What the story said about a thing a hero carries: how it came into the pack (the books' quotes) and the lines that name it, the first few and the latest. */
  private async itemStory(l: Loaded, seatNo: SeatNo, sheet: CharacterSheet, item: HeroItem, kind: string): Promise<ItemStory> {
    const got = (await this.gameEvents.find({ where: { campaignId: l.campaign.id, type: 'item' }, order: { id: 'ASC' } })).filter((e) => Number(e.payload.seatNo) === seatNo && mentionsThing(String(e.payload.name), item.name) > 0);
    const origin = got.map((e) => String(e.payload.evidence ?? '')).filter(Boolean);
    const turns = new Set(got.map((e) => e.turnId).filter((t): t is string => !!t));
    // Each line that names it comes with the one before: who held it out is often said there ("Ines sięga do kieszeni…", then "…podaje kartkę Śrubie").
    const all = await this.transcript.find({ where: { campaignId: l.campaign.id, channel: 'play' }, order: { id: 'ASC' } });
    const hit = all.map((t) => (t.turnId && turns.has(t.turnId)) || mentionsThing(t.text, item.name) > 0);
    const said = all.filter((_, i) => hit[i] || hit[i + 1]);
    const picked = said.length > ITEM_LINES ? [...said.slice(0, ITEM_LINES_FIRST), ...said.slice(-(ITEM_LINES - ITEM_LINES_FIRST))] : said;
    const p = sheet.profile;
    return { item: item.name, kind, mechanics: item.detail, hero: { name: sheet.name, concept: p.concept, backstory: p.backstory }, origin, lines: picked.map((t) => `${t.speakerName}: ${t.text}`), worldSummary: l.bundle.world.world.summary };
  }

  /** The story spoke of things the heroes carry: their descriptions are written anew next time (the reader that showed a container number now says so). */
  async storyMentioned(l: Loaded, text: string): Promise<void> {
    const r = l.bundle.ruleset;
    const named = l.seats.flatMap((s) => (s.character ? this.items(l, s.character.sheet).filter((i) => storyThing(r, s.character!.sheet, i) && mentionsThing(text, i.name) > 0).map((i) => i.name) : []));
    if (named.length && (await this.itemArt.forgetStory(l.campaign.id, named))) this.log.log(`item descriptions to rewrite: ${named.join(', ')}`);
  }

  /** A few words on one item in a hero's pack, written by the GM model the first time anyone asks. */
  async itemAbout(campaignId: string, seatNo: SeatNo, name: string): Promise<{ about: string }> {
    const l = await this.load(campaignId);
    const sheet = this.seat(l, seatNo).character?.sheet;
    const item = sheet ? this.items(l, sheet).find((i) => i.name === name) : undefined;
    if (!item) throw new NotFoundException('Bohater nie ma takiego przedmiotu.');
    if (item.about) return { about: item.about };
    const kind = { weapon: 'broń', armor: 'pancerz', potion: l.bundle.ruleset.terms.elixir, gear: 'wyposażenie' }[item.kind];
    if (storyThing(l.bundle.ruleset, sheet!, item)) return { about: await this.itemArt.storyAbout(campaignId, await this.itemStory(l, seatNo, sheet!, item, kind)) };
    return { about: await this.itemArt.about(l.bundle.ruleset.id, item.name, kind, item.detail, l.bundle.world.world.summary) };
  }

  /** True after a break: the story has been quiet for a while and nobody has been reminded since the last words. */
  async recapDue(id: string): Promise<boolean> {
    const [lastLine, lastRecap] = await Promise.all([
      this.transcript.findOne({ where: { campaignId: id, channel: 'play' }, order: { id: 'DESC' } }),
      this.gameEvents.findOne({ where: { campaignId: id, type: 'recap' }, order: { id: 'DESC' } }),
    ]);
    if (!lastLine || Date.now() - lastLine.createdAt.getTime() < RECAP_AFTER_MS) return false;
    return !lastRecap || lastRecap.createdAt < lastLine.createdAt;
  }

  /** The drawn map with the places the heroes know: where they have been (the start, every move) and the roads out of there. */
  /** The great map of the world under fog: the places where this story and the stories before it (the chronicle of sequels) happened, and nothing else. */
  worldMapView(l: Loaded): WorldMapView | null {
    const here = l.bundle.campaign.pack.worldPlace ?? null;
    return this.worldMap(l.bundle.world, new Set([here, ...this.legacyPlaces(l.campaign)].filter((p): p is string => !!p)), here);
  }

  /** The great map of a world as a reader who has been to every story of it may see it: the places of all its campaigns, played or finished (the home screen's wiki). */
  async worldMapOfAll(world: LoadedWorld): Promise<WorldMapView | null> {
    const all = await this.campaigns.find({ select: { id: true, packId: true, legacy: true } });
    const visited = new Set<string>();
    for (const c of all) {
      const bundle = this.packOf(c.packId);
      if (bundle?.world.world.id !== world.world.id) continue;
      for (const p of [bundle.campaign.pack.worldPlace, ...this.legacyPlaces(c)]) if (p) visited.add(p);
    }
    return this.worldMap(world, visited, null);
  }

  /** From a finished story to each other story of its world on the great map: days on the road and the regions crossed. */
  private journeys(l: Loaded): CampaignState['journeys'] {
    const map = l.bundle.world.world.map;
    const from = l.bundle.campaign.pack.worldPlace;
    if (!map || !from) return {};
    const name = (id: string) => map.regions.find((r) => r.id === id)?.name ?? id;
    const out: CampaignState['journeys'] = {};
    for (const pack of this.content.packs()) {
      const to = pack.worldId === l.bundle.world.world.id ? this.packOf(pack.id)?.campaign.pack.worldPlace : null;
      const road = to && to !== from ? journey(map, from, to) : null;
      if (road) out[pack.id] = { days: road.days, via: road.regions.map(name) };
    }
    return out;
  }

  packOf(packId: string): PackBundle | null {
    try {
      return this.content.bundle(packId);
    } catch {
      // A pack removed from the library since: its place is simply forgotten.
      return null;
    }
  }

  /** Places of the stories these heroes lived before. */
  private legacyPlaces(c: Pick<Campaign, 'legacy'>): string[] {
    return (c.legacy ?? []).map((e) => (e.packId ? this.packOf(e.packId)?.campaign.pack.worldPlace : null)).filter((p): p is string => !!p);
  }

  private worldMap(world: LoadedWorld, visited: Set<string>, here: string | null): WorldMapView | null {
    const map = world.world.map;
    if (!map) return null;
    const places = map.places.filter((p) => visited.has(p.id)).map((p) => ({ id: p.id, name: p.name, region: p.region, x: p.x, y: p.y, about: p.about, current: p.id === here }));
    const regions = new Set(places.map((p) => p.region));
    const url = (file: string) => this.content.assetUrl(world.dir, file)!;
    const t = map.tiles;
    return {
      width: map.width,
      height: map.height,
      levels: map.levels.map((v) => ({ url: url(v.file), width: v.width })),
      tiles: t ? { cols: t.cols, rows: t.rows, urls: Array.from({ length: t.rows }, (_, row) => Array.from({ length: t.cols }, (_, col) => url(t.pattern.replace('{row}', String(row)).replace('{col}', String(col))))) } : null,
      regions: map.regions.filter((r) => regions.has(r.id)),
      places,
    };
  }

  /** The map of the area as the heroes know it. A drawn map shows its pins, and places found during play get theirs beside the place they were found from; an adventure without a drawing gets a schematic of its places and roads, laid out from the start and fitted to the frame. */
  private mapView(l: Loaded, movedTo: string[], kept: readonly WorldPlace[]): MapView | null {
    const { pack, dir, locations } = l.bundle.campaign;
    if (l.campaign.phase !== 'playing' || !locations.length) return null;
    const image = this.content.assetUrl(dir, pack.map);
    const notes = l.campaign.placeNotes ?? {};
    const log = l.campaign.placeLog ?? {};
    const byId = new Map(locations.map((x) => [x.id, x]));
    const keptOf = (id: string) => kept.find((k) => k.key === placeKey(byId.get(id)?.name ?? ''));
    // A place an earlier story found here is remembered: the heroes know it as if they had been there.
    const remembered = new Set(locations.filter((x) => x.id.startsWith('p-') && keptOf(x.id)?.found && keptOf(x.id)!.campaignId !== l.campaign.id).map((x) => x.id));
    const been = new Set([pack.startLocation, ...movedTo]);
    const known = knownPlaces(placePins(image ? locations : locations.map(({ pin: _, ...x }) => x), pack.startLocation), [...been, ...remembered], l.campaign.locationId);
    const places = (image ? known : fitSchematic(known)).map((p) => ({
      ...p,
      visited: p.visited && (been.has(p.id) || p.current),
      remembered: remembered.has(p.id) && !been.has(p.id) && !p.current,
      story: !!keptOf(p.id)?.lore,
      about: p.visited ? (byId.get(p.id)?.description ?? '') : '',
      notes: p.visited ? (notes[p.id] ?? []) : [],
      history: p.visited ? (log[p.id] ?? []) : [],
    }));
    return { image, places };
  }

  /** The kept story of a place for the wiki, if one has been written. */
  async placeStory(l: Loaded, name: string): Promise<string | null> {
    return (await this.worldPlaces.findOne({ where: { ...areaOf(l.bundle), key: placeKey(name) } }))?.lore ?? null;
  }

  async state(id: string): Promise<CampaignState> {
    const l = await this.load(id);
    const { campaign, bundle } = l;
    const [transcript, journal, states, moves, kept, sequel] = await Promise.all([
      this.transcript.find({ where: { campaignId: id, channel: In(['play', 'system', 'recap']) }, order: { id: 'DESC' }, take: 40 }),
      this.journal.find({ where: { campaignId: id }, order: { createdAt: 'ASC', id: 'ASC' } }),
      this.npcStates.find({ where: { campaignId: id } }),
      this.gameEvents.find({ where: { campaignId: id, type: 'move' }, select: { payload: true } }),
      this.worldPlaces.find({ where: areaOf(bundle) }),
      campaign.completedAt ? this.campaigns.findOne({ where: { sequelOf: id }, select: { id: true } }) : Promise.resolve(null),
    ]);
    const stateOf = new Map(states.map((s) => [s.npcId, s]));
    const painting = this.portraitJobs.painting(campaign.id);
    const loc = this.here(l);
    const chapter = bundle.campaign.pack.chapters.find((c) => c.id === campaign.chapterId) ?? null;
    const seats: SeatView[] = l.seats.map((s) => ({
      seatNo: s.seatNo,
      playerName: s.playerName,
      connected: this.bus.isPresent(id, s.seatNo),
      away: s.away,
      creator: s.creator ? creatorView(bundle, this.content, s.creator) : null,
      hero: this.hero(l, s),
    }));
    const speakers = [
      { id: 'narrator', name: 'Narrator', portrait: null },
      ...bundle.campaign.npcs.map((n) => ({ id: n.id, name: this.npcLabel(l, n), portrait: this.content.assetUrl(bundle.campaign.dir, n.portrait) })),
    ];
    return {
      id,
      packId: campaign.packId,
      rulesetId: bundle.ruleset.id,
      worldId: bundle.world.world.id,
      worldName: bundle.world.world.name,
      worldTitle: bundle.world.world.title,
      terms: tableTerms(bundle.ruleset),
      journeys: campaign.completedAt ? this.journeys(l) : {},
      date: today(l),
      clock: this.clock(l),
      standing: standingView(bundle.world.lore, campaign.standing ?? {}),
      title: bundle.campaign.pack.title,
      tagline: bundle.campaign.pack.tagline,
      cover: this.content.assetUrl(bundle.campaign.dir, bundle.campaign.pack.cover),
      phase: campaign.phase,
      tone: campaign.tone,
      chapter: chapter ? { id: chapter.id, title: chapter.title } : null,
      location: loc
        ? { id: loc.id, name: loc.name, image: this.sceneImage(l, loc.id) ?? this.content.assetUrl(bundle.campaign.dir, loc.image), mood: loc.mood, ambience: loc.ambience, music: campaign.encounter ? 'combat' : loc.music, timeOfDay: loc.timeOfDay, weather: loc.weather, changes: campaign.placeNotes?.[loc.id] ?? [], imagePending: this.sceneJobs.painting(campaign.id).has(loc.id) }
        : null,
      map: this.mapView(l, moves.map((m) => (m.payload as { to?: string }).to ?? '').filter(Boolean), kept),
      worldMap: this.worldMapView(l),
      npcsPresent: campaign.npcsPresent,
      companions: (campaign.companions ?? []).filter((n) => campaign.npcsPresent.includes(n)),
      npcs: bundle.campaign.npcs.map((n) => ({
        id: n.id,
        name: this.npcLabel(l, n),
        nameLines: nameLines(n, campaign.knownNames?.[n.id]),
        role: n.role,
        caption: portraitCaption(n.role),
        portrait: this.content.assetUrl(bundle.campaign.dir, n.portrait),
        portraitPending: painting.has(n.id),
        attitude: stateOf.get(n.id)?.attitude ?? n.attitude,
        bonds: stateOf.get(n.id)?.bonds ?? {},
        met: stateOf.get(n.id)?.met ?? false,
        stayedAt: campaign.whereabouts?.[n.id] ? (this.content.location(bundle, campaign.whereabouts[n.id]!)?.name ?? null) : null,
        group: n.id.startsWith('x-') && crowdLabel(n.stranger ?? n.name),
      })),
      seats,
      bondQuestion: this.bondQuestion(l),
      bond: campaign.bond,
      voices: { ...defaultVoices(bundle), ...campaign.voices },
      speakers,
      suggestions: campaign.suggestions,
      journal: journal.map((j) => ({ id: Number(j.id), seat: j.seat, kind: j.kind, text: j.text, createdAt: j.createdAt.toISOString() })),
      // Open goals first, the main ones before the side ones; then the reached ones, newest first.
      goals: tableGoals(campaign).sort((a, b) => Number(a.done) - Number(b.done) || (a.done ? (b.doneAt ?? '').localeCompare(a.doneAt ?? '') : Number(a.kind === 'side') - Number(b.kind === 'side') || a.id - b.id)),
      transcript: transcript.reverse().map((t) => this.line(l, t)),
      busy: this.isBusy(id),
      publicOrigin: config.publicOrigin,
      liveClones: config.liveClones,
      audioBase: this.audioBase(l),
      encounter: this.encounterView(l),
      // A finished story needs no reminder: the end card is what the table sees.
      recapDue: campaign.phase === 'playing' && !campaign.completedAt && (await this.recapDue(id)),
      finale: campaign.finale ? { epilogue: campaign.finale.epilogue, fates: campaign.finale.fates } : null,
      lastChapter: campaign.phase === 'playing' && !campaign.completedAt && bundle.campaign.pack.chapters.at(-1)?.id === campaign.chapterId,
      legacy: campaign.legacy ?? [],
      sequelId: sequel?.id ?? null,
      lingering: campaign.lingering,
    };
  }

  line(l: Loaded, t: TranscriptEntry): TranscriptLine {
    return {
      id: Number(t.id),
      turnId: t.turnId,
      seq: t.seq,
      speaker: t.speaker,
      speakerName: t.speakerName,
      portrait: this.speakerInfo(l, t.speaker).portrait,
      text: t.text,
      audioUrl: t.audioUrl,
      createdAt: t.createdAt.toISOString(),
    };
  }

  async broadcast(id: string): Promise<void> {
    try {
      this.bus.toCampaign(id, 'state', await this.state(id));
    } catch (e) {
      this.log.error(`broadcast failed: ${(e as Error).message}`);
    }
  }

  async summaries(): Promise<CampaignSummary[]> {
    const all = await this.campaigns.find({ order: { updatedAt: 'DESC' }, take: 50 });
    const seats = all.length ? await this.seats.find({ where: { campaignId: In(all.map((c) => c.id)) }, order: { seatNo: 'ASC' } }) : [];
    return all.flatMap((c) => {
      let bundle: PackBundle;
      try {
        bundle = this.content.bundle(c.packId);
      } catch {
        return [];
      }
      return [
        {
          id: c.id,
          packId: c.packId,
          worldId: bundle.world.world.id,
          completed: !!c.completedAt,
          sequelId: all.find((x) => x.sequelOf === c.id)?.id ?? null,
          title: bundle.campaign.pack.title,
          phase: c.phase,
          cover: this.content.assetUrl(bundle.campaign.dir, bundle.campaign.pack.cover),
          heroes: seats.filter((s) => s.campaignId === c.id && s.character).map((s) => ({ name: s.character!.name, portrait: s.character!.portrait })),
          updatedAt: c.updatedAt.toISOString(),
        },
      ];
    });
  }
}

export function defaultVoices(bundle: PackBundle): Record<string, VoiceSetting> {
  const out: Record<string, VoiceSetting> = { narrator: { voice: bundle.world.world.narratorVoice, speed: 1, pitch: 0, exaggeration: 0.5 } };
  for (const n of bundle.campaign.npcs) out[n.id] = { voice: n.voice, speed: n.voiceStyle.speed, pitch: n.voiceStyle.pitch, exaggeration: n.voiceStyle.exaggeration };
  return out;
}

export type { Character };

/** The ruleset's words the screens show. */
function tableTerms(r: Ruleset): TableTerms {
  const t = r.terms;
  return { currency: t.currency, magicTitle: t.magicTitle, strainShort: t.strainShort, strainShortGen: t.strainShortGen, spell: t.spell, spellGen: t.spellGen, spellPlural: t.spellPlural, spellsGen: t.spellsGen, cast: t.cast, tiers: t.tiers, potionInstr: t.potionInstr, healerInstr: t.healerInstr, healerLabel: t.healerLabel, spellHint: t.spellHint, strain: t.strain, elixir: t.elixir, potionShort: t.potionShort, school: t.school, schoolGen: t.schoolGen };
}
