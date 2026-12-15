import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Not, Repository } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config';
import { aftermathSchema, whereSchema, applyRelation, asksName, ledgerSchema, verifyLedger, elixirsBooked, type Ledger, selfName, nameFormsSchema, bondSchema, chapterCheckSchema, interpretSchema, nearDuplicate, logPlace, applyStanding, standingLabel, gameDate, storyDay, type PlaceEvent, type Aftermath, type Npc, type Location, fold, type Interpretation, type SeatNo, nameLabel, saysName, EXTRA_SPEAKER, unheardNames, unrevealedNames } from '@mythkeeper/engine';
import { ContentService } from '../content/content.service';
import { Campaign, GameEvent, JournalEntry, NpcState, TranscriptEntry } from '../entities';
import { OllamaService } from '../llm/ollama.service';
import { type GameContext, PACE_PUSH, actionTask, aftermathMessages, whereMessages, ledgerMessages, bondMessages, chapterCheckMessages, goalLostMessages, nameFormsMessages, gmMessages, gmPrefixes, interpretMessages, joinTask, openingTask, questionTask, rulesTask } from '../llm/prompts';
import { foldMemory } from './memory';
import { ExtrasService, saysOwnName } from './extras.service';
import { LooksService } from './looks.service';
import { SceneArtService } from './scene-art.service';
import { MechanicsService } from './mechanics.service';
import { ProgressService } from './progress.service';
import { ChronicleService } from './chronicle.service';
import { Broadcaster } from './broadcaster.service';
import { NarratorService, SpokenLine, type TurnTiming } from './narrator.service';
import { Loaded, SessionService, inStory, tableGoals } from './session.service';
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
  private readonly primes = new Map<string, AbortController>();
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
    private readonly looks: LooksService,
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
    this.primes.get(campaignId)?.abort();
    this.aborts.get(campaignId)?.abort();
    const ctrl = new AbortController();
    this.aborts.set(campaignId, ctrl);
    return ctrl.signal;
  }

  /** After a turn, while the table listens: has the model read the GM prompt up to each layer boundary, so the next narration starts in about a second instead of eleven (see contextLayers). Anything that starts a new turn cuts it short. */
  private prime(l: Loaded): void {
    this.primes.get(l.campaign.id)?.abort();
    const ctrl = new AbortController();
    this.primes.set(l.campaign.id, ctrl);
    void this.session
      .context(l)
      .then((ctx) => this.llm.prime(gmPrefixes(ctx), ctrl.signal))
      .catch((e: Error) => this.log.warn(`prime failed: ${e.message}`));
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
      this.prime(l);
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
    this.prime(l);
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
      this.session.warmWiki(l);
      const ctx = await this.session.context(l, { wiki: false });
      let interp: Interpretation;
      try {
        interp = await this.llm.json(interpretSchema, interpretMessages(ctx, heroName, text, opts.handsFree), { temperature: 0.1, maxTokens: 300, signal });
      } catch (e) {
        this.log.warn(`interpret failed, treating as action: ${(e as Error).message}`);
        interp = { kind: 'GAME_ACTION', action: 'NONE', target: null, skill: '', difficulty: 0, helped: false, risk: 0, spell: null, item: null };
      }
      await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId, type: 'interpret', payload: { seatNo, text, ...interp } }));
      const tInterpret = Date.now();

      if (interp.kind === 'TABLE_TALK') {
        // Talk between the players stays off the record: not in the GM's memory, the summaries or the chronicle, and off the screens.
        await this.transcript.update({ id: said.id }, { channel: 'table' });
        this.bus.toCampaign(l.campaign.id, 'player.unsaid', { turnId });
        this.thinking(l.campaign.id, turnId, false);
        this.bus.toCampaign(l.campaign.id, 'narration.done', { turnId });
        this.prime(l);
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
      // From here the screens keep the state as it was until the table has read the answer aloud: the phones show the lines as the TV reads them, not all at once ahead of the voice.
      this.bus.conceal(l.campaign.id);
      // The scribe starts once the answer is written, while the voice still reads it: the LLM is free then, and the players can act as soon as the TV falls silent.
      let tAfter: number | undefined;
      let consequences: Promise<void> = Promise.resolve();
      const exchangeOf = (lines: SpokenLine[]) => `${heroName}: ${text}\n${lines.map((x) => `${x.speaker}: ${x.text}`).join('\n')}`;
      const onText = (lines: SpokenLine[]) => {
        const turn = { seat: seatNo, said: text, narration: lines.map((x) => `${x.speaker}: ${x.text}`).join('\n'), using: interp.action === 'USE_ITEM' || interp.action === 'HEAL' };
        // A question answered in the story ("Co dzieje się o 3:17?") may close a goal: the books read the answer; the scribe's part stays with actions.
        if (interp.kind === 'GM_QUESTION') consequences = this.books(l, turnId, exchangeOf(lines), turn).finally(() => (tAfter = Date.now()));
        if (interp.kind !== 'GAME_ACTION') return;
        consequences = this.aftermath(l, turnId, exchangeOf(lines), turn).finally(() => (tAfter = Date.now()));
      };
      await this.narrator.narrate(l, turnId, gmMessages(after, task), { signal, timing, actor: seatNo, said: interp.kind === 'GAME_ACTION' ? text : '', onText });
      const tNarrated = Date.now();
      this.thinking(l.campaign.id, turnId, false);
      this.bus.toCampaign(l.campaign.id, 'narration.done', { turnId });
      await consequences;
      await this.maybeSummarise(l);
      const ms = (t: number | undefined) => (t === undefined ? '-' : `${((t - t0) / 1000).toFixed(1)}s`);
      this.log.log(`turn ${interp.kind}/${interp.kind === 'GAME_ACTION' ? interp.action : ''}: interpret ${ms(tInterpret)}, mechanics ${ms(tMechanics)}, first voice ${ms(timing.firstVoice)}, narrated ${ms(tNarrated)}, aftermath ${ms(tAfter)}, total ${ms(Date.now())}`);
      this.prime(l);
    } catch (e) {
      this.failed(l, turnId, e);
    }
  }

  /** Cuts the narration being generated right now; called before queueing, so it does not wait for that narration to finish. */
  interrupt(campaignId: string): void {
    this.primes.get(campaignId)?.abort();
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
      this.prime(l);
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
  private improvisePlace(l: Loaded, p: Aftermath['newPlace'][number], from: string, patch: Partial<Campaign>, near: readonly string[]): string | null {
    const name = p.name.trim().replace(/[.!]+$/, '');
    if (!name) return null;
    // A name the map already has means that place only when it is a step away: "Karczma" in a town is not the inn back in the village.
    const known = l.bundle.campaign.locations.find((x) => fold(x.name) === fold(name) && near.includes(x.id));
    if (known) return known.id === from ? null : known.id;
    const here = l.bundle.campaign.locations.find((x) => x.id === from);
    const sounds = this.session.placeSounds(l);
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
      ambience: (p.ambience && sounds.ambience.includes(p.ambience) ? p.ambience : null) ?? here?.ambience ?? 'silence',
      music: (p.music && sounds.music.includes(p.music) ? p.music : null) ?? here?.music ?? 'dread',
      exits: [from],
      features: [],
      threats: [],
      safe: false,
      hidden: false,
    };
    patch.places = [...(patch.places ?? l.campaign.places ?? []), place];
    // Kept on the loaded campaign as well: the cast is rebuilt from it when someone joins in the same turn (the innkeeper of this very place).
    l.campaign.places = patch.places;
    l.bundle = withPlaces(l.bundle, [place]);
    this.log.log(`new place ${id} (${name}) next to ${from}`);
    // The weather and the hour go with the place (a blizzard night stays one on the new street); the words are Polish, the painter reads them.
    const sky = [place.timeOfDay, place.weather].filter(Boolean).join(', ');
    const picture = place.imagePrompt && p.road ? this.roadPicture(l, place.imagePrompt, here) : place.imagePrompt;
    if (picture) this.sceneArt.paintPlace(l.campaign.id, id, sky ? `${picture}. Time of day and weather (Polish): ${sky}` : picture);
    return id;
  }

  /** A road is painted with those on it: the same vehicle as in the place they set off from (its picture's words), and exactly the heroes and their companions, each as their portrait shows them, so the wagon keeps its cover and the old man his pointed hat. */
  private roadPicture(l: Loaded, road: string, from: Location | undefined): string {
    const heroes = l.seats.filter(inStory).map((s) => looks(s.character!.portraitPrompt) || s.character!.sheet.name);
    const along = (l.campaign.companions ?? []).filter((n) => l.campaign.npcsPresent.includes(n)).map((n) => l.bundle.campaign.npcs.find((x) => x.id === n)).filter((n): n is Npc => !!n).map((n) => looks(n.portraitPrompt ?? '') || n.role);
    const riders = [...heroes, ...along];
    return [road, from?.imagePrompt ? `The vehicle and its driver look exactly as they did where the travellers set off: ${from.imagePrompt}` : '', riders.length ? `Riding with them, exactly ${riders.length} ${riders.length === 1 ? 'traveller' : 'travellers'} besides the driver: ${riders.map((r, i) => `${i + 1}) ${r}`).join(' ')}` : '', 'Seen from the side, the whole vehicle in view, every traveller small but recognisable.']
      .filter(Boolean)
      .join('. ');
  }

  private async destination(l: Loaded, to: string): Promise<string | null> {
    const places = await this.session.places(l);
    if (places.includes(to)) return to;
    const target = l.bundle.campaign.locations.find((x) => x.id === to);
    const door = target?.exits.find((e) => places.includes(e)) ?? null;
    if (target) this.log.log(`move to hidden ${to} from ${l.campaign.locationId}: not next door, going to ${door ?? 'nowhere'}`);
    return door;
  }

  /** A stranger who gives their name in their own line ("Jaromir z Zakrzynia." to "Jak masz na imię?") is called by it from now on, even when the scribe missed it. */
  private introductions(l: Loaded, exchange: string): Aftermath['extras'] {
    const lines = exchange.split('\n');
    const asked = asksName([lines[0]!.replace(/^[^:]+: /, ''), ...lines.filter((x) => /^seat:\d: /.test(x))].join('\n'));
    const out: Aftermath['extras'] = [];
    for (const line of lines) {
      const m = /^(x-[\w-]+): (.*)$/.exec(line);
      const npc = m && (l.campaign.extras ?? []).find((e) => e.id === m[1] && e.stranger);
      const name = npc && selfName(m[2]!, asked);
      if (!npc || !name || out.some((o) => o.same === npc.id)) continue;
      this.log.log(`${npc.id} (${npc.stranger}) gives their name: ${name}`);
      out.push({ label: npc.stranger!, name, role: npc.role, look: npc.appearance, portrait: npc.portraitPrompt ?? '', gender: npc.cast?.gender ?? 'male', people: npc.people ?? null, same: npc.id });
    }
    return out;
  }

  /** Works out once the Polish forms of each hero's name ("Gwidonowi", not "Gwidonemu"), for the GM to use as they are. A form that does not start like the name is a guess gone wrong: none is kept, and it is asked again next turn. */
  private async declineHeroes(l: Loaded): Promise<void> {
    const done = [];
    for (const s of l.seats.filter(inStory)) {
      const sheet = s.character?.sheet;
      if (!sheet || sheet.nameForms) continue;
      try {
        const forms = await this.llm.json(nameFormsSchema, nameFormsMessages(sheet.name, sheet.profile.pronouns), { temperature: 0, maxTokens: 200 });
        const stem = fold(sheet.name).slice(0, 3);
        const clean = Object.fromEntries(Object.entries(forms).map(([k, v]) => [k, v.trim().replace(/^(?:z|ze|o)\s+/i, '').replace(/[.!]+$/, '')])) as typeof forms;
        if (Object.values(clean).some((v) => !fold(v).startsWith(stem))) {
          this.log.warn(`name forms of ${sheet.name} look wrong, not kept: ${JSON.stringify(clean)}`);
          continue;
        }
        sheet.nameForms = clean;
        done.push(s);
        this.log.log(`name forms of ${sheet.name}: ${Object.values(clean).join(', ')}`);
      } catch (e) {
        this.log.warn(`name forms of ${sheet.name} failed: ${(e as Error).message}`);
      }
    }
    await this.mechanics.keepSheets(l, done);
  }

  /** Has this goal of the heroes really been done (or, asked so, lost for good), by what happened up to and in this exchange? Asked on its own, like a chapter's goal. */
  private async confirmed(ctx: GameContext, exchange: string, goal: string, lost = false): Promise<boolean> {
    try {
      const seen = { ...ctx, recent: [...ctx.recent, { speakerName: 'Ostatnia wymiana', text: exchange }] };
      const check = await this.llm.json(chapterCheckSchema, lost ? goalLostMessages(seen, goal) : chapterCheckMessages(seen, goal), { temperature: 0, maxTokens: 200 });
      const ok = check.reached && check.evidence.trim().length >= 12;
      this.log.log(`goal check "${goal}": ${ok ? (lost ? 'lost' : 'done') : 'still open'} (${check.evidence.trim() || 'no evidence'})`);
      return ok;
    } catch (e) {
      this.log.warn(`goal check failed: ${(e as Error).message}`);
      return false;
    }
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

  /** The books of one turn, before the scribe: what changed hands, which goals the story closed, who joined or left the heroes, each proven by a quote of this turn. When the accountant fails, nothing of it changes. */
  private async settle(l: Loaded, turnId: string, ctx: GameContext, exchange: string, turn: PlayerTurn): Promise<void> {
    const t0 = Date.now();
    let books: Ledger;
    try {
      books = await this.llm.json(ledgerSchema, ledgerMessages(ctx, turn), { temperature: 0.1, maxTokens: 500 });
    } catch (e) {
      this.log.warn(`ledger failed, no money, things, goals or companions change this turn: ${(e as Error).message}`);
      return;
    }
    books = elixirsBooked(books, l.bundle.ruleset.elixirs);
    const said = { '1': '', '2': '', [String(turn.seat)]: turn.said } as Record<'1' | '2', string>;
    const goals = (l.campaign.goals ?? []).map((g) => ({ ...g }));
    // The chapter's goal on the screens, while it is open, is goal 0 to the books.
    const objective = tableGoals(l.campaign, l.bundle.campaign.pack).find((g) => g.id === 0);
    const { accepted, rejected } = verifyLedger(books, { said, narration: turn.narration, using: turn.using ? (String(turn.seat) as '1' | '2') : undefined }, { openGoals: [...(objective ? [0] : []), ...goals.filter((g) => !g.done).map((g) => g.id)], present: l.campaign.npcsPresent ?? [], companions: l.campaign.companions ?? [], maxCompanions: MAX_COMPANIONS });
    const count = Object.values(accepted).reduce((n, list) => n + list.length, 0);
    this.log.log(`ledger in ${((Date.now() - t0) / 1000).toFixed(1)}s: ${count} accepted, ${rejected.length} dropped${count ? ` ${JSON.stringify(accepted)}` : ''}`);
    for (const r of rejected) this.log.log(`ledger entry dropped (${r.why}): ${JSON.stringify(r.entry)}`);
    await this.mechanics.settleTrades(l, turnId, accepted.elixirs, accepted.coins.map((c) => ({ seat: c.seat, delta: c.delta, reason: c.evidence })), accepted.items, { seat: String(turn.seat) as '1' | '2', said: turn.said });
    const patch: Partial<Campaign> = {};
    // A goal the story shows done still gets the second look, asked on its own: the books quote a line, the check reads the whole story so far.
    const reachedAt = new Date().toISOString();
    for (const done of accepted.goalsDone) {
      // Reached, the chapter's goal joins the reached ones under its own text; the chapter itself closes on its own check.
      if (done.id === 0) {
        if (objective && (await this.confirmed(ctx, exchange, objective.text))) goals.push({ id: Math.max(0, ...goals.map((x) => x.id)) + 1, kind: 'main', text: objective.text, done: true, doneAt: reachedAt }), (patch.goals = goals);
        continue;
      }
      const g = goals.find((x) => x.id === done.id)!;
      if (await this.confirmed(ctx, exchange, g.text)) Object.assign(g, { done: true, doneAt: reachedAt }), (patch.goals = goals);
    }
    // A goal the story made impossible ("Straciliście kod dostępu") is struck out, not left hanging: the same second look, asked whether it is lost for good.
    for (const lost of accepted.goalsLost) {
      const g = goals.find((x) => x.id === lost.id)!;
      if (await this.confirmed(ctx, exchange, g.text, true)) Object.assign(g, { done: true, lost: true, doneAt: reachedAt }), (patch.goals = goals);
    }
    if (accepted.companions.length) {
      const party = new Set(l.campaign.companions ?? []);
      for (const c of accepted.companions) {
        if (c.join) party.add(c.npc);
        else party.delete(c.npc);
        this.log.log(`${c.npc} ${c.join ? 'joins' : 'parts with'} the heroes: ${c.evidence}`);
      }
      patch.companions = [...party];
    }
    if (Object.keys(patch).length) {
      await this.campaigns.update(l.campaign.id, patch);
      Object.assign(l.campaign, patch);
    }
  }

  /** The books alone, after a question the GM answered in the story; the table sees what they changed. */
  private async books(l: Loaded, turnId: string, exchange: string, turn: PlayerTurn): Promise<void> {
    try {
      await this.settle(l, turnId, await this.session.context(l), exchange, turn);
      await this.session.broadcast(l.campaign.id);
    } catch (e) {
      this.log.warn(`ledger after a question failed: ${(e as Error).message}`);
    }
  }

  /** Where the heroes are when the exchange ends: staying (no move), one of the places they may go to, or a new place. Falls back to the scribe's moveTo and newPlace when the question fails. */
  private async where(l: Loaded, turnId: string, ctx: GameContext, exchange: string, scribe: Aftermath): Promise<Pick<Aftermath, 'moveTo' | 'newPlace'>> {
    const here = l.campaign.locationId;
    const ids = ctx.places.filter((p) => p !== here);
    const places = ids.map((p) => l.bundle.campaign.locations.find((x) => x.id === p)).filter((x): x is Location => !!x);
    try {
      const asked = whereMessages(ctx, exchange, places);
      const w = await this.llm.json(whereSchema(places.map((p) => p.id)), asked, { temperature: 0.1, maxTokens: 700 });
      this.keep(l, turnId, 'where', asked, w);
      this.log.log(`where at ${here}: ${w.where}${w.where === 'new' ? ` (${w.newPlace[0]?.name ?? 'no place given'})` : ''}${w.evidence ? `: ${w.evidence}` : ''}`);
      if (w.where === 'stay') return { moveTo: null, newPlace: [] };
      if (w.where !== 'new') return { moveTo: w.where, newPlace: [] };
      return { moveTo: null, newPlace: w.newPlace.length ? w.newPlace : scribe.newPlace };
    } catch (e) {
      this.log.warn(`where failed, the scribe's move stands: ${(e as Error).message}`);
      return { moveTo: scribe.moveTo, newPlace: scribe.newPlace };
    }
  }

  /** Every question about the turn's consequences with its answer, one JSON line per question in logs/scribe/<campaign>.jsonl, so a wrong move or a lost person can be replayed later exactly as the model saw it. */
  private keep(l: Loaded, turnId: string, kind: string, messages: unknown, output: unknown): void {
    if (!config.scribeLog) return;
    const line = `${JSON.stringify({ at: new Date().toISOString(), campaign: l.campaign.id, turn: turnId, here: l.campaign.locationId, model: config.llmModel, kind, messages, output })}\n`;
    void mkdir(config.scribeLog, { recursive: true })
      .then(() => appendFile(join(config.scribeLog, `${l.campaign.id}.jsonl`), line))
      .catch((e: Error) => this.log.warn(`scribe log failed: ${e.message}`));
  }

  async aftermath(l: Loaded, turnId: string, exchange: string, turn?: PlayerTurn): Promise<void> {
    let a: Aftermath;
    let ctx: GameContext;
    // Who the books part from the heroes this turn: on a move in the same turn they stay at the old place.
    let parted = new Set<string>();
    try {
      ctx = await this.session.context(l);
      if (turn) {
        const before = l.campaign.companions ?? [];
        // The books failing to save (a dropped connection) costs this turn's books, never the scribe's part of it.
        await this.settle(l, turnId, ctx, exchange, turn).catch((e: Error) => this.log.warn(`ledger settle failed, the scribe goes on: ${e.message}`));
        parted = new Set(before.filter((n) => !(l.campaign.companions ?? []).includes(n)));
        ctx = { ...ctx, companions: l.campaign.companions ?? [] };
      }
      const asked = aftermathMessages(ctx, exchange);
      a = await this.llm.json(aftermathSchema, asked, { temperature: 0.2, maxTokens: 1200 });
      this.keep(l, turnId, 'scribe', asked, a);
    } catch (e) {
      this.log.warn(`aftermath failed: ${(e as Error).message}`);
      return;
    }
    // Where the scribe says the heroes are, before the code checks it: a move lost on the way shows up here.
    this.log.log(`scribe at ${l.campaign.locationId}: moveTo ${a.moveTo ?? 'null'}, newPlace ${a.newPlace.map((p) => p.name).join(' | ') || 'none'}, present ${a.npcsPresent.join(', ') || 'nobody'}`);
    // Where the heroes went is asked on its own (not in a fight): the scribe's answer stays only when that question fails.
    if (!ctx.encounter) a = { ...a, ...(await this.where(l, turnId, ctx, exchange, a)) };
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
    const npcIds = new Set(l.bundle.campaign.npcs.map((n) => n.id));
    // A seat with no hero in the story (an empty chair) gets no bond; the party's attitude moves for "all".
    const heroSeats = new Set(l.seats.filter(inStory).map((x) => String(x.seatNo)));
    for (const r of a.relations) {
      if (!npcIds.has(r.npc) || (r.delta === 0 && !r.kind)) continue;
      const change = { ...r, seat: r.seat !== 'all' && !heroSeats.has(r.seat) ? ('all' as const) : r.seat };
      const cur = await this.npcStates.findOne({ where: { campaignId: id, npcId: r.npc } });
      const next = applyRelation({ attitude: cur?.attitude ?? l.bundle.campaign.npcs.find((n) => n.id === r.npc)!.attitude, bonds: cur?.bonds ?? {} }, change);
      await this.npcStates.upsert({ campaignId: id, npcId: r.npc, met: true, attitude: next.attitude, bonds: next.bonds }, ['campaignId', 'npcId']);
      await this.events.save(this.events.create({ campaignId: id, turnId, type: 'relation', payload: change }));
      if (change.kind) this.log.log(`bond of ${r.npc} with seat ${change.seat}: ${change.kind} (${r.reason})`);
    }
    const patch: Partial<Campaign> = {};
    // New goals join at the end (a quest the scribe still writes into the journal is a side goal too); reached ones were struck out by the books.
    const goals = (l.campaign.goals ?? []).map((g) => ({ ...g }));
    let goalsChanged = false;
    const fresh = [...a.goals, ...a.journal.filter((j) => j.kind === 'quest').map((j) => ({ kind: 'side' as const, text: j.text }))];
    for (const g of fresh) {
      const text = g.text.trim().replace(/\s+/g, ' ').replace(/[.!]+$/, '');
      if (!text || nearDuplicate(text, goals.map((x) => x.text))) continue;
      // A chapter's goal from the GM's notes is not the heroes' own; copied in, it hangs open even after the chapter (or the story) closed. The chapter's own goal for the screens is already there, as the main one.
      const chapterGoals = l.bundle.campaign.pack.chapters.flatMap((c) => [c.goal, ...(c.objective ? [c.objective] : [])]);
      if (nearDuplicate(text, chapterGoals) || chapterGoals.some((c) => fold(c).startsWith(fold(text)))) {
        this.log.log(`goal dropped, it is a chapter goal copied from the notes: ${text}`);
        continue;
      }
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
    // A defeat already carried the heroes to a refuge (the rules do it before the story is told): the exchange happened where they fought, and they arrive at the refuge with only those the story brings along.
    const carried = await this.events.findOne({ where: { campaignId: id, turnId, type: 'move' }, order: { id: 'DESC' } });
    const fought = carried?.payload.why === 'defeat' && carried.payload.from ? String(carried.payload.from) : null;
    // A lasting mark on the place where the exchange happened (before any move): the next visitor finds it there.
    const here = fought ?? l.campaign.locationId;
    const mark = a.placeChange?.trim().replace(/\s+/g, ' ');
    if (here && mark) {
      const notes = l.campaign.placeNotes?.[here] ?? [];
      if (!nearDuplicate(mark, notes)) {
        patch.placeNotes = { ...(l.campaign.placeNotes ?? {}), [here]: [...notes, /[.!?…]$/.test(mark) ? mark : `${mark}.`].slice(-PLACE_NOTES) };
        await this.events.save(this.events.create({ campaignId: id, turnId, type: 'place', payload: { location: here, text: mark } }));
      }
    }
    if (here && a.milestone?.trim()) happened.push({ kind: 'milestone', text: a.milestone.trim() });
    // A deed people will talk about: remembered with its witnesses (those who were here) and how far the word goes, so the GM brings it back when they meet the heroes again or the news gets ahead of them.
    const deed = a.deed?.text.trim().replace(/\s+/g, ' ');
    if (deed) {
      const before = await this.events.find({ where: { campaignId: id, type: 'deed' }, order: { id: 'DESC' }, take: 10 });
      if (!nearDuplicate(deed, before.map((e) => String(e.payload.text)))) {
        const witnesses = [...new Set(a.deed!.witnesses)].filter((w) => npcIds.has(w) && (l.campaign.npcsPresent.includes(w) || a.npcsPresent.includes(w)));
        await this.events.save(this.events.create({ campaignId: id, turnId, type: 'deed', payload: { text: deed, witnesses, loud: a.deed!.loud, place: here, day: l.campaign.gameDay ?? null } }));
        this.log.log(`deed remembered (loud ${a.deed!.loud}, seen by ${witnesses.join(', ') || 'nobody'}): ${deed}`);
      }
    }
    if (here && happened.length) patch.placeLog = logPlace(l.campaign.placeLog ?? {}, here, happened);
    let to = fought ? l.campaign.locationId : a.moveTo && a.moveTo !== l.campaign.locationId ? await this.destination(l, a.moveTo) : null;
    // The scribe sees places by id, and takes "a sleeping capsule behind the bar" for the capsule 31-17 two floors up: a place that is not next door is gone to only when the exchange names it.
    if (!fought && to && here) {
      const from = campaign.locations.find((x) => x.id === here);
      const target = campaign.locations.find((x) => x.id === to);
      if (from && target && !from.exits.includes(target.id) && !target.exits.includes(from.id) && !callsPlace(exchange, target.name)) {
        this.log.log(`move to ${to} dropped: not next to ${here} and the exchange does not name it`);
        to = null;
      }
    }
    let improvised = false;
    if (!to && here && a.newPlace[0]) improvised = !!(to = this.improvisePlace(l, a.newPlace[0], here, patch, await this.session.places(l)));
    // People the GM brought in join the cast (with a voice now, a portrait soon) and stand in the scene; so do those seen from the doorway of a new place (the innkeeper behind the counter). A role word ("karczmarka") means someone already known only among those here or where the heroes arrive: the innkeeper of the inn left behind is not the woman behind this counter.
    const at = to ?? here;
    const placed = Object.entries(l.campaign.whereabouts ?? {});
    const around = new Set([...(l.campaign.npcsPresent ?? []), ...placed.filter(([, w]) => w === at).map(([n]) => n)]);
    const elsewhere = new Set(placed.filter(([n, w]) => w !== at && !around.has(n)).map(([n]) => n));
    const joined = await this.extras.register(l, [...(improvised ? a.newPlace[0]!.people : []), ...a.extras, ...this.introductions(l, exchange)], { around, elsewhere, told: exchange });
    // What changed before the eyes gets drawn into the place's picture; a lasting mark stays in it. Not on the way out: the next place shows its own picture.
    const picture = a.picture?.trim();
    if (here && picture && !(to && to !== here)) this.sceneArt.request(id, { location: here, instruction: picture, lasting: !!patch.placeNotes });
    if (to && to !== here) {
      await this.sceneArt.left(id);
      l.campaign.sceneArt = { ...l.campaign.sceneArt, now: null };
      if (to !== l.campaign.locationId) {
        patch.locationId = to;
        await this.events.save(this.events.create({ campaignId: id, turnId, type: 'move', payload: { from: l.campaign.locationId, to } }));
      }
    }
    const whereabouts = { ...(l.campaign.whereabouts ?? {}) };
    const spoke = new Set(exchange.split('\n').map((line) => /^([\w:-]+): /.exec(line)?.[1]).filter(Boolean));
    const told = exchange.split('\n').map((line) => line.replace(/^[\w:-]+: /, '')).join('\n');
    // Who stays or parts is the story's word: the player's own line ("Ja zostaję z Juno") is a wish, and says nothing of who is left behind.
    const story = exchange.split('\n').filter((line) => !line.startsWith('seat:')).map((line) => line.replace(/^[\w:-]+: /, '')).join('\n');
    const moved = !!to && to !== here;
    // On the way to a new place the scribe likes to bring the old place's people along, or to take a stranger met there for someone of the cast (the trapper from the inn as one of the figures by a fire on the road). From a crowd, someone comes along only when the story says so: they spoke or were named in this exchange, or they were already there. One or two people who walk with the heroes (a guide, a friend) keep walking with them.
    const party = (l.campaign.npcsPresent ?? []).length <= 2;
    const present = [
      ...a.npcsPresent.filter((n) => {
        if (!npcIds.has(n)) return false;
        const npc = l.bundle.campaign.npcs.find((x) => x.id === n)!;
        // Someone new in the same place comes in only when the story brings them: they speak, their name is said, or their whole label ("starzec przy ogniu"). A role word alone is often said of a hero ("głos starca" of an old hero) or of anybody.
        // Someone the story shows walking out ("Kasimir wychodzi w deszczową noc") has gone, though the scribe still lists them.
        if (!moved) return !walksOff(exchange, npc) && (l.campaign.npcsPresent.includes(n) || spoke.has(n) || saysName(told, npc.given ?? npc.name.split(' ')[0]!) || saysLabel(told, npc.stranger));
        // "Zostawiając Olava i chłopca przy ognisku": whoever the story leaves behind stays at the old place, whatever the scribe says; so does a companion the books parted from the heroes this turn.
        if (leftBehind(story, npc) || parted.has(n)) return false;
        // Someone the GM brought in on the way (the guard at the gate, the men by a fire) belongs to that place: they come along only when the story says they go with the heroes, or they talk as one of those who go.
        if (n.startsWith('x-') && whereabouts[n] !== to) return comesAlong(told, npc) || goesWith(ownWords(exchange, n));
        if (party && l.campaign.npcsPresent.includes(n)) return true;
        // A role word ("karczmarka") brings along someone who was with the heroes; anyone else has to speak or be named to be at the new place.
        return whereabouts[n] === to || spoke.has(n) || (l.campaign.npcsPresent.includes(n) && mentions(told, npc)) || saysName(told, npc.given ?? npc.name.split(' ')[0]!);
      }),
      ...joined,
    ];
    if (moved) {
      // Back in a place: those the heroes left there are still there (the scribe only sees who the story names).
      for (const [n, at] of Object.entries(whereabouts)) if (at === to && npcIds.has(n)) present.push(n);
    } else {
      // The scribe tends to list only those who took part in the exchange. Someone the narration did not even mention has not left: they stay. Someone it mentioned and the scribe dropped did walk off, somewhere unknown, not to wait here.
      for (const n of l.campaign.npcsPresent) {
        if (present.includes(n)) continue;
        const npc = l.bundle.campaign.npcs.find((x) => x.id === n);
        // Who spoke in the exchange is here; who was not even mentioned has not left.
        if (npc && !walksOff(exchange, npc) && (spoke.has(n) || !mentions(told, npc))) present.push(n);
        else delete whereabouts[n];
      }
    }
    // Those who travel with the heroes (Elian on the road to his village) go along from place to place, whatever the scribe lists, until the story leaves them behind or they take leave. Who joins them is the books' word, quoted from the turn.
    const companions = new Set((l.campaign.companions ?? []).filter((n) => npcIds.has(n)));
    for (const n of [...companions]) {
      const npc = l.bundle.campaign.npcs.find((x) => x.id === n)!;
      if (leftBehind(story, npc)) {
        companions.delete(n);
        this.log.log(`${n} parts with the heroes`);
      } else if (!present.includes(n)) present.push(n);
    }
    patch.companions = [...companions];
    patch.npcsPresent = [...new Set(present)];
    const now = to ?? here;
    if (now) for (const n of patch.npcsPresent) whereabouts[n] = now;
    patch.whereabouts = whereabouts;
    this.extras.paintMissing(l);
    await this.declineHeroes(l);
    // The story changed how someone here looks: the GM hears it from now on, and their portrait is repainted beside the story.
    for (const c of a.looks) if (patch.npcsPresent.includes(c.npc)) await this.looks.change(l, c.npc, c.look, c.change);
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

/** A player's turn as the books read it: who spoke, their own words, the GM's lines ("speaker: text"), and whether the rules already let their hero use an elixir. */
type PlayerTurn = { seat: SeatNo; said: string; narration: string; using?: boolean };

/** Whether the text names this character in any form: their id (usually the short name), their name or a part of it, their stranger label, an alias ("Jorunn", "Jorunn Frosthild", "karczmarka", "Ambrela" for "Ambrel"). */
export function mentions(text: string, npc: { id: string; name: string; stranger?: string; aliases: string[] }): boolean {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const stems = [npc.id, npc.name, npc.stranger ?? '', ...npc.aliases]
    .flatMap((x) => x.toLowerCase().match(/\p{L}+/gu) ?? [])
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w))
    .map((w) => w.slice(0, Math.max(4, w.length - 2)));
  return stems.some((stem) => words.some((w) => w.startsWith(stem)));
}

/** Words that leave someone behind: "zostawiając", "zostaje", "pozostają", "żegna". */
const STAYS = /(?<!\p{L})(?:po)?(?:zostaw|zostaj|zostal|zosta[łn]|żegn)\p{L}*/iu;

/** Words of going along with the heroes: "idzie z wami", "rusza za nimi", "towarzyszy", "prowadzi was", "idzie przed wami", "wskazuje wam drogę". */
const ALONG = /(?<!\p{L})(?:(?:idzie|idą|szedł|szła|szli|rusza|ruszają|ruszył\p{L}*|podąża\p{L}*|wędruje|wędrują|jedzie|jadą)\s+(?:\p{L}+\s+)?(?:z|za)\s+(?:wami|nami|nimi|nim|nią|tobą|bohater\p{L}*)|towarzysz\p{L}*|prowadzi\s+(?:was|ich|cię|ciebie|nas)|dołącza\p{L}*|razem\s+ze?(?!\p{L})|ze\s+sobą|przed\s+(?:wami|tobą|nimi)|wskazuj\p{L}*\s+(?:wam\s+|ci\s+)?drog\p{L}*)/iu;

/** What a portrait prompt says of the person's look, without its background, light and style: "An elderly man with a long beard and a pointed hat." */
export function looks(portrait: string): string {
  return portrait
    .split(/(?<=\.)\s+/)
    .filter((s) => s.trim() && !/background|lighting|light |style|portrait|painting|illustration|framing|close-up/i.test(s))
    .slice(0, 2)
    .join(' ')
    .replace(/\.$/, '');
}

/** A hero going somewhere: "idę", "wychodzimy", "ruszam". */
const GOING = /(?<!\p{L})(?:idę|idziemy|wychodzę|wychodzimy|ruszam|ruszamy|wyruszam|wyruszamy|jadę|jedziemy|wracam|wracamy|wędruję|wędrujemy|schodzę|schodzimy|wchodzę|wchodzimy|udaję\s+się|udajemy\s+się)(?!\p{L})/iu;

/** At most this many people travel with the heroes. */
const MAX_COMPANIONS = 3;

/** Tells whether the story takes this person along with the heroes: a sentence that mentions them also says they go with them, or a hero goes somewhere with them ("idę z Elianem do wozu"). */
export function comesAlong(text: string, npc: { id: string; name: string; stranger?: string; given?: string; family?: string; aliases: string[] }): boolean {
  const after = (s: string, re: RegExp) => [...s.matchAll(re)].some((m) => calls(m[1]!, npc));
  return text.split(/(?<=[.!?…])\s+|\n/u).some((s) => (ALONG.test(s) && mentions(s, npc)) || after(s, TAKES) || (GOING.test(s) && after(s, /(?<!\p{L})ze?\s+(\p{L}+)/giu)));
}

/** Taking a person along ("zabieram Eliana ze sobą"); "zabieram miski" at someone's request takes only the bowls. */
const TAKES = /(?<!\p{L})zabier\p{L}*\s+(?:ze\s+sobą\s+)?(\p{L}+)/giu;

/** Whether one word calls this very person: their name, or the first word of how strangers know them ("dziewczyna" of "Dziewczyna z kapsuły"), not the rest of that label ("kapsuły"), which names a place. */
function calls(word: string, npc: { name: string; stranger?: string; given?: string; family?: string; aliases: string[] }): boolean {
  const first = (x: string | undefined) => x?.toLowerCase().match(/\p{L}+/u)?.[0];
  const names = [npc.given, npc.family, first(npc.name), first(npc.stranger), ...npc.aliases.filter((a) => /^\p{Lu}/u.test(a)).flatMap((a) => a.toLowerCase().match(/\p{L}+/gu) ?? [])];
  const w = word.toLowerCase();
  return names.some((n) => !!n && n.length >= 3 && !STOP_WORDS.has(n.toLowerCase()) && w.startsWith(n.toLowerCase().slice(0, Math.max(3, n.length - 2))));
}

/** Tells whether the story leaves this person behind: a sentence that mentions them also says they stay or are left. */
/** Someone the story says is gone: "Nie ma już głosu Ilse", "nie ma tu Wita". The person comes within two words after it, so "Juno, nie ma już czasu" says nothing of Juno. */
const GONE = /(?<!\p{L})nie\s+ma\s+(?:(?:już|tu|tam|nigdzie|obok|przy\s+was|z\s+wami)\s+)*(\p{L}+(?:\s+\p{L}+)?)/giu;

/** Staying with someone ("zostaję z Juno", "zostaje z nią przy ladzie"): the one stayed with is not left behind. */
const STAYS_WITH = /(?<!\p{L})(?:po)?(?:zostaj|zosta[łn])\p{L}*\s+ze?\s+\p{L}+(?:\s+\p{L}+)?/giu;

/** Tells whether a text names a place: the first word of its name in any declined form ("baru" for "Bar Pod Rurą") and every number in it ("31-17"), so a sleeping capsule is not "Kapsuła 31-17". */
export function callsPlace(text: string, name: string): boolean {
  const tokens = (x: string): string[] => fold(x).match(/[\p{L}\d]+(?:-\d+)*/gu) ?? [];
  const parts = tokens(name);
  const first = parts.find((p) => /^\p{L}/u.test(p));
  const numbers = parts.filter((p) => /^\d/.test(p));
  const words = tokens(text);
  const stem = first ? first.slice(0, Math.max(3, first.length - 2)) : '';
  return (!first || words.some((w) => w.startsWith(stem))) && numbers.every((n) => words.includes(n));
}

type Person = { id: string; name: string; given?: string; stranger?: string; aliases: string[] };

/** Whether a text calls someone by name (given or first name, a capitalised alias), by their stranger label, or by its role words before any "z", "od", "przy" ("strażnik" of "Stary strażnik", "dziewczyna" of "Dziewczyna z kapsuły 31-20"). A word of what follows is not them: "Kapsuła pozostaje ciemna" says nothing of the girl from the capsule. */
function named(text: string, npc: Person): boolean {
  if (saysOwnName(text, npc) || saysLabel(text, npc.stranger)) return true;
  const head = (npc.stranger ?? '').toLowerCase().split(/\s+(?:z|ze|od|w|we|na|przy|spod|pod|do|u|po)\s+/u)[0]!;
  const stems = (head.match(/\p{L}+/gu) ?? []).filter((w) => w.length >= 4 && !STOP_WORDS.has(w)).map((w) => w.slice(0, Math.max(4, w.length - 2)));
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  return stems.some((stem) => words.some((w) => w.startsWith(stem)));
}

export function leftBehind(text: string, npc: Person): boolean {
  return text.split(/(?<=[.!?…])\s+|\n/u).some((s) => {
    const rest = s.replace(STAYS_WITH, ' ');
    return (STAYS.test(rest) && named(rest, npc)) || [...s.matchAll(GONE)].some((m) => named(m[1]!, npc));
  });
}

/** Words of walking out of the place: "wychodzi", "odchodzi", "wybiega", "znika za drzwiami". "Przed wyjściem" and a smile gone from a face are no one leaving. */
const LEAVES = /(?<!\p{L})(?:wychodzi|wychodzą|wyszedł|wyszła|wyszli|odchodzi|odchodzą|odszedł|odeszła|odeszli|wybiega|wybiegają|wybiegł\p{L}*|odjeżdża|odjeżdżają|odjechał\p{L}*|oddala\s+się|oddalają\s+się|znika\s+(?:w|za|na)(?!\p{L}))(?!\p{L})/iu;
/** Going with the heroes, so not away from them: "wychodzi z wami", "razem z nimi", "przed wami". */
const WITH_HEROES = /(?<!\p{L})(?:ze?\s+(?:wami|nami|tobą|nimi|bohater\p{L}*)|razem|za\s+(?:wami|tobą))(?!\p{L})/iu;

/** Tells whether the story shows someone walk out of the place and not come back in the same exchange: the last word about them decides ("Kasimir wychodzi w deszczową noc"); their own later line or a mention without leaving ("Kasimir wraca") means they are here. Only the story counts, not the players' lines. Watching someone go is not going: the leaving has to be in the same part of the sentence as the person. */
export function walksOff(exchange: string, npc: Person): boolean {
  let off = false;
  for (const line of exchange.split('\n')) {
    const speaker = /^([\w:-]+): /.exec(line)?.[1];
    if (speaker?.startsWith('seat:')) continue;
    if (speaker === npc.id) {
      off = false;
      continue;
    }
    for (const sentence of line.replace(/^[\w:-]+: /, '').split(/(?<=[.!?…])\s+/u)) {
      const parts = sentence.split(/[,;:]|\s(?:a|ale|gdy|kiedy|jak|podczas)\s/u).filter((p) => named(p, npc));
      if (parts.length) off = parts.some((p) => LEAVES.test(p) && !WITH_HEROES.test(p));
    }
  }
  return off;
}

/** Tells whether a text calls someone by their whole stranger label ("stary strażnik"), each word in any declined form, in order and side by side. */
export function saysLabel(text: string, label: string | undefined): boolean {
  const parts = fold(label ?? '').match(/\p{L}+/gu) ?? [];
  if (!parts.length) return false;
  const stem = (w: string) => w.slice(0, Math.max(3, w.length - 2));
  const words = fold(text).match(/\p{L}+/gu) ?? [];
  return words.some((_, i) => parts.every((p, k) => words[i + k]?.startsWith(stem(p))));
}

/** Someone who talks as one of those on the way ("Jeśli pójdziemy tą drogą…", "Idę z wami", "Ruszajmy"): they go where the heroes go, though nobody says it of them. A goodbye ("Szerokiej drogi") has none of these. */
const WE_GO = /(?<!\p{L})(?:pójdziemy|idziemy|chodźmy|ruszajmy|ruszamy|jedziemy|jedźmy|pojedziemy|zejdziemy|schodzimy|zjeżdżamy|zjedziemy|wejdziemy|wchodzimy|(?:idę|pójdę|jadę|pojadę)\s+z\s+(?:wami|tobą))(?!\p{L})/iu;

export function goesWith(own: string): boolean {
  // "Nie pójdziemy z wami" is staying.
  return WE_GO.test(own.replace(/(?<!\p{L})nie\s+\p{L}+/giu, ''));
}

/** What one speaker said in an exchange ("x-celnik: …" lines), as one text. */
function ownWords(exchange: string, speaker: string): string {
  return exchange.split('\n').filter((line) => line.startsWith(`${speaker}: `)).map((line) => line.slice(speaker.length + 2)).join('\n');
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

