import { BeforeApplicationShutdown, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThan, Not, Repository } from 'typeorm';
import { ATTRIBUTE_KEYS, OFFENSIVE_SCHOOLS, purchaseBlocked, purchaseCost, heardNames, nameLabel, nameLines, roleCaption, healerUsesLeft, heroCondition, knownPlaces, placeHistory, standingLabel, EXTRA_SPEAKER, gameDate, type VoiceColor, storyDay, journey, type GameDate, type LoreEntry, type StandingView, potionCount, woundLabel, xpToNext, levelProgress, type CampaignState, type CampaignSummary, type CharacterSheet, type LoadedWorld, type EncounterView, type Enemy, type HeroItem, type HeroUpgrade, type HeroSpell, type HeroView, type Spell, learnableSpells, knownSpells, carriedElixirs, type MapView, type WorldMapView, type Npc, type Purchase, type Ruleset, type SeatNo, type SeatView, type TranscriptLine, type VoiceSetting } from '@mythkeeper/engine';
import { withExtras, withPlaces } from './cast';
import { ContentService, PackBundle } from '../content/content.service';
import { Campaign, Character, GameEvent, JournalEntry, NpcState, Seat, TranscriptEntry } from '../entities';
import { relative } from 'node:path';
import { config } from '../config';
import type { GameContext } from '../llm/prompts';
import { Broadcaster } from './broadcaster.service';
import { ItemArtService } from './item-art.service';
import { gmWiki } from './wiki-gm';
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

export function inStory(s: Seat): boolean {
  return !!s.character && s.creator?.ready !== false;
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

const RECENT_LINES = 12;
/** Milestones in the GM's context: the whole spine of a long campaign, a line each. */
const MILESTONES = 16;

/** Loads campaigns, builds the model context and the client state, and serialises work per campaign. */
/** After this long without a word, opening the table brings "Previously in...". */
export const RECAP_AFTER_MS = 30 * 60 * 1000;

/** How long a restart waits for the tables to finish their current work. */
const SHUTDOWN_GRACE_MS = 120_000;

@Injectable()
export class SessionService implements BeforeApplicationShutdown {
  private readonly log = new Logger(SessionService.name);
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
    private readonly content: ContentService,
    private readonly bus: Broadcaster,
    private readonly itemArt: ItemArtService,
  ) {
    this.itemArt.onReady((ids) => ids.forEach((id) => void this.broadcast(id)));
  }

  /** Runs jobs for one campaign strictly one after another (a player speaking while the GM narrates waits for their turn). */
  enqueue<T>(campaignId: string, job: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(campaignId) ?? Promise.resolve();
    this.busy.set(campaignId, (this.busy.get(campaignId) ?? 0) + 1);
    const run = prev.then(job, job).finally(() => {
      this.busy.set(campaignId, (this.busy.get(campaignId) ?? 1) - 1);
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

  /** A restart (a deploy, a code change in dev) lets the tables finish what they are doing first: a turn or a hero half made is not lost. Bounded, so a hung model cannot hold the restart forever. */
  async beforeApplicationShutdown(): Promise<void> {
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
    const l = { campaign, seats, bundle: withPlaces(withExtras(this.content.bundle(campaign.packId), campaign.extras), campaign.places) };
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

  async context(l: Loaded): Promise<GameContext> {
    const [recent, journal, milestones, states, chapter, places] = await Promise.all([
      this.transcript.find({ where: { campaignId: l.campaign.id, channel: 'play' }, order: { id: 'DESC' }, take: RECENT_LINES }),
      this.journal.find({ where: { campaignId: l.campaign.id, kind: Not(In(['chapter', 'milestone'])) }, order: { id: 'DESC' }, take: 10 }),
      this.journal.find({ where: { campaignId: l.campaign.id, kind: 'milestone' }, order: { id: 'DESC' }, take: MILESTONES }),
      this.npcStates.find({ where: { campaignId: l.campaign.id } }),
      this.actionsSince(l.campaign.id, 'chapter'),
      this.places(l),
    ]);
    return {
      bundle: l.bundle,
      tone: l.campaign.tone,
      chapterId: l.campaign.chapterId,
      location: this.content.location(l.bundle, l.campaign.locationId) ?? null,
      npcsPresent: this.npcsPresent(l),
      npcAttitudes: Object.fromEntries(states.map((s) => [s.npcId, { attitude: s.attitude, met: s.met }])),
      heroes: l.seats.filter(inStory).map((s) => ({ seatNo: s.seatNo, sheet: s.character!.sheet, playerName: s.playerName })),
      bond: l.campaign.bond,
      summary: l.campaign.summary,
      knownNames: l.campaign.knownNames ?? {},
      journal: journal.reverse().map((j) => j.text),
      goals: (l.campaign.goals ?? []).filter((g) => !g.done).map(({ id, kind, text }) => ({ id, kind, text })),
      milestones: milestones.reverse().map((j) => j.text),
      recent: recent.reverse().map((r) => ({ speakerName: r.speakerName, text: r.text })),
      encounter: l.campaign.encounter,
      threats: this.threats(l),
      legacy: l.campaign.legacy ?? [],
      date: today(l),
      standing: standingView(l.bundle.world.lore, l.campaign.standing ?? {}).map((f) => `${f.title}: ${f.label} (${f.value > 0 ? '+' : ''}${f.value})`),
      placeNotes: (l.campaign.locationId && l.campaign.placeNotes?.[l.campaign.locationId]) || [],
      placeHistory: placeHistory(l.campaign.placeLog ?? {}, l.campaign.locationId, (id) => l.bundle.campaign.locations.find((x) => x.id === id)?.name ?? null),
      chapterActions: chapter.count,
      places,
      factions: l.bundle.world.lore.filter((p) => p.kind === 'faction').map((p) => `${p.id} (${p.title})`),
      // The world's wiki for what is in play: where the story is, the heroes' peoples and what was just named.
      wiki: gmWiki(l, recent.map((r) => r.text)),
    };
  }

  /** Places the heroes can go to now: every ordinary one, and a hidden one once they have been inside or stand next door to it (the well is entered from the square, not from the inn). */
  async places(l: Loaded): Promise<string[]> {
    const { locations } = l.bundle.campaign;
    const here = l.campaign.locationId ?? '';
    let been = new Set<string>();
    if (locations.some((x) => x.hidden)) {
      const moves = await this.gameEvents.find({ where: { campaignId: l.campaign.id, type: 'move' }, select: { payload: true } });
      been = new Set(moves.map((m) => String(m.payload.to)));
    }
    const near = new Set(locations.find((x) => x.id === here)?.exits ?? []);
    return locations.filter((x) => !x.hidden || x.id === here || been.has(x.id) || near.has(x.id) || x.exits.includes(here)).map((x) => x.id);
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
        return { uid: f.uid, name: f.name, portrait: this.content.assetUrl(l.bundle.world.dir, kind?.portrait), condition: f.gone ? 'wycofał się' : woundLabel(f.hp, f.hpMax), hpPct: Math.round((Math.max(0, f.hp) / f.hpMax) * 100), down: f.hp <= 0, gone: f.gone };
      }),
    };
  }

  /** Speaker id to display name and portrait (narrator, NPC ids, seat:N). */
  speakerInfo(l: Loaded, speaker: string): { name: string; portrait: string | null } {
    if (speaker === 'narrator') return { name: 'Narrator', portrait: null };
    if (speaker.startsWith(EXTRA_SPEAKER)) return { name: speaker.slice(EXTRA_SPEAKER.length), portrait: null };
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
      const pool = ['piper:pl_PL-darkman-medium', 'piper:pl_PL-mc_speech-medium', 'piper:pl_PL-gosia-medium'].filter((v) => v !== narrator.voice);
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
      archetypeName: r.archetypes.find((a) => a.id === c.sheet.archetype)?.name ?? c.sheet.archetype,
      ancestry: c.sheet.ancestry,
      ancestryName: r.ancestries.find((a) => a.id === c.sheet.ancestry)?.name ?? c.sheet.ancestry,
      portrait: c.portrait,
      portraitPending: c.portraitPending,
      sheet: c.sheet,
      condition: heroCondition(c.sheet),
      xpToNext: xpToNext(c.sheet),
      levelProgress: levelProgress(c.sheet),
      potions: potionCount(c.sheet),
      healerUses: c.sheet.abilities.some((a) => a.id === 'rece-uzdrowiciela') ? healerUsesLeft(c.sheet) : null,
      offensiveMagic: c.sheet.schools.some((s) => s in OFFENSIVE_SCHOOLS),
      profile: { concept: p.concept, backstory: p.backstory, appearance: p.appearance, personality: p.personality, fear: p.fear, goal: p.goal, pronouns: p.pronouns },
      items: this.items(l, c.sheet),
      points: c.sheet.points ?? 0,
      upgrades: upgrades(r, c.sheet),
      spells: knownSpells(r, c.sheet).map((s) => spellView(r, s)),
      spellBook: learnableSpells(r, c.sheet).map((s) => spellView(r, s)),
    };
  }

  private items(l: Loaded, sheet: CharacterSheet): HeroItem[] {
    const art = (name: string) => this.itemArt.url(l.campaign.id, l.bundle.ruleset.id, name, l.bundle.world.world.summary);
    const weapons: HeroItem[] = sheet.weapons.map((w) => ({ name: w.name, kind: 'weapon', detail: `${w.damage}${w.ranged ? ', z dystansu' : ''}`, image: art(w.name) }));
    const gear: HeroItem[] = sheet.equipment
      .filter((e) => !sheet.weapons.some((w) => e.startsWith(w.name)) && !/mikstur/i.test(e))
      .map((e) => ({ name: e, kind: ARMOR_RE.test(e) ? 'armor' : 'gear', detail: null, image: art(e) }));
    const r = l.bundle.ruleset;
    // Elixirs from the ruleset's list; a ruleset without one still counts the plain healing potions.
    const bottles: HeroItem[] = r.elixirs.length
      ? carriedElixirs(r, sheet).map(({ elixir, count }) => ({ name: elixir.name, kind: 'potion', detail: `×${count}`, image: art(elixir.name), about: elixir.effect }))
      : potionCount(sheet)
        ? [{ name: 'Mikstura lecznicza', kind: 'potion', detail: `×${potionCount(sheet)}`, image: art('Mikstura lecznicza') }]
        : [];
    // Descriptions written earlier for any table come along; elixirs carry their effect from the ruleset.
    return [...weapons, ...gear, ...bottles].map((i) => (i.about ? i : { ...i, about: this.itemArt.knownAbout(r.id, i.name) ?? undefined }));
  }

  /** A few words on one item in a hero's pack, written by the GM model the first time anyone asks. */
  async itemAbout(campaignId: string, seatNo: SeatNo, name: string): Promise<{ about: string }> {
    const l = await this.load(campaignId);
    const sheet = this.seat(l, seatNo).character?.sheet;
    const item = sheet ? this.items(l, sheet).find((i) => i.name === name) : undefined;
    if (!item) throw new NotFoundException('Bohater nie ma takiego przedmiotu.');
    if (item.about) return { about: item.about };
    const kind = { weapon: 'broń', armor: 'pancerz', potion: 'eliksir', gear: 'wyposażenie' }[item.kind];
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

  private mapView(l: Loaded, movedTo: string[]): MapView | null {
    const { pack, dir, locations } = l.bundle.campaign;
    const image = this.content.assetUrl(dir, pack.map);
    if (!image || l.campaign.phase !== 'playing') return null;
    const notes = l.campaign.placeNotes ?? {};
    const log = l.campaign.placeLog ?? {};
    return { image, places: knownPlaces(locations, [pack.startLocation, ...movedTo], l.campaign.locationId).map((p) => ({ ...p, notes: p.visited ? (notes[p.id] ?? []) : [], history: p.visited ? (log[p.id] ?? []) : [] })) };
  }

  async state(id: string): Promise<CampaignState> {
    const l = await this.load(id);
    const { campaign, bundle } = l;
    const [transcript, journal, states, moves, sequel] = await Promise.all([
      this.transcript.find({ where: { campaignId: id, channel: In(['play', 'system', 'recap']) }, order: { id: 'DESC' }, take: 40 }),
      this.journal.find({ where: { campaignId: id }, order: { createdAt: 'ASC', id: 'ASC' } }),
      this.npcStates.find({ where: { campaignId: id } }),
      bundle.campaign.pack.map ? this.gameEvents.find({ where: { campaignId: id, type: 'move' }, select: { payload: true } }) : Promise.resolve([]),
      campaign.completedAt ? this.campaigns.findOne({ where: { sequelOf: id }, select: { id: true } }) : Promise.resolve(null),
    ]);
    const stateOf = new Map(states.map((s) => [s.npcId, s]));
    const loc = this.content.location(bundle, campaign.locationId);
    const chapter = bundle.campaign.pack.chapters.find((c) => c.id === campaign.chapterId) ?? null;
    const seats: SeatView[] = l.seats.map((s) => ({
      seatNo: s.seatNo,
      playerName: s.playerName,
      connected: this.bus.isPresent(id, s.seatNo),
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
      journeys: campaign.completedAt ? this.journeys(l) : {},
      date: today(l),
      standing: standingView(bundle.world.lore, campaign.standing ?? {}),
      title: bundle.campaign.pack.title,
      tagline: bundle.campaign.pack.tagline,
      cover: this.content.assetUrl(bundle.campaign.dir, bundle.campaign.pack.cover),
      phase: campaign.phase,
      tone: campaign.tone,
      chapter: chapter ? { id: chapter.id, title: chapter.title } : null,
      location: loc
        ? { id: loc.id, name: loc.name, image: this.sceneImage(l, loc.id) ?? this.content.assetUrl(bundle.campaign.dir, loc.image), mood: loc.mood, ambience: loc.ambience, music: campaign.encounter ? 'combat' : loc.music, timeOfDay: loc.timeOfDay, weather: loc.weather, changes: campaign.placeNotes?.[loc.id] ?? [] }
        : null,
      map: this.mapView(l, moves.map((m) => (m.payload as { to?: string }).to ?? '').filter(Boolean)),
      worldMap: this.worldMapView(l),
      npcsPresent: campaign.npcsPresent,
      npcs: bundle.campaign.npcs.map((n) => ({
        id: n.id,
        name: this.npcLabel(l, n),
        nameLines: nameLines(n, campaign.knownNames?.[n.id]),
        role: n.role,
        caption: roleCaption(n.role),
        portrait: this.content.assetUrl(bundle.campaign.dir, n.portrait),
        attitude: stateOf.get(n.id)?.attitude ?? n.attitude,
        met: stateOf.get(n.id)?.met ?? false,
      })),
      seats,
      bondQuestion: bundle.campaign.pack.bondQuestion,
      bond: campaign.bond,
      voices: { ...defaultVoices(bundle), ...campaign.voices },
      speakers,
      suggestions: campaign.suggestions,
      journal: journal.map((j) => ({ id: Number(j.id), seat: j.seat, kind: j.kind, text: j.text, createdAt: j.createdAt.toISOString() })),
      // Open goals first, the main ones before the side ones; then the reached ones, newest first.
      goals: [...(campaign.goals ?? [])].sort((a, b) => Number(a.done) - Number(b.done) || (a.done ? (b.doneAt ?? '').localeCompare(a.doneAt ?? '') : Number(a.kind === 'side') - Number(b.kind === 'side') || a.id - b.id)),
      transcript: transcript.reverse().map((t) => this.line(l, t)),
      busy: this.isBusy(id),
      publicOrigin: config.publicOrigin,
      liveClones: config.liveClones,
      audioBase: `/media/content/${relative(config.contentDir, bundle.world.dir)}/audio`,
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
    const seats = all.length ? await this.seats.find({ where: { campaignId: In(all.map((c) => c.id)) } }) : [];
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
