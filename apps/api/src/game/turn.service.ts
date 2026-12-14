import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Not, Repository } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { aftermathSchema, bondSchema, chapterCheckSchema, interpretSchema, nearDuplicate, logPlace, applyStanding, standingLabel, gameDate, storyDay, type PlaceEvent, type Aftermath, type Location, fold, type Interpretation, type SeatNo, nameLabel, saysName, unheardNames, unrevealedNames } from '@mythkeeper/engine';
import { ContentService } from '../content/content.service';
import { Campaign, GameEvent, JournalEntry, NpcState, TranscriptEntry } from '../entities';
import { OllamaService } from '../llm/ollama.service';
import { type GameContext, PACE_PUSH, actionTask, aftermathMessages, bondMessages, chapterCheckMessages, gmMessages, interpretMessages, joinTask, openingTask, questionTask, rulesTask } from '../llm/prompts';
import { foldMemory } from './memory';
import { ExtrasService } from './extras.service';
import { SceneArtService } from './scene-art.service';
import { MechanicsService } from './mechanics.service';
import { ProgressService } from './progress.service';
import { ChronicleService } from './chronicle.service';
import { Broadcaster } from './broadcaster.service';
import { NarratorService, SpokenLine, type TurnTiming } from './narrator.service';
import { Loaded, SessionService, inStory } from './session.service';
import { withPlaces } from './cast';
import { itemSlug } from './item-art.service';

const SUMMARY_EVERY = 24;
/** Lasting marks kept per place: the newest ones, so the prompt stays short. */
const PLACE_NOTES = 4;

/** Play loop: understand what the player said, let the engine roll, let the GM narrate, then record consequences. */
@Injectable()
export class TurnService {
  private readonly log = new Logger(TurnService.name);
  private readonly aborts = new Map<string, AbortController>();
  /** Replaced in tests to force dice results. */
  rng: () => number = Math.random;

  constructor(
    private readonly llm: OllamaService,
    private readonly narrator: NarratorService,
    private readonly session: SessionService,
    private readonly bus: Broadcaster,
    private readonly content: ContentService,
    private readonly mechanics: MechanicsService,
    private readonly progress: ProgressService,
    private readonly chronicle: ChronicleService,
    private readonly sceneArt: SceneArtService,
    private readonly extras: ExtrasService,
    @InjectRepository(Campaign) private readonly campaigns: Repository<Campaign>,
    @InjectRepository(GameEvent) private readonly events: Repository<GameEvent>,
    @InjectRepository(JournalEntry) private readonly journal: Repository<JournalEntry>,
    @InjectRepository(NpcState) private readonly npcStates: Repository<NpcState>,
    @InjectRepository(TranscriptEntry) private readonly transcript: Repository<TranscriptEntry>,
  ) {}

  private thinking(campaignId: string, turnId: string, thinking: boolean, label?: string) {
    this.bus.toCampaign(campaignId, 'gm.thinking', { turnId, thinking, label });
  }

  private signal(campaignId: string): AbortSignal {
    this.aborts.get(campaignId)?.abort();
    const ctrl = new AbortController();
    this.aborts.set(campaignId, ctrl);
    return ctrl.signal;
  }

  /** Bond answer: either player answers the bond question (or asks the GM to invent it), then the adventure starts. */
  async bond(l: Loaded, seatNo: SeatNo | null, answer: string): Promise<void> {
    const turnId = randomUUID();
    this.thinking(l.campaign.id, turnId, true, 'Mistrz Gry splata wasze losy');
    if (seatNo && answer) {
      await this.narrator.record(l.campaign.id, turnId, `seat:${seatNo}`, this.session.heroName(l, seatNo), answer);
      this.bus.toCampaign(l.campaign.id, 'player.said', { seatNo, heroName: this.session.heroName(l, seatNo), text: answer, turnId });
    }
    const ctx = await this.session.context(l);
    let bond: { bond: string; say: string };
    try {
      bond = await this.llm.json(bondSchema, bondMessages(ctx, l.bundle.campaign.pack.bondQuestion, answer), { temperature: 0.9 });
    } catch (e) {
      this.log.warn(`bond failed: ${(e as Error).message}`);
      bond = { bond: answer || 'Los posadził ich przy jednym stole i nie zamierza przepraszać.', say: 'Niech więc tak będzie.' };
    }
    l.campaign.bond = bond.bond;
    await this.campaigns.update(l.campaign.id, { bond: bond.bond });
    await this.narrator.speak(l, turnId, [{ speaker: 'narrator', text: bond.say }]);
    await this.opening(l);
  }

  /** First scene of the campaign. */
  async opening(l: Loaded): Promise<void> {
    const pack = l.bundle.campaign.pack;
    l.campaign.phase = 'playing';
    l.campaign.chapterId = pack.chapters[0].id;
    l.campaign.locationId = pack.startLocation;
    l.campaign.npcsPresent = [...pack.startNpcs];
    l.campaign.whereabouts = Object.fromEntries(pack.startNpcs.map((n) => [n, pack.startLocation]));
    await this.campaigns.update(l.campaign.id, { phase: 'playing', chapterId: l.campaign.chapterId, locationId: l.campaign.locationId, npcsPresent: l.campaign.npcsPresent, whereabouts: l.campaign.whereabouts });
    await this.progress.chapterEntry(l, pack.chapters[0].title);
    for (const id of pack.startNpcs) await this.npcStates.upsert({ campaignId: l.campaign.id, npcId: id, met: true, attitude: this.content.npc(l.bundle, id)?.attitude ?? 0 }, ['campaignId', 'npcId']);
    await this.session.broadcast(l.campaign.id);
    const turnId = randomUUID();
    this.thinking(l.campaign.id, turnId, true, 'Mistrz Gry otwiera księgę');
    const ctx = await this.session.context(l);
    try {
      const lines = await this.narrator.narrate(l, turnId, gmMessages(ctx, openingTask(ctx)), { signal: this.signal(l.campaign.id) });
      this.thinking(l.campaign.id, turnId, false);
      this.bus.toCampaign(l.campaign.id, 'narration.done', { turnId });
      await this.aftermath(l, turnId, lines.map((x) => `${x.speaker}: ${x.text}`).join('\n'));
    } catch (e) {
      this.failed(l, turnId, e);
    }
  }

  /** A player sat down at a story already under way: the new hero catches up with the party and walks into the current scene. */
  async welcome(l: Loaded, seatNo: SeatNo): Promise<void> {
    const hero = this.session.seat(l, seatNo).character;
    if (!hero) return;
    await this.progress.catchUp(l, seatNo);
    const turnId = randomUUID();
    this.thinking(l.campaign.id, turnId, true, `${hero.name} dołącza do opowieści`);
    const ctx = await this.session.context(l);
    // The entrance cannot be asked for again (the creator is done), so it is not cut by "stop" and a failed attempt gets a second one, then a plain line.
    let lines: { speaker: string; text: string }[] = [];
    for (let attempt = 0; attempt < 2 && !lines.length; attempt++) {
      try {
        lines = await this.narrator.narrate(l, turnId, gmMessages(ctx, joinTask(ctx, hero.name)));
      } catch (e) {
        this.log.warn(`welcome for ${hero.name} failed (attempt ${attempt + 1}): ${(e as Error).message}`);
      }
    }
    if (!lines.length) {
      lines = [{ speaker: 'narrator', text: `Do drużyny dołącza ${hero.name}. Co robisz?` }];
      await this.narrator.speak(l, turnId, lines);
    }
    this.thinking(l.campaign.id, turnId, false);
    this.bus.toCampaign(l.campaign.id, 'narration.done', { turnId });
    await this.aftermath(l, turnId, lines.map((x) => `${x.speaker}: ${x.text}`).join('\n'));
  }

  /** One player utterance during play. Hands-free speech comes from an open microphone, so the players' own deliberation is more likely table talk. */
  async play(l: Loaded, seatNo: SeatNo, text: string, opts: { handsFree?: boolean } = {}): Promise<void> {
    const turnId = randomUUID();
    const seat = this.session.seat(l, seatNo);
    const hero = seat.character;
    const heroName = this.session.heroName(l, seatNo);
    const said = await this.narrator.record(l.campaign.id, turnId, `seat:${seatNo}`, heroName, text);
    this.bus.toCampaign(l.campaign.id, 'player.said', { seatNo, heroName, text, turnId });
    // A player who calls someone by their right name has worked it out: the table knows it from now on.
    if (await this.session.hearNames(l, text, `seat:${seatNo}`)) void this.session.broadcast(l.campaign.id);
    this.thinking(l.campaign.id, turnId, true);
    const signal = this.signal(l.campaign.id);
    const t0 = Date.now();
    const timing: TurnTiming = {};
    try {
      const ctx = await this.session.context(l);
      let interp: Interpretation;
      try {
        interp = await this.llm.json(interpretSchema, interpretMessages(ctx, heroName, text, opts.handsFree), { temperature: 0.1, maxTokens: 300, signal });
      } catch (e) {
        this.log.warn(`interpret failed, treating as action: ${(e as Error).message}`);
        interp = { kind: 'GAME_ACTION', action: 'NONE', target: null, skill: '', difficulty: 0, helped: false, risk: 0, spell: null, item: null, reason: '' };
      }
      await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId, type: 'interpret', payload: { seatNo, text, ...interp } }));
      const tInterpret = Date.now();

      if (interp.kind === 'TABLE_TALK') {
        // Talk between the players stays off the record: not in the GM's memory, the summaries or the chronicle, and off the screens.
        await this.transcript.update({ id: said.id }, { channel: 'table' });
        this.bus.toCampaign(l.campaign.id, 'player.unsaid', { turnId });
        this.thinking(l.campaign.id, turnId, false);
        this.bus.toCampaign(l.campaign.id, 'narration.done', { turnId });
        return;
      }
      let task: string;
      if (interp.kind === 'RULES_QUESTION') task = rulesTask(text, l.bundle.ruleset);
      else if (interp.kind === 'GM_QUESTION') task = questionTask(heroName, text);
      else {
        const res = hero ? await this.mechanics.resolve(l, seatNo, text, interp, turnId, this.rng) : { check: null, effects: [] };
        task = actionTask(heroName, text, res.check, res.effects);
      }
      // Mechanics may have changed health or the fight: the GM must see the state after the roll.
      const after = await this.session.context(l);
      const tMechanics = Date.now();
      const lines = await this.narrator.narrate(l, turnId, gmMessages(after, task), { signal, timing, actor: seatNo });
      const tNarrated = Date.now();
      this.thinking(l.campaign.id, turnId, false);
      this.bus.toCampaign(l.campaign.id, 'narration.done', { turnId });
      if (interp.kind === 'GAME_ACTION') await this.aftermath(l, turnId, `${heroName}: ${text}\n${lines.map((x: SpokenLine) => `${x.speaker}: ${x.text}`).join('\n')}`);
      const tAfter = Date.now();
      await this.maybeSummarise(l);
      const ms = (t: number | undefined) => (t === undefined ? '-' : `${((t - t0) / 1000).toFixed(1)}s`);
      this.log.log(`turn ${interp.kind}/${interp.kind === 'GAME_ACTION' ? interp.action : ''}: interpret ${ms(tInterpret)}, mechanics ${ms(tMechanics)}, first voice ${ms(timing.firstVoice)}, narrated ${ms(tNarrated)}, aftermath ${ms(tAfter)}, total ${ms(Date.now())}`);
    } catch (e) {
      this.failed(l, turnId, e);
    }
  }

  /** Cuts the narration being generated right now; called before queueing, so it does not wait for that narration to finish. */
  interrupt(campaignId: string): void {
    this.aborts.get(campaignId)?.abort();
  }

  /** "Stop, change the scene": a safety tool. The current narration is already cut (interrupt); this steers away. */
  async stopScene(l: Loaded, seatNo: SeatNo | null): Promise<void> {
    const turnId = randomUUID();
    await this.narrator.record(l.campaign.id, turnId, 'system', 'Stół', 'Gracze poprosili o zmianę sceny. Porzuć ostatni wątek i jego temat, przejdź płynnie do innej sytuacji.', 'play');
    this.thinking(l.campaign.id, turnId, true, 'Zmieniamy scenę');
    const ctx = await this.session.context(l);
    try {
      await this.narrator.narrate(
        l,
        turnId,
        gmMessages(ctx, 'Gracze użyli karty „stop”. Bez komentarza i bez przepraszania przejdź do innej sceny: krótki przeskok w czasie albo zmiana sytuacji, bez tematu, który właśnie przerwali. 2–3 zdania i pytanie do bohaterów.'),
        { signal: this.signal(l.campaign.id) },
      );
      this.thinking(l.campaign.id, turnId, false);
      this.bus.toCampaign(l.campaign.id, 'narration.done', { turnId });
    } catch (e) {
      this.failed(l, turnId, e);
    }
    void seatNo;
  }

  private failed(l: Loaded, turnId: string, e: unknown) {
    const msg = (e as Error).message;
    this.thinking(l.campaign.id, turnId, false);
    this.bus.toCampaign(l.campaign.id, 'narration.done', { turnId });
    if ((e as Error).name === 'AbortError') return;
    this.log.error(`turn failed: ${msg}`);
    this.bus.toCampaign(l.campaign.id, 'error', { message: 'Mistrz Gry się zamyślił i zgubił wątek. Spróbujcie powiedzieć to jeszcze raz.' });
  }

  /** Consequences: journal, relations, movement, who is present, suggestions. Runs after the voice, so it never delays narration. */
  /** Where the heroes really go when the scribe says they moved. A hidden place they cannot reach yet (the well seen from the inn) puts them next door to it instead, which is as close to the told story as the map allows. */
  /** A place the heroes reached that the adventure does not have: one already made under that name is gone back to; a new one joins the story's places next door to where they came from, and gets its picture painted. Returns its id. */
  private improvisePlace(l: Loaded, p: Aftermath['newPlace'][number], from: string, patch: Partial<Campaign>): string | null {
    const name = p.name.trim().replace(/[.!]+$/, '');
    if (!name) return null;
    const known = l.bundle.campaign.locations.find((x) => fold(x.name) === fold(name));
    if (known) return known.id === from ? null : known.id;
    const here = l.bundle.campaign.locations.find((x) => x.id === from);
    let id = `p-${itemSlug(name).slice(0, 30) || 'miejsce'}`;
    while (l.bundle.campaign.locations.some((x) => x.id === id)) id = `${id}-2`;
    const place: Location = {
      id,
      name,
      description: p.description.trim() || name,
      mood: p.mood.trim() || here?.mood || '',
      timeOfDay: here?.timeOfDay ?? 'wieczór',
      weather: here?.weather ?? '',
      imagePrompt: p.picture.trim() || undefined,
      ambience: here?.ambience ?? 'silence',
      music: here?.music ?? 'dread',
      exits: [from],
      features: [],
      threats: [],
      safe: false,
      hidden: false,
    };
    patch.places = [...(patch.places ?? l.campaign.places ?? []), place];
    l.bundle = withPlaces(l.bundle, [place]);
    this.log.log(`new place ${id} (${name}) next to ${from}`);
    if (place.imagePrompt) this.sceneArt.paintPlace(l.campaign.id, id, place.imagePrompt);
    return id;
  }

  private async destination(l: Loaded, to: string): Promise<string | null> {
    const places = await this.session.places(l);
    if (places.includes(to)) return to;
    const target = l.bundle.campaign.locations.find((x) => x.id === to);
    const door = target?.exits.find((e) => places.includes(e)) ?? null;
    if (target) this.log.log(`move to hidden ${to} from ${l.campaign.locationId}: not next door, going to ${door ?? 'nowhere'}`);
    return door;
  }

  /** Has this chapter's goal really happened? Asked on its own, because inside the scribe's long answer the model claims it far too easily. Used before running ahead and before an early close of the last chapter. */
  private async confirmGoal(l: Loaded, chapterId: string): Promise<boolean> {
    const chapter = l.bundle.campaign.pack.chapters.find((c) => c.id === chapterId);
    if (!chapter) return false;
    try {
      const check = await this.llm.json(chapterCheckSchema, chapterCheckMessages(await this.session.context(l), chapter.goal), { temperature: 0, maxTokens: 200 });
      const ok = check.reached && check.evidence.trim().length >= 12;
      this.log.log(`goal check ${chapterId}: ${ok ? 'confirmed' : 'refused'} (${check.evidence.trim() || 'no evidence'})`);
      return ok;
    } catch (e) {
      this.log.warn(`goal check failed: ${(e as Error).message}`);
      return false;
    }
  }

  async aftermath(l: Loaded, turnId: string, exchange: string): Promise<void> {
    let a: Aftermath;
    let ctx: GameContext;
    try {
      ctx = await this.session.context(l);
      a = await this.llm.json(aftermathSchema, aftermathMessages(ctx, exchange), { temperature: 0.2, maxTokens: 1200 });
    } catch (e) {
      this.log.warn(`aftermath failed: ${(e as Error).message}`);
      return;
    }
    const id = l.campaign.id;
    // Chapter titles are headings, not knowledge: a short one would swallow every clue that happens to use its words.
    const known = (await this.journal.find({ where: { campaignId: id, kind: Not('chapter') } })).map((j) => j.text);
    // The scribe knows the story's secrets; the journal holds only what the heroes have heard or seen, so a name nobody has said yet stays out.
    const { campaign } = l.bundle;
    // Names of people the heroes have not heard yet count as secrets too; the people themselves are known by what the table calls them.
    const unheard = campaign.npcs.flatMap((n) => unheardNames(n, ctx.knownNames[n.id]));
    const hidden = [...campaign.pack.gmSecrets, ...campaign.pack.chapters.flatMap((c) => c.secrets), ...campaign.npcs.flatMap((n) => n.secrets), ...unheard.map((u) => `imię ${u}`)];
    const heardAliases = campaign.npcs.flatMap((n) => [nameLabel(n, ctx.knownNames[n.id]), ...n.aliases.filter((a) => !unheard.some((u) => saysName(a, u)))]);
    const revealed = [exchange, ctx.summary, ...ctx.recent.map((r) => r.text), ...known, ...heardAliases, ...campaign.locations.map((x) => x.name), ...ctx.heroes.map((h) => h.sheet.name)].join(' ');
    // What happened here goes into the place's own memory as well: a return to it brings it back.
    const happened: PlaceEvent[] = [];
    const byId = idNamer(l.bundle.campaign.npcs);
    // The model writes a "clue" for every line someone says; one entry a turn keeps the journal worth reading.
    let noted = false;
    for (const j of a.journal) {
      // The model often rephrases what the journal already holds; a near duplicate adds nothing. A file id ("Osmy gość") is no name the table knows.
      if (!j.text.trim() || nearDuplicate(j.text, known) || byId(j.text)) continue;
      if (j.kind !== 'quest' && noted) continue;
      if (j.kind !== 'quest') noted = true;
      const leaked = unrevealedNames(j.text, hidden, revealed);
      if (leaked.length) {
        this.log.log(`journal entry dropped, it names what nobody said yet (${leaked.join(', ')}): ${j.text}`);
        continue;
      }
      known.push(j.text);
      if (j.kind === 'clue' || j.kind === 'quest') happened.push({ kind: j.kind, text: j.text });
      const entry = await this.journal.save(this.journal.create({ campaignId: id, seat: j.seat, kind: j.kind, text: j.text.trim() }));
      this.bus.toCampaign(id, 'journal.added', { id: Number(entry.id), seat: entry.seat, kind: entry.kind, text: entry.text, createdAt: entry.createdAt.toISOString() });
    }
    // People the GM brought in who will matter again join the cast (with a voice now, a portrait soon) and stand in the scene.
    const joined = await this.extras.register(l, a.extras);
    const npcIds = new Set(l.bundle.campaign.npcs.map((n) => n.id));
    for (const r of a.relations) {
      if (!npcIds.has(r.npc) || r.delta === 0) continue;
      const cur = await this.npcStates.findOne({ where: { campaignId: id, npcId: r.npc } });
      const base = cur?.attitude ?? l.bundle.campaign.npcs.find((n) => n.id === r.npc)!.attitude;
      await this.npcStates.upsert({ campaignId: id, npcId: r.npc, met: true, attitude: Math.max(-5, Math.min(5, base + Math.max(-2, Math.min(2, r.delta)))) }, ['campaignId', 'npcId']);
      await this.events.save(this.events.create({ campaignId: id, turnId, type: 'relation', payload: r }));
    }
    await this.mechanics.settleTrades(l, turnId, a.elixirs, a.coins, a.items);
    const patch: Partial<Campaign> = {};
    // Goals: reached ones are struck out, new ones join at the end (a quest the scribe still writes into the journal is a side goal too).
    const goals = (l.campaign.goals ?? []).map((g) => ({ ...g }));
    const reachedAt = new Date().toISOString();
    let goalsChanged = false;
    for (const n of a.goalsDone) {
      const g = goals.find((x) => x.id === n && !x.done);
      if (g) Object.assign(g, { done: true, doneAt: reachedAt }), (goalsChanged = true);
    }
    const fresh = [...a.goals, ...a.journal.filter((j) => j.kind === 'quest').map((j) => ({ kind: 'side' as const, text: j.text }))];
    for (const g of fresh) {
      const text = g.text.trim().replace(/\s+/g, ' ').replace(/[.!]+$/, '');
      if (!text || nearDuplicate(text, goals.map((x) => x.text))) continue;
      const leaked = unrevealedNames(text, hidden, revealed);
      if (leaked.length) {
        this.log.log(`goal dropped, it names what nobody said yet (${leaked.join(', ')}): ${text}`);
        continue;
      }
      goals.push({ id: Math.max(0, ...goals.map((x) => x.id)) + 1, kind: g.kind, text, done: false, doneAt: null });
      goalsChanged = true;
    }
    if (goalsChanged) patch.goals = goals;
    // Time moves on when the story says so: a night slept, a journey made.
    const cal = l.bundle.world.world.calendar;
    if (cal && a.daysPassed > 0) {
      patch.gameDay = storyDay(cal, l.campaign.gameDay, l.bundle.campaign.pack.startDate) + a.daysPassed;
      const date = gameDate(cal, patch.gameDay);
      await this.events.save(this.events.create({ campaignId: id, turnId, type: 'day', payload: { day: patch.gameDay, label: date.full, passed: a.daysPassed } }));
      this.bus.toCampaign(id, 'day.changed', { label: date.full, feast: date.feast?.name ?? null });
    }
    // The heroes' deeds reach the factions, and the factions' friends and foes hear of it too.
    if (a.standing.length) {
      const factions = l.bundle.world.lore.filter((p) => p.kind === 'faction');
      const moved = applyStanding(l.campaign.standing ?? {}, factions, a.standing);
      if (moved.changes.length) {
        patch.standing = moved.standing;
        await this.events.save(this.events.create({ campaignId: id, turnId, type: 'standing', payload: { changes: moved.changes, reasons: a.standing } }));
        const title = (fid: string) => factions.find((f) => f.id === fid)!.title;
        const text = moved.changes.map((c) => (c.cause === 'direct' ? `${title(c.faction)}: ${c.delta > 0 ? 'wasze imię znaczy tu więcej' : 'zapamiętają wam to'} (${standingLabel(c.value)}).` : c.cause === 'foe' ? `${title(c.faction)} słyszą o tym i patrzą krzywo (${standingLabel(c.value)}).` : `${title(c.faction)} biorą to sobie do serca (${standingLabel(c.value)}).`)).join(' ');
        for (const s of l.seats.filter(inStory)) this.bus.toSeat(id, s.seatNo as SeatNo, 'private.message', { seatNo: s.seatNo as SeatNo, text });
      }
    }
    // A lasting mark on the place where the exchange happened (before any move): the next visitor finds it there.
    const here = l.campaign.locationId;
    const mark = a.placeChange?.trim().replace(/\s+/g, ' ');
    if (here && mark) {
      const notes = l.campaign.placeNotes?.[here] ?? [];
      if (!nearDuplicate(mark, notes)) {
        patch.placeNotes = { ...(l.campaign.placeNotes ?? {}), [here]: [...notes, /[.!?…]$/.test(mark) ? mark : `${mark}.`].slice(-PLACE_NOTES) };
        await this.events.save(this.events.create({ campaignId: id, turnId, type: 'place', payload: { location: here, text: mark } }));
      }
    }
    if (here && a.milestone?.trim()) happened.push({ kind: 'milestone', text: a.milestone.trim() });
    if (here && happened.length) patch.placeLog = logPlace(l.campaign.placeLog ?? {}, here, happened);
    let to = a.moveTo && a.moveTo !== l.campaign.locationId ? await this.destination(l, a.moveTo) : null;
    if (!to && here && a.newPlace[0]) to = this.improvisePlace(l, a.newPlace[0], here, patch);
    // What changed before the eyes gets drawn into the place's picture; a lasting mark stays in it. Not on the way out: the next place shows its own picture.
    const picture = a.picture?.trim();
    if (here && picture && !(to && to !== here)) this.sceneArt.request(id, { location: here, instruction: picture, lasting: !!patch.placeNotes });
    if (to && to !== l.campaign.locationId) {
      await this.sceneArt.left(id);
      l.campaign.sceneArt = { ...l.campaign.sceneArt, now: null };
      patch.locationId = to;
      await this.events.save(this.events.create({ campaignId: id, turnId, type: 'move', payload: { from: l.campaign.locationId, to } }));
    }
    const present = [...a.npcsPresent.filter((n) => npcIds.has(n)), ...joined];
    const whereabouts = { ...(l.campaign.whereabouts ?? {}) };
    if (to && to !== here) {
      // Back in a place: those the heroes left there are still there (the scribe only sees who the story names).
      for (const [n, at] of Object.entries(whereabouts)) if (at === to && npcIds.has(n)) present.push(n);
    } else {
      // The scribe tends to list only those who took part in the exchange. Someone the narration did not even mention has not left: they stay. Someone it mentioned and the scribe dropped did walk off, somewhere unknown, not to wait here.
      const spoke = new Set(exchange.split('\n').map((line) => /^([\w:-]+): /.exec(line)?.[1]).filter(Boolean));
      const told = exchange.split('\n').map((line) => line.replace(/^[\w:-]+: /, '')).join('\n');
      for (const n of l.campaign.npcsPresent) {
        if (present.includes(n)) continue;
        const npc = l.bundle.campaign.npcs.find((x) => x.id === n);
        // Who spoke in the exchange is here; who was not even mentioned has not left.
        if (npc && (spoke.has(n) || !mentions(told, npc))) present.push(n);
        else delete whereabouts[n];
      }
    }
    patch.npcsPresent = [...new Set(present)];
    const now = patch.locationId ?? here;
    if (now) for (const n of patch.npcsPresent) whereabouts[n] = now;
    patch.whereabouts = whereabouts;
    this.extras.paintMissing(l);
    for (const n of patch.npcsPresent) {
      const cur = await this.npcStates.findOne({ where: { campaignId: id, npcId: n } });
      if (!cur) await this.npcStates.insert({ campaignId: id, npcId: n, met: true, attitude: l.bundle.campaign.npcs.find((x) => x.id === n)!.attitude });
      else if (!cur.met) await this.npcStates.update({ campaignId: id, npcId: n }, { met: true });
    }
    // Leaving the place ends the fight too: the heroes got away.
    if ((a.combatOver || patch.locationId) && l.campaign.encounter) await this.mechanics.end(l, turnId, 'over');
    else if (a.combat.length && !l.campaign.encounter && !patch.locationId) await this.mechanics.startFromAftermath(l, turnId, a.combat);
    // The phone shows these as tap-to-say chips: a chip about "player 2" makes no sense at the table, and none in a solo game.
    const seats = new Set(l.seats.filter(inStory).map((s) => String(s.seatNo)));
    // A chip is said by its own player in the first person; one that starts with a hero's or a player's name ("Marek, zapytaj Mirę", "Bartek, wyciągasz dzwonek") is the model talking about them, not for them.
    const names = l.seats.flatMap((s) => [s.character?.name, s.playerName]).filter((n): n is string => !!n);
    // A cast member's file id ("wawrzyn") is no name the table knows ("Ssavrin"): a chip that uses it in any form ("Zapytać Wawrzyna") is dropped.
    // A role in the middle of a sentence is a common noun: "Pytam karczmarkę", not "Pytam Karczmarkę" copied from a caption.
    const roles = l.bundle.campaign.npcs.flatMap((n) => [n.stranger ?? '', ...n.aliases.filter((a) => /^\p{Ll}/u.test(a))]).map((r) => fold(r.split(' ')[0] ?? '')).filter((r) => r.length >= 4).map((r) => r.slice(0, Math.max(4, r.length - 2)));
    const roleCase = (x: string) => x.replace(/(?<=\s)\p{Lu}\p{Ll}+/gu, (w) => (roles.some((r) => fold(w).startsWith(r)) ? w.charAt(0).toLowerCase() + w.slice(1) : w));
    const chips = (list: string[], seat: string) => (seats.has(seat) ? list.filter((x) => !/\bgracz/i.test(x) && !names.some((n) => x.trim().startsWith(n)) && !byId(x)).map(firstPerson).map(roleCase).slice(0, 3) : []);
    patch.suggestions = { '1': chips(a.suggestions1, '1'), '2': chips(a.suggestions2, '2') };
    await this.campaigns.update(id, patch);
    Object.assign(l.campaign, patch);
    for (const s of [1, 2] as SeatNo[]) this.bus.toSeat(id, s, 'suggestions', { seatNo: s, items: patch.suggestions[String(s)] ?? [] });
    for (const m of a.privateMessages) if (m.text.trim()) this.bus.toSeat(id, Number(m.seat) as SeatNo, 'private.message', { seatNo: Number(m.seat) as SeatNo, text: m.text.trim() });
    if (a.milestone) await this.progress.milestone(l, turnId, a.milestone);
    // Running ahead needs both: the current goal reached and a later chapter named. A later id alone is too easy a guess for the model (an autopilot game once ended the story on a mood), and a current or past id adds nothing.
    const chapters = l.bundle.campaign.pack.chapters.map((c) => c.id);
    if (a.chapterDone || a.chapterAhead || a.milestone) this.log.log(`scribe: chapterDone=${a.chapterDone} chapterAhead=${a.chapterAhead ?? '-'} milestone=${a.milestone ?? '-'} (chapter ${l.campaign.chapterId})`);
    const later = !!a.chapterAhead && chapters.indexOf(a.chapterAhead) > chapters.indexOf(l.campaign.chapterId ?? '');
    const ahead = a.chapterDone && later ? a.chapterAhead : null;
    // A long chapter the story has already left behind: the heroes went down the well before deciding who goes with them, and the scribe keeps naming the next part. One step on, never a jump, so nothing is skipped on a guess.
    const overtaken = !a.chapterDone && later && ctx.chapterActions >= PACE_PUSH;
    if (overtaken) this.log.log(`chapter ${l.campaign.chapterId} overtaken by the story (scribe names ${a.chapterAhead}), moving one chapter on`);
    if ((a.chapterDone || overtaken) && (await this.progress.chapterDone(l, turnId, ahead, a.chapterDone ? (chapterId) => this.confirmGoal(l, chapterId) : undefined)) === 'end') {
      // The epilogue may fail (the model, the voice); the turn itself is done, and the table can still close the story by hand.
      await this.chronicle.finale(l).catch((e: Error) => this.log.warn(`finale after the last chapter failed: ${e.message}`));
    }
    await this.session.broadcast(id);
  }

  /** Once enough new lines have gathered since the last fold, fold them into the running summary. */
  private async maybeSummarise(l: Loaded): Promise<void> {
    const upTo = await this.summarisedUpTo(l.campaign.id);
    // The newest unfolded lines, at most two batches: an old backlog is skipped rather than folded over several turns, each one blocking the table.
    const lines = (await this.transcript.find({ where: { campaignId: l.campaign.id, channel: 'play', id: MoreThan(upTo) }, order: { id: 'DESC' }, take: SUMMARY_EVERY * 2 })).reverse();
    if (lines.length < SUMMARY_EVERY) return;
    try {
      l.campaign.summary = await foldMemory(this.llm, l.campaign.summary, lines.map((x) => `${x.speakerName}: ${x.text}`));
      await this.campaigns.update(l.campaign.id, { summary: l.campaign.summary });
      await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId: null, type: 'summary', payload: { upTo: lines.at(-1)!.id } }));
    } catch (e) {
      this.log.warn(`summary failed: ${(e as Error).message}`);
    }
  }

  /** Id of the last transcript line already folded into the summary ('0' when none). */
  async summarisedUpTo(campaignId: string): Promise<string> {
    const last = await this.events.findOne({ where: { campaignId, type: 'summary' }, order: { id: 'DESC' } });
    return String(last?.payload.upTo ?? '0');
  }
}

/** Whether the text names this character in any form: their id (usually the short name), their name or a part of it, their stranger label, an alias ("Jorunn", "Jorunn Frosthild", "karczmarka", "Ambrela" for "Ambrel"). */
export function mentions(text: string, npc: { id: string; name: string; stranger?: string; aliases: string[] }): boolean {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const stems = [npc.id, npc.name, npc.stranger ?? '', ...npc.aliases]
    .flatMap((x) => x.toLowerCase().match(/\p{L}+/gu) ?? [])
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w))
    .map((w) => w.slice(0, Math.max(4, w.length - 2)));
  return stems.some((stem) => words.some((w) => w.startsWith(stem)));
}

/** Words of a label that say nothing about who it is ("Starzec przy ogniu": only "starzec" counts). */
const STOP_WORDS = new Set(['przy', 'przed', 'spod', 'znad', 'obok', 'jego', 'swoim', 'swojej', 'wielki', 'stary', 'stara', 'młody', 'młoda']);

/** Tells whether a text calls a cast member by their file id ("wawrzyn", "ambrozy") in any declined form ("Wawrzyna", "Ambrozego") where the table knows them by another name ("Ssavrin"). Ids that are a form of the name itself ("vorn", "osmy" for "ósmy gość") and extras' ids never count. */
export function idNamer(npcs: { id: string; name: string; stranger?: string; aliases: string[] }[]): (text: string) => boolean {
  const words = (x: string) => fold(x).match(/\p{L}+/gu) ?? [];
  const ids = npcs
    .filter((n) => !n.id.startsWith('x-') && !words([n.name, n.stranger ?? '', ...n.aliases].join(' ')).some((w) => w.startsWith(fold(n.id)) || fold(n.id).startsWith(w)))
    .map((n) => ({ stem: fold(n.id).slice(0, Math.max(3, n.id.length - 2)), max: n.id.length + 3 }));
  // Declined forms only, not every longer word that happens to start the same.
  return (text) => words(text).some((w) => ids.some((id) => w.startsWith(id.stem) && w.length <= id.max));
}

/** The model often writes a suggestion as an infinitive ("Zapytać o klucz") or an order ("Przyjrzyj się księdze"); the player says it in the first person ("Pytam o klucz"). The common verbs are turned, the rest stays as written. */
const FIRST_PERSON: Record<string, string> = {
  sprawdzic: 'Sprawdzam', zapytac: 'Pytam', spytac: 'Pytam', poprosic: 'Proszę', przeszukac: 'Przeszukuję', spojrzec: 'Patrzę', popatrzec: 'Patrzę', podejsc: 'Podchodzę', zbadac: 'Badam', zwrocic: 'Zwracam', wyciagnac: 'Wyciągam', obejrzec: 'Oglądam', porozmawiac: 'Rozmawiam', przyjrzec: 'Przyglądam', sprobowac: 'Próbuję', otworzyc: 'Otwieram', dotknac: 'Dotykam', pomoc: 'Pomagam', isc: 'Idę', pojsc: 'Idę', wyjsc: 'Wychodzę', wejsc: 'Wchodzę', usiasc: 'Siadam', zamowic: 'Zamawiam', ukryc: 'Chowam', schowac: 'Chowam', zaatakowac: 'Atakuję', uspokoic: 'Uspokajam', przekonac: 'Przekonuję', poszukac: 'Szukam', odszukac: 'Szukam', szukac: 'Szukam', przeczytac: 'Czytam', nasluchiwac: 'Nasłuchuję', rozejrzec: 'Rozglądam', wypytac: 'Wypytuję', zawolac: 'Wołam', opatrzyc: 'Opatruję', zaproponowac: 'Proponuję', podac: 'Podaję', zostac: 'Zostaję', wrocic: 'Wracam', sledzic: 'Śledzę', zlapac: 'Łapię', chwycic: 'Chwytam', pokazac: 'Pokazuję', zapalic: 'Zapalam', zgasic: 'Gaszę', zabrac: 'Zabieram', wziac: 'Biorę', dac: 'Daję', oddac: 'Oddaję', kupic: 'Kupuję', sprzedac: 'Sprzedaję', zaplacic: 'Płacę', ostrzec: 'Ostrzegam', przesluchac: 'Przesłuchuję', zbierac: 'Zbieram', zebrac: 'Zbieram', obserwowac: 'Obserwuję', pobiec: 'Biegnę', biec: 'Biegnę', wypic: 'Piję', zjesc: 'Jem', przygotowac: 'Przygotowuję', uzyc: 'Używam', rzucic: 'Rzucam', odpoczac: 'Odpoczywam', zaczekac: 'Czekam', poczekac: 'Czekam', zatrzymac: 'Zatrzymuję', wyjasnic: 'Wyjaśniam', opowiedziec: 'Opowiadam', powiedziec: 'Mówię', zawrzec: 'Zawieram', odwiedzic: 'Odwiedzam', udac: 'Udaję', ruszyc: 'Ruszam', przejsc: 'Przechodzę', wspiac: 'Wspinam', zejsc: 'Schodzę', przywolac: 'Przywołuję', zaspiewac: 'Śpiewam', zagrac: 'Gram', zapisac: 'Zapisuję', narysowac: 'Rysuję', policzyc: 'Liczę', przygladac: 'Przyglądam', sprawdzac: 'Sprawdzam', pytac: 'Pytam', rozmawiac: 'Rozmawiam', ogladac: 'Oglądam', czekac: 'Czekam', rozgladac: 'Rozglądam', zagladac: 'Zaglądam', zajrzec: 'Zaglądam', nasluchac: 'Nasłuchuję', przyjrzyj: 'Przyglądam', sprawdz: 'Sprawdzam', zapytaj: 'Pytam', spytaj: 'Pytam', popros: 'Proszę', podejdz: 'Podchodzę', zbadaj: 'Badam', obejrzyj: 'Oglądam', porozmawiaj: 'Rozmawiam', rozejrzyj: 'Rozglądam', otworz: 'Otwieram', wyjmij: 'Wyjmuję', szukaj: 'Szukam', poszukaj: 'Szukam', idz: 'Idę', wejdz: 'Wchodzę', wyjdz: 'Wychodzę', usiadz: 'Siadam', zamow: 'Zamawiam', ukryj: 'Chowam', schowaj: 'Chowam', zaatakuj: 'Atakuję', uspokoj: 'Uspokajam', przekonaj: 'Przekonuję', przeczytaj: 'Czytam', nasluchuj: 'Nasłuchuję', posluchaj: 'Słucham', obserwuj: 'Obserwuję', zawolaj: 'Wołam', pomoz: 'Pomagam', wroc: 'Wracam', zaczekaj: 'Czekam', poczekaj: 'Czekam', zostan: 'Zostaję', wez: 'Biorę', kup: 'Kupuję', zaplac: 'Płacę', uzyj: 'Używam', rzuc: 'Rzucam', dotknij: 'Dotykam', chwyc: 'Chwytam', zapal: 'Zapalam', zgas: 'Gaszę', zwroc: 'Zwracam', sprobuj: 'Próbuję', opatrz: 'Opatruję', podaj: 'Podaję', pokaz: 'Pokazuję', ostrzez: 'Ostrzegam', zbierz: 'Zbieram', wypytaj: 'Wypytuję', zabierz: 'Zabieram', przeszukaj: 'Przeszukuję', wyjac: 'Wyjmuję', wydobyc: 'Wydobywam', przyniesc: 'Przynoszę', posluchac: 'Słucham', sluchac: 'Słucham', odejsc: 'Odchodzę', przywiazac: 'Przywiązuję', zabezpieczyc: 'Zabezpieczam', zablokowac: 'Blokuję', zamknac: 'Zamykam', odsunac: 'Odsuwam', podniesc: 'Podnoszę', wylac: 'Wylewam', napic: 'Piję', przebrac: 'Przebieram', uciec: 'Uciekam', walczyc: 'Walczę', bronic: 'Bronię', zapukac: 'Pukam', wykopac: 'Wykopuję', kopac: 'Kopię', przesunac: 'Przesuwam', obudzic: 'Budzę', zaprosic: 'Zapraszam', targowac: 'Targuję', potargowac: 'Targuję', wyleczyc: 'Leczę', leczyc: 'Leczę', zszyc: 'Zszywam', 
};
export function firstPerson(chip: string): string {
  const turn = (word: string) => FIRST_PERSON[word.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l')];
  // The first verb, and each one joined after it ("Wyjąć wytrychy i sprawdzić zamki").
  return chip
    .trim()
    .replace(/^\p{L}+/u, (w) => turn(w) ?? w)
    .replace(/(\s(?:i|a potem|potem|oraz),?\s+)(\p{L}+)/gu, (all, join: string, w: string) => (turn(w) ? join + turn(w)!.toLowerCase() : all));
}

