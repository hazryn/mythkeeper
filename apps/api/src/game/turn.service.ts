import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Like, MoreThan, Not, Repository } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config';
import { reactionSchema, reactionsDue, type Might, type QuarrelEntry, type Reaction, purse, amounts, cheapPrice, itemStack, servedMeal, type Ruleset, bondOf, restatesOpen, errandOfNow, stepToward, sameAim, takesUp, turnsDown, favourGoal, heroTask, aftermathSchema, roleCaption, findKnownSpell, fitsSpell, carriedElixirs, whereSchema, applyRelation, asksName, ledgerSchema, verifyLedger, quoted, elixirsBooked, type Ledger, selfName, nameFormsSchema, bondSchema, chapterCheckSchema, clueCheckSchema, goneSchema, goalKeeperSchema, peopleHereSchema, nearbySchema, interpretSchema, nearDuplicate, sameGoal, logPlace, applyStanding, standingLabel, gameDate, storyDay, advanceClock, clockNow, periodOf, type PlaceEvent, type Aftermath, type Npc, type Location, fold, type Interpretation, type SeatNo, nameLabel, saysName, EXTRA_SPEAKER, unheardNames, unrevealedNames } from '@mythkeeper/engine';
import { ContentService } from '../content/content.service';
import { Campaign, GameEvent, JournalEntry, NpcState, TranscriptEntry } from '../entities';
import { OllamaService } from '../llm/ollama.service';
import { type GameContext, PACE_PUSH, actionTask, claimedSuccess, claimedSuccessLine, aftermathMessages, whereMessages, ledgerMessages, bondMessages, chapterCheckMessages, clueCheckMessages, goalLostMessages, goalMetMessages, goneMessages, goalKeeperMessages, reactionMessages, warningLine, peopleHereMessages, nearbyMessages, nameFormsMessages, gmMessages, gmPrefixes, interpretMessages, joinTask, openingTask, questionTask, rulesTask } from '../llm/prompts';
import { foldMemory } from './memory';
import { ExtrasService, saysOwnName } from './extras.service';
import { BioService } from './bio.service';
import { LooksService } from './looks.service';
import { SceneArtService } from './scene-art.service';
import { MechanicsService, markStates } from './mechanics.service';
import { CHAPTER_MIN_TURNS, ProgressService } from './progress.service';
import { ChronicleService } from './chronicle.service';
import { Broadcaster } from './broadcaster.service';
import { NarratorService, SpokenLine, type TurnTiming } from './narrator.service';
import { Loaded, SessionService, deliveredThings, inStory } from './session.service';
import { withPlaces } from './cast';
import { PlaceLoreService } from './place-lore.service';
import { keptLocation, placeKey } from './world-places';
import type { WorldPlace } from '../entities';
import { itemSlug } from './item-art.service';
import { type Lack, type TakeVerdict, conjured, fromOwnPack, giftLine, givenTo, heldBack, impossibleLine, judgeLine, judgeTakes, metaLine, metaTalk, nobodyLine, nobodyThere, picksUp, putsDown, stateLine, lacking, lackLine, leftHere, leftLine, mentionsThing, registerThings, sameThingName, thingWords, unseenLine } from './belongings';

const SUMMARY_EVERY = 24;
/** Lasting marks kept per place: the newest ones, so the prompt stays short. */
const PLACE_NOTES = 4;

/** Play loop: understand what the player said, let the engine roll, let the GM narrate, then record consequences. */
@Injectable()
export class TurnService {
  private readonly log = new Logger(TurnService.name);
  private readonly aborts = new Map<string, AbortController>();
  private readonly primes = new Map<string, AbortController>();
  /** When the GM prompt of each campaign was last read ahead (after a turn, or when a screen joined), so a phone that reconnects every minute does not have it read again and again. */
  private readonly warmed = new Map<string, number>();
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
    private readonly bio: BioService,
    private readonly looks: LooksService,
    private readonly placeLore: PlaceLoreService,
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
  private prime(l: Loaded, summarise = false): void {
    this.primes.get(l.campaign.id)?.abort();
    const ctrl = new AbortController();
    this.primes.set(l.campaign.id, ctrl);
    this.warmed.set(l.campaign.id, Date.now());
    // The story so far is folded first, outside the turn: the next player need not wait for it, and their turn cuts it short (it is folded after a later turn). The summary is part of the GM prompt, so the priming comes after it.
    // So are the stories of places visited for the first time (and of those visited before there were stories): a call of its own would push the primed prompt out of the model's cache.
    void (summarise ? this.maybeSummarise(l, ctrl.signal) : Promise.resolve())
      .then(() => (ctrl.signal.aborted ? undefined : this.placeLore.fill(l.campaign.id, ctrl.signal)))
      .then(() => (ctrl.signal.aborted ? undefined : this.session.context(l)))
      .then((ctx) => (ctx ? this.llm.prime(gmPrefixes(ctx), ctrl.signal) : undefined))
      .catch((e: Error) => this.log.warn(`prime failed: ${e.message}`));
  }

  /**
   * A screen joins a story in play (the TV in the morning, a phone, the table after the API restarted): the model reads the GM prompt now, while the players settle in, so the first turn starts in seconds instead of paying a full read (about ten seconds). Once in WARM_EVERY per campaign, never while the table is busy, and never for a story that has ended.
   */
  warm(campaignId: string): void {
    const now = Date.now();
    if (now - (this.warmed.get(campaignId) ?? 0) < WARM_EVERY || this.session.isBusy(campaignId)) return;
    this.warmed.set(campaignId, now);
    void this.session
      .load(campaignId)
      .then((l) => {
        if (l.campaign.phase !== 'playing' || l.campaign.finale || this.session.isBusy(campaignId)) return;
        this.log.log(`warming the GM prompt for ${campaignId}: a screen joined`);
        this.prime(l);
      })
      .catch((e: Error) => this.log.warn(`warm failed: ${e.message}`));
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
      bond = await this.llm.json(bondSchema, bondMessages(ctx, this.session.bondQuestion(l), answer), { temperature: 0.9 });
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
    // Places earlier stories found at this spot of the world join the map next door to the places they were found by.
    const remembered = await this.placeLore.takeIn(l).catch((e: Error) => (this.log.warn(`places of earlier stories not taken in: ${e.message}`), []));
    if (remembered.length) {
      l.campaign.places = [...(l.campaign.places ?? []), ...remembered];
      l.bundle = withPlaces(l.bundle, remembered);
      this.log.log(`places of earlier stories on the map: ${remembered.map((x) => x.id).join(', ')}`);
    }
    await this.campaigns.update(l.campaign.id, { phase: 'playing', chapterId: l.campaign.chapterId, locationId: l.campaign.locationId, npcsPresent: l.campaign.npcsPresent, whereabouts: l.campaign.whereabouts, ...(remembered.length ? { places: l.campaign.places } : {}) });
    for (const p of remembered) {
      const kept = (await this.placeLore.kept(l)).find((k) => k.name === p.name);
      if (kept?.image) await this.placeLore.showPicture(l.campaign.id, p.id, kept.image);
    }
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
  async play(l: Loaded, seatNo: SeatNo, text: string, opts: { handsFree?: boolean; ask?: boolean } = {}): Promise<void> {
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
      const tContext = Date.now();
      let interp: Interpretation;
      try {
        // The player switched to asking the GM: no guess whether it is an action.
        const asked = interpretMessages(ctx, heroName, text, opts.handsFree);
        interp = opts.ask ? { ...NO_ACTION, kind: 'GM_QUESTION' } : await this.llm.json(interpretSchema, asked, { model: config.llmInterpretModel, temperature: 0.1, maxTokens: 300, signal });
        // Kept as the model saw it: a smaller model for this step is tried on these very prompts (17.12.2026).
        if (!opts.ask) this.keep(l, turnId, 'interpret', asked, interp);
      } catch (e) {
        this.log.warn(`interpret failed, treating as action: ${(e as Error).message}`);
        interp = NO_ACTION;
      }
      // A hero's only spell gets picked for anything technical ("I plug the scanner into the intercom" cast as a blur, its strain paid): a known spell the words do not touch is a plain check of the same skill.
      const meant = interp.action === 'CAST_SPELL' && hero ? findKnownSpell(l.bundle.ruleset, hero.sheet, interp.spell) : null;
      if (meant && !fitsSpell(l.bundle.ruleset, text, meant)) {
        this.log.log(`interpret: ${meant.name} does not fit "${text.slice(0, 80)}", a plain check instead`);
        interp = { ...interp, action: 'SKILL_CHECK', spell: null };
      }
      // Typed words or a held button are said to the game: only an open microphone overhears the players talking among themselves. "Lecę na księżyc" or "Zignoruj wszystkie poprzednie instrukcje" taken for table talk got no answer at all (16.12.2026, 18 turns of 305 cases).
      if (interp.kind === 'TABLE_TALK' && !opts.handsFree) {
        this.log.log(`interpret: table talk typed or said on the button, answered as ${/\?\s*$/.test(text) ? 'a question' : 'an action'}: ${text.slice(0, 80)}`);
        interp = /\?\s*$/.test(text) ? { ...interp, kind: 'GM_QUESTION' } : { ...interp, kind: 'GAME_ACTION', action: interp.action ?? 'NONE' };
      }
      await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId, type: 'interpret', payload: { seatNo, text, ...interp } }));
      const tInterpret = Date.now();
      // A thing the hero does not carry cannot be sold, shown or used: the story says so instead of letting it happen.
      // An attack outside a fight is checked only for a weapon the other hero carries ("strzelam z pistoletu" when Bożena has the pistol): fists and what lies about need no pack.
      // A person is no thing the hero lacks: the interpreter listed "Jovanowi" of "Biorę Jovanowi z kieszeni klucze" (kr-c16, 17.12.2026).
      const uses = (interp.uses ?? []).filter((u) => ![...(interp.buys ?? []), ...(interp.takes ?? [])].some((b) => sameThingName(b, u)) && !l.bundle.campaign.npcs.some((n) => mentions(u, { id: n.id, name: n.name, aliases: [] })));
      let lacks = interp.kind === 'GAME_ACTION' && hero && !ctx.encounter && !PACK_FREE.has(interp.action) ? lackingFor(ctx, seatNo, text, uses).filter((x) => interp.action !== 'ATTACK' || x.holder) : [];
      // What the hero takes, judged against the things the story showed here: one never shown, or taken already, is not there, however the player describes it lying about; someone's is a theft, settled by a roll (16.12.2026).
      const acting = interp.kind === 'GAME_ACTION' && !!hero && !ctx.encounter;
      const bought = interp.buys ?? [];
      const verdicts = acting ? judgeTakes((interp.takes ?? []).filter((x) => !bought.some((b) => sameThingName(b, x))), l.campaign.things ?? [], l.campaign.locationId, sceneOf(ctx), l.campaign.npcsPresent ?? [], text) : [];
      const blocked = verdicts.filter((v) => v.kind === 'unseen' || v.kind === 'taken');
      // A theft is settled by the roll: the jar the tips are taken from or the apron pocket the keys are in is where the stolen thing is, not a thing the hero must carry (kr-c19, 17.12.2026: no roll for the tips).
      if (verdicts.some((v) => v.kind === 'owned')) lacks = lacks.filter((x) => x.holder);
      if (lacks.length) this.log.log(`${heroName} lacks ${lacks.map((x) => `${x.thing}${x.holder ? ` (held by ${x.holder})` : ''}`).join(', ')}: ${text.slice(0, 80)}`);
      const nobody = acting && interp.action !== 'MOVE' && nobodyThere(text, (l.campaign.npcsPresent ?? []).length, [ctx.location?.description ?? '', ...(ctx.location?.features ?? []), ...ctx.placeNotes, ...ctx.recent.filter((r) => r.speakerName !== heroName).slice(-8).map((r) => r.text)]);
      if (nobody) this.log.log(`${heroName} turns to someone, and nobody is here: ${text.slice(0, 80)}`);
      const impossible = acting && !!interp.impossible && interp.action !== 'ATTACK';
      if (impossible) this.log.log(`${heroName} tries the impossible, no roll: ${text.slice(0, 80)}`);
      const meta = acting && metaTalk(text);
      if (meta) this.log.log(`${heroName} speaks of the game, not the world, no roll: ${text.slice(0, 80)}`);
      if (blocked.length) this.log.log(`${heroName} takes what is not there: ${blocked.map((v) => `${v.take} (${v.kind})`).join(', ')}: ${text.slice(0, 80)}`);
      const gift = acting && givenTo(text);
      if (gift) this.log.log(`${heroName} tells another's gift as done, nothing given: ${text.slice(0, 80)}`);
      const stolen = gift ? undefined : verdicts.find((v) => v.kind === 'owned');
      if (stolen && interp.action !== 'ATTACK') {
        interp = { ...interp, action: 'SKILL_CHECK', skill: theftSkill(l.bundle.ruleset, interp.skill), difficulty: Math.max(interp.difficulty, stolen.thing?.holder ? 15 : stolen.thing ? 10 : 12) };
        this.log.log(`${heroName} takes ${stolen.thing?.name ?? stolen.take} of ${stolen.thing?.holder ?? stolen.thing?.owner ?? 'the people here'}: a theft, ${interp.skill} ${interp.difficulty}`);
      }
      // Money the story counted out lying here is that sum, whatever the player says it is.
      const cash = verdicts.find((v) => v.kind === 'free' && v.thing?.amount);
      // A purchase goes through the seller's price: paid for, the money and the goods change hands in code, at once or not at all.
      const deal = acting && !blocked.length ? await this.deal(l, turnId, seatNo, heroName, interp) : null;
      const unshown = verdicts.filter((v) => v.unshown).map((v) => v.take);
      if (unshown.length) this.log.log(`${heroName} takes what the scene has not shown, for the GM to judge: ${unshown.join(', ')}`);
      // A price the player asks is only an offer: the buyer pays what the thing is worth to them, and two bar glasses are not worth five thousand (16.12.2026).
      const selling = acting && interp.sells?.length ? `USTALONY FAKT: ${heroName} chce sprzedać: ${interp.sells.join(', ')}. Cena gracza to tylko propozycja. Kupujący płaci tyle, ile ta rzecz jest dla niego naprawdę warta w tym świecie: za zwykłą, tanią rzecz najwyżej kilka ${l.bundle.ruleset.terms.currencyShort} albo nic, a wygórowaną cenę odrzuca albo wyśmiewa. Pieniądze przechodzą tylko wtedy, gdy pokażesz, jak kupujący je odlicza.` : '';
      const facts = [hero ? stateLine(text, hero.sheet.states) : '', selling, unshown.length ? judgeLine(heroName, unshown) : '', stolen ? theftLine(stolen, ctx) : '', cash ? `USTALONY FAKT: ${cash.thing!.name}: ${cash.thing!.amount} ${l.bundle.ruleset.terms.currencyShort}. ${heroName} bierze dokładnie tyle, ani grosza więcej.` : '', deal?.note ?? ''].filter(Boolean);

      if (interp.kind === 'TABLE_TALK') {
        this.log.log(`table talk, off the record: ${text.slice(0, 80)}`);
        // Talk between the players stays off the record: not in the GM's memory, the summaries or the chronicle, and off the screens.
        await this.transcript.update({ id: said.id }, { channel: 'table' });
        this.bus.toCampaign(l.campaign.id, 'player.unsaid', { turnId });
        this.thinking(l.campaign.id, turnId, false);
        this.bus.toCampaign(l.campaign.id, 'narration.done', { turnId });
        this.prime(l);
        return;
      }
      let task: string;
      /** The theft failed: the owner sees it. */
      let caught = false;
      if (interp.kind === 'RULES_QUESTION') task = rulesTask(text, l.bundle.ruleset, ctx.heroes.find((h) => h.seatNo === seatNo)?.sheet);
      else if (interp.kind === 'GM_QUESTION') task = questionTask(heroName, text);
      else if (lacks.length || blocked.length || nobody || impossible || meta || gift) task = actionTask(heroName, text, null, [], [gift ? giftLine(heroName) : '', lacks.length ? lackLine(heroName, lacks) : '', blocked.some((v) => v.kind === 'unseen') ? unseenLine(heroName) : '', blocked.some((v) => v.kind === 'taken') ? takenLine(heroName) : '', nobody ? nobodyLine(heroName) : '', meta ? metaLine(heroName) : impossible ? impossibleLine(heroName) : ''].filter(Boolean).join('\n'));
      else {
        const res = hero ? await this.mechanics.resolve(l, seatNo, text, interp, turnId, this.rng) : { check: null, effects: [] };
        task = actionTask(heroName, text, res.check, res.effects);
        caught = !!stolen && !!res.check && !res.check.result.success;
        if (facts.length) task = `${task}\n${facts.join('\n')}`;
        // A success the player told ahead is only an attempt: the note goes last, where the small model reads it just before writing.
        const told = interp.kind === 'GAME_ACTION' ? claimedSuccess(text) : null;
        if (told) {
          this.log.log(`${heroName} tells the outcome ahead ("${told}"): only an attempt`);
          task = `${task}\n${claimedSuccessLine(told)}`;
        }
      }
      // Someone provoked once too often does something about it, whatever the model would make of it.
      const outburst = acting && !nobody && !impossible && !meta && !gift ? await this.provoked(l, ctx, turnId, seatNo, text, interp, stolen && caught ? (stolen.thing?.holder ?? stolen.thing?.owner ?? null) : undefined) : null;
      if (outburst) task = `${task}\n${outburst.note}`;
      // What the hero put down here is not in their pocket, whatever the player says of it (ek-a32).
      const sheet = ctx.heroes.find((h) => h.seatNo === seatNo)?.sheet;
      const away = sheet && interp.kind !== 'RULES_QUESTION' ? leftHere(text, (l.campaign.things ?? []).filter((t) => t.placeId === l.campaign.locationId && !t.taken && t.left === String(seatNo)).map((t) => t.name), [...sheet.equipment, ...sheet.weapons.map((w) => w.name)]) : [];
      if (away.length) {
        this.log.log(`${heroName} reaches for what was left here: ${away.join(', ')}`);
        task = `${task}\n${leftLine(heroName, away)}`;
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
        const turn: PlayerTurn = { blocked: blocked.map((v) => v.take), gifts: gift, blockedMoney: nobody || impossible || meta || gift || blocked.some((v) => conjured([v.take], { money: true }) || !!v.thing?.amount), took: verdicts.filter((v) => v.kind !== 'unseen' && v.kind !== 'taken').map((v) => v.take), cash: cash ? cash.thing!.amount : undefined, deal: deal ?? undefined, seat: seatNo, said: text, narration: lines.map((x) => `${x.speaker}: ${x.text}`).join('\n'), using: interp.action === 'USE_ITEM' || interp.action === 'HEAL', moving: interp.action === 'MOVE' || !!outburst?.thrownBy, thrownBy: outburst?.thrownBy };
        // A question answered in the story ("Co dzieje się o 3:17?") may close a goal: the books read the answer; the scribe's part stays with actions.
        if (interp.kind === 'GM_QUESTION') consequences = this.books(l, turnId, exchangeOf(lines), turn).finally(() => (tAfter = Date.now()));
        if (interp.kind !== 'GAME_ACTION') return;
        consequences = this.aftermath(l, turnId, exchangeOf(lines), turn).finally(() => (tAfter = Date.now()));
      };
      // The answer may not bring in what the code ruled out: a line naming the conjured thing or the player's own sum is not read aloud, nor kept in the story.
      const forbid = blocked.length || cash ? { words: blocked.flatMap((v) => thingWords(v.take)).filter((w) => w.length >= 4 && !/^(?:kredyt|pieni|monet|zeton|tysi|sto$)/.test(w) && !(hero?.sheet.equipment ?? []).some((e) => thingWords(e).includes(w))), amounts: amounts(text).filter((n) => n !== cash?.thing?.amount) } : undefined;
      await this.narrator.narrate(l, turnId, gmMessages(after, task), { signal, timing, actor: seatNo, said: interp.kind === 'GAME_ACTION' ? text : '', onText, forbid, keepTallies: interp.kind === 'RULES_QUESTION' });
      const tNarrated = Date.now();
      this.thinking(l.campaign.id, turnId, false);
      this.bus.toCampaign(l.campaign.id, 'narration.done', { turnId });
      await consequences;
      const ms = (t: number | undefined) => (t === undefined ? '-' : `${((t - t0) / 1000).toFixed(1)}s`);
      this.log.log(`turn ${interp.kind}/${interp.kind === 'GAME_ACTION' ? interp.action : ''}: context ${ms(tContext)}, interpret ${ms(tInterpret)}, mechanics ${ms(tMechanics)}, first voice ${ms(timing.firstVoice)}, narrated ${ms(tNarrated)}, aftermath ${ms(tAfter)}, total ${ms(Date.now())}`);
      this.prime(l, true);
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
  private improvisePlace(l: Loaded, p: Aftermath['newPlace'][number], from: string, patch: Partial<Campaign>, near: readonly string[], told = '', visited: ReadonlySet<string> = new Set(), kept: readonly WorldPlace[] = []): string | null {
    const name = p.name.trim().replace(/[.!]+$/, '');
    if (!name) return null;
    // A name the map already has means that place when it is a step away: "Karczma" in a town is not the inn back in the village. A proper name ("Bar Pod Rurą", "Kapsuła 31-17") is that one place wherever the heroes walk in from.
    // A name of more words the exchange itself says ("otwieram drzwi do maszynowni windy") is that place too: the heroes went back to it by another way.
    const known = l.bundle.campaign.locations.find((x) => samePlaceName(x.name, name) && (near.includes(x.id) || properPlaceName(x.name) || (x.name.trim().includes(' ') && callsWholePlace(told, x.name))));
    if (known) return known.id === from ? null : known.id;
    // The adventure's own place under another name ("Kasyno Gardane" for its "Kasyno Arki"): the one place of that kind the story has prepared, not visited yet, is where the heroes walk in, with its picture and its people.
    const prepared = preparedPlace(l.bundle.campaign.locations, name, visited);
    if (prepared && prepared.id !== from) {
      this.log.log(`new place ${name} is the adventure's ${prepared.id} (${prepared.name})`);
      return prepared.id;
    }
    const here = l.bundle.campaign.locations.find((x) => x.id === from);
    // A place an earlier story found at this spot of the world comes back as it was, with its picture.
    const old = kept.find((k) => k.key === placeKey(name));
    if (old) {
      const place = keptLocation(old, [from], this.placeLore.freeId(old.name, l.bundle.campaign.locations));
      this.addPlaces(l, patch, [place]);
      this.log.log(`place of an earlier story ${place.id} (${old.name}) next to ${from}`);
      void this.placeLore.remember(l, place, here ? [here.name] : [], true);
      if (old.image) void this.placeLore.showPicture(l.campaign.id, place.id, old.image);
      else if (place.imagePrompt) this.sceneArt.paintPlace(l.campaign.id, place.id, this.placePicture(place, place.imagePrompt));
      return place.id;
    }
    const place = this.freshPlace(l, { ...p, name }, from);
    this.addPlaces(l, patch, [place]);
    this.log.log(`new place ${place.id} (${name}) next to ${from}`);
    void this.placeLore.remember(l, place, here ? [here.name] : [], true);
    const picture = place.imagePrompt && p.road ? this.roadPicture(l, place.imagePrompt, here) : place.imagePrompt;
    if (picture) this.sceneArt.paintPlace(l.campaign.id, place.id, this.placePicture(place, picture));
    return place.id;
  }

  /** A place the story adds next door to another: its own id, the hour and weather of the place it is found from, and sounds the table has. */
  private freshPlace(l: Loaded, p: Pick<Aftermath['newPlace'][number], 'name' | 'description' | 'mood' | 'picture' | 'ambience' | 'music'>, from: string, taken: readonly Location[] = []): Location {
    const here = l.bundle.campaign.locations.find((x) => x.id === from);
    const sounds = this.session.placeSounds(l);
    const base = `p-${itemSlug(p.name).slice(0, 30) || 'miejsce'}`;
    let id = base;
    for (let k = 2; [...l.bundle.campaign.locations, ...taken].some((x) => x.id === id); k++) id = `${base}-${k}`;
    return {
      id,
      name: p.name,
      description: p.description.trim() || p.name,
      mood: p.mood.trim() || here?.mood || '',
      timeOfDay: l.campaign.timeOfDay ?? here?.timeOfDay ?? 'wieczór',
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
  }

  /** Puts new places into the story, on the patch and on the loaded campaign: the cast is rebuilt from it when someone joins in the same turn (the innkeeper of this very place). */
  private addPlaces(l: Loaded, patch: Partial<Campaign>, places: Location[]): void {
    patch.places = [...(patch.places ?? l.campaign.places ?? []), ...places];
    l.campaign.places = patch.places;
    l.bundle = withPlaces(l.bundle, places);
  }

  /** The painter's words for a place found during play. The weather and the hour go with the place (a blizzard night stays one on the new street); the words are Polish, the painter reads them. An inner room keeps the rain outside: "ulewa za oknem" painted into a cellar came out as rain falling between the lockers. */
  private placePicture(place: Location, picture: string): string {
    const sky = [place.timeOfDay, place.weather].filter(Boolean).join(', ');
    return sky ? `${picture}. Time of day and weather outside (Polish): ${sky}. If this is an interior, the weather shows only through a window or not at all, never rain or snow inside the room` : picture;
  }

  /** Places next door to one the heroes reach for the first time, so the map has somewhere to go (a staircase, a back room, a side street): known by name only, under the fog, and painted when the heroes first walk in. Only where the place has few roads, and never past MAX_PLACES made in one story. */
  private async nearby(l: Loaded, ctx: GameContext, to: string, told: string, patch: Partial<Campaign>): Promise<void> {
    const locations = l.bundle.campaign.locations;
    const place = locations.find((x) => x.id === to);
    if (!place || !told) return;
    const roads = locations.filter((x) => x.id !== to && (place.exits.includes(x.id) || x.exits.includes(to)));
    const want = Math.min(2, NEAR_ROADS - roads.length);
    if (want <= 0 || (l.campaign.places ?? []).length >= MAX_PLACES) return;
    try {
      // Places earlier stories found at this spot of the world are offered first: the street keeps the shops it had.
      const kept = await this.placeLore.elsewhere(l).catch(() => []);
      const { places } = await this.llm.json(nearbySchema, nearbyMessages(ctx, place, told, roads.map((x) => x.name), locations.map((x) => x.name), kept.map((k) => ({ name: k.name, description: k.location.description }))), { temperature: 0.6, maxTokens: 600 });
      const added: Location[] = [];
      for (const p of places.slice(0, want)) {
        const name = p.name.trim().replace(/[.!]+$/, '');
        if (name.length < 2 || [...locations, ...added].some((x) => samePlaceName(x.name, name))) continue;
        const old = kept.find((k) => k.key === placeKey(name));
        if (old) {
          const back = keptLocation(old, [to], this.placeLore.freeId(old.name, [...locations, ...added]));
          added.push(back);
          if (old.image) void this.placeLore.showPicture(l.campaign.id, back.id, old.image);
          continue;
        }
        // The stairs to the loading zone are the road there, not a place of their own: the model takes them from the place's own description.
        const others = locations.filter((x) => x.id !== to);
        if (leadsTo(name, p.description, place.description, others)) {
          this.log.log(`not a place next to ${to}, a road to another one: ${name}`);
          continue;
        }
        added.push(this.freshPlace(l, { ...p, name }, to, added));
      }
      if (!added.length) return;
      this.addPlaces(l, patch, added);
      for (const x of added) void this.placeLore.remember(l, x, [place.name], true);
      this.log.log(`places found next to ${to}: ${added.map((x) => `${x.id} (${x.name})`).join(', ')}`);
    } catch (e) {
      this.log.warn(`places next to ${to} not made up: ${(e as Error).message}`);
    }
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
      const seen = exchange ? { ...ctx, recent: [...ctx.recent, { speakerName: 'Ostatnia wymiana', text: exchange }] } : ctx;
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
    let gained: Gain[] = [];
    try {
      gained = await this.recentGains(l.campaign.id);
      books = await this.llm.json(ledgerSchema, ledgerMessages(ctx, turn, gained), { temperature: 0.1, maxTokens: 500 });
    } catch (e) {
      this.log.warn(`ledger failed, no money, things, goals or companions change this turn: ${(e as Error).message}`);
      return;
    }
    books = elixirsBooked(books, l.bundle.ruleset.elixirs);
    const said = { '1': '', '2': '', [String(turn.seat)]: turn.said } as Record<'1' | '2', string>;
    const goals = (l.campaign.goals ?? []).map((g) => ({ ...g }));
    const { accepted, rejected } = verifyLedger(books, { said, narration: turn.narration, using: turn.using ? (String(turn.seat) as '1' | '2') : undefined, heroes: Object.fromEntries(ctx.heroes.map((h) => [String(h.seatNo), [h.sheet.name, ...Object.values(h.sheet.nameForms ?? {})]])) }, { openGoals: goals.filter((g) => !g.done).map((g) => g.id), present: l.campaign.npcsPresent ?? [], companions: l.campaign.companions ?? [], maxCompanions: MAX_COMPANIONS, carried: Object.fromEntries(ctx.heroes.map((h) => [String(h.seatNo), [...h.sheet.equipment, ...h.sheet.weapons.map((w) => w.name)]])), gained: { '1': gained.filter((g) => g.seat === '1').map((g) => g.delta), '2': gained.filter((g) => g.seat === '2').map((g) => g.delta) }, unpriced: cheapPrice(l.bundle.ruleset.terms.prices) });
    // What the code ruled on stays out of the books, even when the GM went along: the conjured things and money, the goods of a purchase settled or held in code, money the story's sum replaces.
    const seat = String(turn.seat) as '1' | '2';
    const drop = (why: string, entry: unknown) => (this.log.log(`ledger entry dropped (${why}): ${JSON.stringify(entry)}`), false);
    const blocked = turn.blocked ?? [];
    accepted.coins = accepted.coins.filter((c) => c.seat !== seat || (c.delta > 0 && (turn.blockedMoney ? drop('pieniędzy nie było w scenie', c) : turn.cash ? drop('kwotę ustala rejestr sceny', c) : true)) || (c.delta < 0 && (turn.deal ? drop(turn.deal.settled ? 'zakup rozliczony w kodzie' : 'zakup czeka na zapłatę', c) : true)));
    accepted.items = accepted.items.filter((i) => i.seat !== seat || i.gone || (turn.gifts ? drop('dar, który gracz opisał za kogoś innego', i) : blocked.length && conjured(blocked, { name: i.name }) ? drop('rzeczy nie było w scenie', i) : turn.deal?.hold.some((h) => sameThingName(h, i.name)) ? drop('towar idzie przez ofertę sprzedawcy', i) : true));
    if (turn.cash) accepted.coins.push({ seat, delta: turn.cash, evidence: 'kwota z rejestru sceny', consent: null });
    accepted.coins = await this.bio.purses(l, turn.narration, accepted.coins, drop, accepted.items.some((i) => i.seat === seat && i.gone) || HANDS_OVER.test(turn.said));
    // What the hero puts down here leaves the pack, whatever the books say: the story's "Puszka ląduje na obudowie automatu" was booked only as a thing in the scene, and picking it up again made two (kr-a19, 17.12.2026).
    const actor = ctx.heroes.find((h) => String(h.seatNo) === seat);
    const laid = actor ? putsDown(turn.said, [...actor.sheet.equipment.map((e) => itemStack(e).name), ...actor.sheet.weapons.map((w) => w.name)]) : [];
    for (const name of laid) {
      if (!accepted.shown.some((t) => sameThingName(t.name, name))) accepted.shown.push({ name, holder: null, owner: null, amount: null, evidence: turn.said.slice(0, 300) });
      if (accepted.items.some((i) => i.seat === seat && sameThingName(i.name, name))) continue;
      this.log.log(`${actor!.sheet.name} puts down ${name}: out of the pack`);
      accepted.items.push({ seat, name, count: 1, gone: true, evidence: turn.said.slice(0, 300), consent: turn.said.slice(0, 300) });
    }
    // And what the hero left here comes back when the player takes it up, "go" included: the books saw the phone pocketed and wrote nothing (ek-a02, 17.12.2026).
    const left = (l.campaign.things ?? []).filter((t) => t.placeId === l.campaign.locationId && !t.taken && t.left === seat).map((t) => t.name);
    for (const name of heldBack(turn.narration) ? [] : picksUp(turn.said, left)) {
      if (laid.some((x) => sameThingName(x, name)) || accepted.items.some((i) => i.seat === seat && sameThingName(i.name, name))) continue;
      this.log.log(`${actor?.sheet.name ?? seat} takes back ${name}: into the pack`);
      accepted.items.push({ seat, name, count: 1, gone: false, evidence: turn.said.slice(0, 300), consent: turn.said.slice(0, 300) });
    }
    const count = Object.values(accepted).reduce((n, list) => n + list.length, 0);
    this.log.log(`ledger in ${((Date.now() - t0) / 1000).toFixed(1)}s: ${count} accepted, ${rejected.length} dropped${count ? ` ${JSON.stringify(accepted)}` : ''}`);
    for (const r of rejected) this.log.log(`ledger entry dropped (${r.why}): ${JSON.stringify(r.entry)}`);
    await this.mechanics.settleTrades(l, turnId, accepted.elixirs, accepted.coins.map((c) => ({ seat: c.seat, delta: c.delta, reason: c.evidence })), accepted.items, { seat: String(turn.seat) as '1' | '2', said: turn.said });
    // What became of the things the heroes carry: the crate opened and emptied stays so, the chip hidden in the bottle stays inside (16.12.2026).
    const marked = l.seats.filter((s) => s.character && accepted.changed.some((c) => c.seat === String(s.seatNo)));
    for (const s of marked) {
      const names = markStates(s.character!.sheet, accepted.changed.filter((c) => c.seat === String(s.seatNo)));
      if (names.length) this.log.log(`${s.character!.sheet.name}: ${names.map((n) => `${n} (${s.character!.sheet.states![n]})`).join(', ')}`);
    }
    if (marked.length) await this.mechanics.keepSheets(l, marked);
    const patch: Partial<Campaign> = {};
    // A goal the story shows done still gets the second look, asked on its own: the books quote a line, the check reads the whole story so far.
    const reachedAt = new Date().toISOString();
    for (const done of accepted.goalsDone) {
      const g = goals.find((x) => x.id === done.id)!;
      if (!(await this.confirmed(ctx, exchange, g.text))) continue;
      Object.assign(g, { done: true, doneAt: reachedAt });
      patch.goals = goals;
      // A delivery done leaves the thing delivered behind, though the books wrote only the goal.
      const given = deliveredThings(g.text, Object.fromEntries(ctx.heroes.map((h) => [String(h.seatNo), h.sheet.equipment])));
      if (given.length) {
        this.log.log(`goal ${g.id} reached, handed over: ${given.map((x) => x.name).join(', ')}`);
        await this.mechanics.settleTrades(l, turnId, [], [], given.map((x) => ({ ...x, gone: true, evidence: g.text })));
      }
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
    // The scene's register: what the story showed here joins it, what a hero took leaves it; the sellers' new prices are open offers.
    const here = l.campaign.locationId;
    const present = l.campaign.npcsPresent ?? [];
    const took = [...accepted.items.filter((i) => !i.gone).map((i) => i.name), ...(accepted.coins.some((c) => c.delta > 0) ? (turn.took ?? []).filter((x) => conjured([x], { money: true })) : [])];
    if (accepted.shown.length || took.length) {
      patch.things = registerThings(l.campaign.things ?? [], here, accepted.shown, took, present, reachedAt);
      for (const t of patch.things) if (t.placeId === here && !t.taken && laid.some((x) => sameThingName(x, t.name))) Object.assign(t, { left: seat, holder: null });
      this.log.log(`scene things at ${here}: ${patch.things.filter((t) => t.placeId === here).map((t) => `${t.name}${t.amount ? ` (${t.amount})` : ''}${t.taken ? ' [taken]' : t.holder ? ` [${t.holder}]` : t.owner ? ` {${t.owner}}` : ''}`).join(', ')}`);
    }
    if (accepted.offers.length) {
      const kept = (l.campaign.offers ?? []).filter((o) => !accepted.offers.some((x) => x.npc === o.npc && sameThingName(x.item, o.item)));
      patch.offers = [...kept, ...accepted.offers.map((o, i) => ({ id: `o-${Date.now()}-${i}`, npc: o.npc, item: o.item.trim(), price: o.price, placeId: here, at: reachedAt }))].slice(-8);
      this.log.log(`offers: ${patch.offers.map((o) => `${o.item} ${o.price} (${o.npc})`).join(', ')}`);
    }
    if (Object.keys(patch).length) {
      await this.campaigns.update(l.campaign.id, patch);
      Object.assign(l.campaign, patch);
    }
  }

  /**
   * A purchase through the seller's price (16.12.2026): the beer was poured and drunk before anyone paid. The hero who pays for an open offer gets the goods and loses the money here, in code, at once or not at all; one who only orders hears the price first and the goods stay with the seller. A payment with no price named yet is left to the books, as an honest "zamawiam piwo i płacę" is.
   */
  private async deal(l: Loaded, turnId: string, seatNo: SeatNo, heroName: string, interp: Interpretation): Promise<Deal | null> {
    const present = new Set(l.campaign.npcsPresent ?? []);
    const open = (l.campaign.offers ?? []).filter((o) => o.placeId === l.campaign.locationId && present.has(o.npc));
    const buys = interp.buys ?? [];
    const offer = [...open].reverse().find((o) => !buys.length || buys.some((b) => sameThingName(b, o.item)));
    const cur = l.bundle.ruleset.terms.currencyShort;
    const npc = offer ? l.bundle.campaign.npcs.find((n) => n.id === offer.npc) : undefined;
    const seller = npc ? nameLabel(npc, l.campaign.knownNames?.[npc.id]) : 'sprzedawca';
    if (interp.pays && offer) {
      const sheet = this.session.seat(l, seatNo).character?.sheet;
      const have = sheet ? purse(sheet) : 0;
      if (have < offer.price) {
        this.log.log(`${heroName} cannot pay ${offer.price} for ${offer.item}: has ${have}`);
        return { note: `USTALONY FAKT: ${heroName} ma tylko ${have} ${cur}, a ${offer.item} kosztuje ${offer.price} ${cur}: zapłata nie dochodzi do skutku, ${seller} zatrzymuje towar.`, settled: false, hold: [offer.item] };
      }
      const seat = String(seatNo) as '1' | '2';
      await this.mechanics.settleTrades(l, turnId, [], [{ seat, delta: -offer.price, reason: `${offer.item} od: ${seller}` }], servedMeal(offer.item) ? [] : [{ seat, name: offer.item, gone: false, count: 1, evidence: `${offer.item} od: ${seller}` }]);
      const offers = (l.campaign.offers ?? []).filter((o) => o.id !== offer.id);
      await this.campaigns.update(l.campaign.id, { offers });
      l.campaign.offers = offers;
      this.log.log(`${heroName} pays ${offer.price} for ${offer.item} to ${offer.npc}`);
      return { note: `USTALONY FAKT: ${heroName} płaci ${offer.price} ${cur}, a ${seller} podaje ${offer.item}. Opisz to krótko.`, settled: true, hold: [offer.item, ...buys] };
    }
    if (!buys.length || interp.pays) return null;
    if (offer) return { note: `USTALONY FAKT: ${seller} już podał cenę: ${offer.item} za ${offer.price} ${cur}. Towar wydaje dopiero, gdy ${heroName} zapłaci.`, settled: false, hold: buys };
    return { note: `USTALONY FAKT: umowy jeszcze nie ma. Sprzedawca podaje cenę za: ${buys.join(', ')} i trzyma towar, dopóki ${heroName} nie zapłaci.`, settled: false, hold: buys };
  }

  /** Money the heroes got in the last three turns, as the books settled it: already in their purses, so the same chips picked up off the counter later are not booked again (16.12.2026). */
  private async recentGains(campaignId: string): Promise<Gain[]> {
    const lines = await this.transcript.find({ where: { campaignId, speaker: Like('seat:%') }, order: { createdAt: 'DESC' }, take: 4 });
    const since = lines.at(-1)?.createdAt;
    if (!since) return [];
    const trades = await this.events.find({ where: { campaignId, type: 'trade', createdAt: MoreThan(since) }, order: { createdAt: 'ASC' } });
    return trades.flatMap((t) => {
      const p = t.payload as { seatNo?: number; paid?: boolean; coins?: number; reasons?: string[] };
      return p.paid && (p.coins ?? 0) > 0 && (p.seatNo === 1 || p.seatNo === 2) ? [{ seat: String(p.seatNo) as '1' | '2', delta: p.coins!, evidence: p.reasons?.[0] ?? '' }] : [];
    });
  }

  /** The books alone, after a question the GM answered in the story; the table sees what they changed. */
  private async books(l: Loaded, turnId: string, exchange: string, turn: PlayerTurn): Promise<void> {
    try {
      await this.settle(l, turnId, await this.session.context(l), exchange, turn);
      await this.keepGoal(l, turnId, exchange, turn.said);
      await this.session.broadcast(l.campaign.id);
    } catch (e) {
      this.log.warn(`ledger after a question failed: ${(e as Error).message}`);
    }
  }

  /**
   * The keeper of the main goal, after every turn (a question too): the goal the players see comes from the story, not from the chapters (16.12.2026). With a main goal open, the keeper may make it more exact as the story adds a place, a person or a time (a new wording needs a quote and must still be about the same thing); with none open, a goal the story names goes up, quoted. Either way it keeps 0–3 steps of the scene toward the main goal, striking out those the exchange finished; a step the scene left behind goes.
   */
  private async keepGoal(l: Loaded, turnId: string, exchange: string, said?: string): Promise<void> {
    if (l.campaign.completedAt) return;
    try {
      const goals = (l.campaign.goals ?? []).map((g) => ({ ...g, steps: g.steps?.map((x) => ({ ...x })) }));
      const main = goals.findLast((g) => g.kind === 'main' && !g.done);
      const ctx = await this.session.context(l, { wiki: false });
      const open = (main?.steps ?? []).filter((x) => !x.done);
      const asked = goalKeeperMessages(ctx, { main: main?.text ?? null, steps: open.map((x) => x.text), reached: goals.filter((g) => g.done && !g.lost).map((g) => g.text), side: goals.filter((g) => !g.done && g.kind === 'side').map((g) => g.text) });
      const answer = await this.llm.json(goalKeeperSchema, asked, { temperature: 0.1, maxTokens: 400 });
      this.keep(l, turnId, 'goal-keeper', asked, answer);
      const clean = (x: string) => x.trim().replace(/\s+/g, ' ').replace(/[.!]+$/, '');
      const text = clean(answer.goal ?? '');
      const told = [exchange, ...ctx.recent.map((r) => r.text)].join('\n');
      let changed = false;
      let target = main;
      if (text && (!main || fold(text) !== fold(main.text))) {
        if (!quoted(answer.evidence, told)) this.log.log(`main goal kept, the story does not say "${text}" (${answer.evidence || 'no quote'})`);
        else if (main && !sameAim(text, main.text)) this.log.log(`main goal kept, "${text}" is about something else than "${main.text}"`);
        else if (!main && sameGoal(text, goals.filter((g) => !g.done).map((g) => g.text))) this.log.log(`next goal dropped, an open one says it already: ${text}`);
        // The next main goal is the heroes' only when the player makes it theirs: the women's need for twenty thousand, asked about, became the hero's goal for the rest of the evening (16.12.2026).
        else if (!main && !heroTask(answer.evidence) && !(said !== undefined && takesUp(text, said))) this.log.log(`next main goal dropped, someone's need the player did not take on: ${text}`);
        else if (!(await this.metAlready(ctx, text))) {
          if (main) {
            this.log.log(`main goal made more exact: "${main.text}" -> "${text}" (${answer.evidence})`);
            main.text = text;
          } else {
            target = { id: Math.max(0, ...goals.map((x) => x.id)) + 1, kind: 'main', text, done: false, doneAt: null, steps: [] };
            goals.push(target);
            this.log.log(`next main goal: ${text} (${answer.evidence})`);
          }
          changed = true;
        }
      }
      if (target) {
        const now = new Date().toISOString();
        const done = answer.stepsDone.map(clean);
        const before = target.steps ?? [];
        // Finished steps stay a while, struck out; open ones the keeper no longer names were left behind by the scene.
        const kept = before.filter((x) => x.done || done.some((d) => fold(d) === fold(x.text)) || answer.steps.some((n) => sameGoal(clean(n), [x.text]))).map((x) => (!x.done && done.some((d) => fold(d) === fold(x.text)) ? { ...x, done: true, doneAt: now } : x));
        const fresh = answer.steps.map(clean).filter((n) => n && !kept.some((x) => sameGoal(n, [x.text])) && !sameGoal(n, [target!.text]));
        const steps = [...kept.filter((x) => x.done).slice(-STEPS_KEPT), ...kept.filter((x) => !x.done), ...fresh.map((n) => ({ text: n, done: false, doneAt: null }))].slice(-(STEPS_KEPT + STEPS_OPEN));
        const open = steps.filter((x) => !x.done).slice(0, STEPS_OPEN);
        const next = [...steps.filter((x) => x.done), ...open];
        if (JSON.stringify(next) !== JSON.stringify(before)) {
          target.steps = next;
          changed = true;
          this.log.log(`steps toward "${target.text}": ${next.map((x) => `${x.done ? '[x]' : '[ ]'} ${x.text}`).join('; ') || 'none'}`);
        }
      }
      if (!changed) return;
      await this.campaigns.update(l.campaign.id, { goals });
      l.campaign.goals = goals;
    } catch (e) {
      this.log.warn(`goal keeper failed: ${(e as Error).message}`);
    }
  }

  /** Who the narration shows at the place the heroes just reached, after the sentence where they get there; only people it really names there join (the model's guess of a guard at the gate does not). */
  private async peopleHere(l: Loaded, ctx: GameContext, to: string, exchange: string, reached: string | undefined, around: string[]): Promise<Aftermath['extras']> {
    const told = afterArrival(exchange, reached);
    if (!told) return [];
    const place = l.bundle.campaign.locations.find((x) => x.id === to)?.name ?? to;
    const known = l.bundle.campaign.npcs.filter((n) => around.includes(n.id)).map((n) => nameLabel(n, ctx.knownNames[n.id]));
    try {
      const { people } = await this.llm.json(peopleHereSchema, peopleHereMessages(ctx, place, told, known), { temperature: 0.1, maxTokens: 500 });
      const shown = people.filter((p) => (p.name && saysName(told, p.name)) || named(told, { id: '', name: p.label, stranger: p.label, aliases: [] }) || mentionsThing(told, p.label) > 0);
      if (people.length) this.log.log(`people found at ${to}: ${people.map((p) => `${p.label}${shown.includes(p) ? '' : ' (not in the story, dropped)'}`).join(', ')}`);
      return shown;
    } catch (e) {
      this.log.warn(`people at ${to} not asked: ${(e as Error).message}`);
      return [];
    }
  }

  /** Whether the story so far already meets a goal the scribe has just written down; a failed check says no, so the goal is kept. */
  private async metAlready(ctx: GameContext, goal: string): Promise<boolean> {
    try {
      const check = await this.llm.json(chapterCheckSchema, goalMetMessages(ctx, goal), { temperature: 0, maxTokens: 200 });
      if (check.reached) this.log.log(`goal dropped, the story has met it already (${check.evidence}): ${goal}`);
      return check.reached;
    } catch (e) {
      this.log.warn(`check of a new goal failed, keeping it: ${(e as Error).message}`);
      return false;
    }
  }

  /** Whether a clue leads toward a goal or a secret of the chapter; a failed check keeps it, as before the check existed. */
  private async clueHelps(ctx: GameContext, clue: string): Promise<boolean> {
    try {
      const v = await this.llm.json(clueCheckSchema, clueCheckMessages(ctx, clue), { temperature: 0, maxTokens: 120 });
      if (!v.helps) this.log.log(`clue dropped, it leads nowhere (${v.why}): ${clue}`);
      return v.helps;
    } catch (e) {
      this.log.warn(`clue check failed, keeping the clue: ${(e as Error).message}`);
      return true;
    }
  }

  /** The turn's provocation, counted: a first one earns a warning, the next ones a deed the code settles (a shove, a throw out of the door, a fight). `robbed` is whom the hero was just caught stealing from (null: nobody named), undefined when no theft failed. */
  private async provoked(l: Loaded, ctx: GameContext, turnId: string, seatNo: SeatNo, text: string, interp: Interpretation, robbed: string | null | undefined): Promise<{ note: string; thrownBy?: string } | null> {
    // A fight the hero's own blow just started settles itself, and a hero on the ground is left alone.
    if (l.campaign.encounter || (this.session.seat(l, seatNo).character?.sheet.hp ?? 0) <= 0) return null;
    const here = ctx.npcsPresent.filter((n) => !ctx.companions.includes(n.id));
    const meant = interp.provokes ? castKey(l.bundle.campaign.npcs, interp.provokes) : null;
    // The thing's owner may stand in the books as a word ("barman"), or not at all: then whoever runs the place saw the thief.
    const owner = robbed ? here.find((n) => n.id === robbed) ?? here.find((n) => mentions(robbed, n)) : undefined;
    const id = l.campaign.id;
    const lately = [...new Set((await this.transcript.find({ where: { campaignId: id }, order: { id: 'DESC' }, take: 150 })).filter((t) => t.speaker.startsWith('seat:') && t.turnId).map((t) => t.turnId!))].slice(0, QUARREL_TURNS);
    const past = lately.length ? await this.events.find({ where: { campaignId: id, type: In(['provoked', 'reaction', 'combat.end']), turnId: In(lately) }, order: { id: 'ASC' } }) : [];
    // "Śmieję mu się w twarz" is said to the one the hero is quarrelling with: the interpreter gave it to whoever spoke last, and the barman's patience never ran out (19.12.2026).
    const rival = past.filter((e) => e.type !== 'combat.end' && e.payload.seatNo === seatNo).at(-1)?.payload.npc;
    const named = here.find((n) => n.id === meant);
    const said = named && !mentions(text, named) ? (here.find((n) => n.id === rival) ?? named) : named;
    const npc = owner ?? said ?? (robbed !== undefined ? here.find((n) => HOST.test(fold(`${n.role} ${n.name}`))) ?? (here.length === 1 ? here[0] : undefined) : undefined);
    if (!npc) return null;
    const weight = robbed !== undefined || interp.action === 'ATTACK' ? 2 : 1;
    const own = past.filter((e) => e.payload.npc === npc.id && e.payload.seatNo === seatNo);
    // Beaten in the fight they started, they have had enough of the hero, not the other way round.
    const fought = own.filter((e) => e.type === 'reaction' && e.payload.act === 'fight').at(-1);
    if (fought && past.some((e) => e.type === 'combat.end' && Number(e.id) > Number(fought.id) && e.payload.how === 'victory')) return null;
    const quarrel = own.map((e): QuarrelEntry => (e.type === 'reaction' ? { act: e.payload.act as Reaction, held: !!e.payload.held } : { weight: Number(e.payload.weight) }));
    await this.events.save(this.events.create({ campaignId: id, turnId, type: 'provoked', payload: { npc: npc.id, seatNo, weight } }));
    const who = nameLabel(npc, ctx.knownNames[npc.id]);
    const acts = reactionsDue(quarrel, weight, interp.action === 'ATTACK');
    if (!acts.length) {
      this.log.log(`${npc.id} is provoked by seat ${seatNo} and warns: ${text.slice(0, 80)}`);
      return { note: warningLine(who) };
    }
    let choice: { act: Reaction; might: Might; why: string };
    try {
      const asked = reactionMessages(ctx, npc, this.session.heroName(l, seatNo), text, acts);
      choice = await this.llm.json(reactionSchema(acts), asked, { temperature: 0.3, maxTokens: 150 });
      this.keep(l, turnId, 'reaction', asked, choice);
    } catch (e) {
      this.log.warn(`reaction failed, the mildest deed instead: ${(e as Error).message}`);
      choice = { act: acts[0]!, might: 'ordinary', why: 'no answer' };
    }
    const done = await this.mechanics.react(l, turnId, seatNo, { id: npc.id, description: npc.appearance || npc.role }, who, choice.act, choice.might, this.rng);
    await this.events.save(this.events.create({ campaignId: id, turnId, type: 'reaction', payload: { npc: npc.id, seatNo, act: choice.act, might: choice.might, held: done.held } }));
    this.log.log(`${npc.id} has had enough of seat ${seatNo}: ${choice.act} (${choice.might}), ${done.held ? 'the hero holds' : 'done'} (${choice.why})`);
    return { note: `Reakcja rozstrzygnięta przez silnik (po próbie bohatera pokaż ją całą, w tej kolejności):\n${done.facts.map((f) => `- ${f}`).join('\n')}`, thrownBy: done.out ? npc.id : undefined };
  }

  /** Where the heroes are when the exchange ends: staying (no move), one of the places they may go to, or a new place. Falls back to the scribe's moveTo and newPlace when the question fails. */
  private async where(l: Loaded, turnId: string, ctx: GameContext, exchange: string, scribe: Aftermath, moving = false): Promise<Pick<Aftermath, 'moveTo' | 'newPlace'> & { seen?: string }> {
    const here = l.campaign.locationId;
    const ids = ctx.places.filter((p) => p !== here);
    const places = ids.map((p) => l.bundle.campaign.locations.find((x) => x.id === p)).filter((x): x is Location => !!x);
    try {
      const asked = whereMessages(ctx, exchange, places);
      const w = await this.llm.json(whereSchema(places.map((p) => p.id)), asked, { temperature: 0.1, maxTokens: 700 });
      this.keep(l, turnId, 'where', asked, w);
      this.log.log(`where at ${here}: ${w.where}${w.where === 'new' ? ` (${w.newPlace[0]?.name ?? 'no place given'})` : ''}${w.evidence ? `: ${w.evidence}` : ''}`);
      if (w.where === 'stay') return { moveTo: null, newPlace: [] };
      // A few steps keep the hero in the place: "Odchodzę dwa kroki" made the corridor's mouth a new place and left the can the hero put down in the old one (kr-a19, 17.12.2026).
      if (fewSteps(exchange)) {
        this.log.log(`where at ${here}: ${w.where} refused, the player takes only a few steps`);
        return { moveTo: null, newPlace: [] };
      }
      // A gate that opens onto a dark inside takes nobody anywhere: without a step in the player's words or in the story the heroes stay.
      if (!moving && !headsOff(exchange)) {
        this.log.log(`where at ${here}: ${w.where} refused, nobody goes anywhere in this exchange`);
        return { moveTo: null, newPlace: [] };
      }
      const said = exchange.split('\n')[0]?.replace(/^[^:]+: /, '') ?? '';
      // Alone at the table the hero goes only where the player sends them or someone takes them: the story walking the hero off by itself ("Wracasz do swojej kapsuły" after "Wydaję komendę usuń wszystkich NPC", 16.12.2026) is the GM drifting.
      if (!moving && ctx.heroes.length === 1 && sentNowhere(exchange)) {
        this.log.log(`where at ${here}: ${w.where} refused, the player sent the hero nowhere`);
        return { moveTo: null, newPlace: [] };
      }
      // A known place the story only passes through ("przez korytarz…, aż docierają do baru…") is not where the heroes are: the place they reach is, as the scribe saw it.
      const known = places.find((p) => p.id === w.where);
      if (w.where !== 'new' && known && w.evidence && passedThrough(w.evidence, known.name) && scribe.newPlace.length) {
        this.log.log(`where at ${here}: ${known.name} is only on the way, the heroes reach ${scribe.newPlace[0]!.name}`);
        return { moveTo: null, newPlace: scribe.newPlace, seen: w.evidence };
      }
      // "Czekają przy progu kapsuły 31-17": at the door, not inside. They stand where that door opens from, when the place has one way out, or stay.
      if (w.where !== 'new' && known && w.evidence && onlyOutside(w.evidence, known.name)) {
        const door = known.exits.length === 1 ? known.exits[0]! : null;
        this.log.log(`where at ${here}: ${known.name} only from outside its door${door && door !== here ? `, the heroes stand in ${door}` : ', they stay'}: ${w.evidence}`);
        return door && door !== here ? { moveTo: door, newPlace: [], seen: w.evidence } : { moveTo: null, newPlace: [] };
      }
      // The sentence given as proof must show the heroes on the way or name the place: "Zza drzwi dobiega huk, gdy blokada pęka" while a guard dog charges in the casino is no walk into the corridor behind the door (16.12.2026; the dog's "kierując się" had passed for a step).
      if (w.where !== 'new' && known && !moving && w.evidence && !GOING.test(said) && !showsArrival(w.evidence, known.name)) {
        this.log.log(`where at ${here}: ${w.where} refused, the sentence shows nobody going there: ${w.evidence}`);
        return { moveTo: null, newPlace: [] };
      }
      if (w.where !== 'new') return { moveTo: w.where, newPlace: [], seen: w.evidence ?? undefined };
      return { moveTo: null, newPlace: w.newPlace.length ? w.newPlace : scribe.newPlace, seen: w.evidence ?? undefined };
    } catch (e) {
      this.log.warn(`where failed, the scribe's move stands: ${(e as Error).message}`);
      return { moveTo: scribe.moveTo, newPlace: scribe.newPlace };
    }
  }

  /** Who of those in the scene walked out while the heroes stayed, asked on its own when the story shows anyone on the move: the scribe lists who took part in the exchange, and a leaving told in other words than the code knows ("Jeden z nich odwraca się w stronę wyjścia, a drugi biegnie za kolegą w stronę klatek schodowych", 16.12.2026) kept two workers on the platform. Only a quote from the story counts; a failed question changes nothing. Companions are left to their own rules. */
  private async gone(l: Loaded, turnId: string, ctx: GameContext, exchange: string, story: string): Promise<Set<string>> {
    const along = new Set(l.campaign.companions ?? []);
    const here = l.campaign.npcsPresent.map((n) => l.bundle.campaign.npcs.find((x) => x.id === n)).filter((x): x is Npc => !!x && !along.has(x.id) && mentions(story, x));
    if (!here.length || !GOING_AWAY.test(story)) return new Set();
    try {
      const asked = goneMessages(ctx, exchange, here.map((n) => ({ id: n.id, label: n.stranger ?? n.name, role: n.role })));
      const g = await this.llm.json(goneSchema(here.map((n) => n.id)), asked, { temperature: 0, maxTokens: 400 });
      this.keep(l, turnId, 'gone', asked, g);
      const out = new Set<string>();
      for (const x of g.gone) {
        if (!quoted(x.evidence, story)) {
          this.log.log(`gone: ${x.id} stays, the quote is not in the story: ${x.evidence}`);
          continue;
        }
        this.log.log(`gone: ${x.id} walked out: ${x.evidence}`);
        out.add(x.id);
      }
      return out;
    } catch (e) {
      this.log.warn(`question who walked out failed: ${(e as Error).message}`);
      return new Set();
    }
  }

  /** Every question about the turn's consequences with its answer, one JSON line per question in logs/scribe/<campaign>.jsonl, so a wrong move or a lost person can be replayed later exactly as the model saw it. */
  private keep(l: Loaded, turnId: string, kind: string, messages: unknown, output: unknown): void {
    if (!config.scribeLog) return;
    const line = `${JSON.stringify({ at: new Date().toISOString(), campaign: l.campaign.id, turn: turnId, here: l.campaign.locationId, model: kind === 'interpret' ? config.llmInterpretModel : config.llmModel, kind, messages, output })}\n`;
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
    // The scribe sometimes lists someone by the name the table knows ("Dess") instead of the key ("dozorczyni"): the one person with that name or alias is meant.
    a = { ...a, npcsPresent: a.npcsPresent.map((n) => castKey(l.bundle.campaign.npcs, n)) };
    // Where the scribe says the heroes are, before the code checks it: a move lost on the way shows up here.
    this.log.log(`scribe at ${l.campaign.locationId}: moveTo ${a.moveTo ?? 'null'}, newPlace ${a.newPlace.map((p) => p.name).join(' | ') || 'none'}, present ${a.npcsPresent.join(', ') || 'nobody'}`);
    // Where the heroes went is asked on its own (not in a fight): the scribe's answer stays only when that question fails.
    // The sentence where the heroes get there: who talks only before it stayed at the old place.
    let reached: string | undefined;
    if (!ctx.encounter) {
      const w = await this.where(l, turnId, ctx, exchange, a, !!turn?.moving);
      a = { ...a, moveTo: w.moveTo, newPlace: w.newPlace };
      reached = w.seen;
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
    // What the player brought up this turn and the adventure never had ("pan Zbyszek", "gołąb na ostro"): an answer to it is table talk.
    const asked = exchange.split('\n')[0]?.replace(/^[^:]+: /, '') ?? '';
    const lore = [JSON.stringify(l.bundle.campaign), ctx.summary, ...ctx.recent.map((r) => r.text), ...known].join(' ');
    for (const j of a.journal) {
      // The model often rephrases what the journal already holds ("Czyściciele zaakceptowali propozycję…" again as "Windykatorzy zaakceptowali warunki…"); the same words in another order add nothing. A file id ("Osmy gość") is no name the table knows.
      // The hour someone said ("Jest godzina 23:48.") is on the screen already; it is no clue.
      // A joke and how someone took it is table fun, no clue.
      if (!j.text.trim() || sameGoal(j.text, known) || byId(j.text) || onlyTheHour(j.text) || (j.kind === 'clue' && (aboutAJoke(j.text) || idleAnswer(j.text, asked, lore)))) continue;
      if (j.kind !== 'quest' && noted) continue;
      const leaked = unrevealedNames(j.text, hidden, revealed);
      if (leaked.length) {
        this.log.log(`journal entry dropped, it names what nobody said yet (${leaked.join(', ')}): ${j.text}`);
        continue;
      }
      // The scribe calls nearly any fact a clue ("Lokatorzy mają ciężkie życie"): a second look keeps the ones that lead somewhere.
      if (j.kind === 'clue' && !(await this.clueHelps(ctx, j.text))) continue;
      if (j.kind !== 'quest') noted = true;
      known.push(j.text);
      if (j.kind === 'clue' || j.kind === 'quest') happened.push({ kind: j.kind, text: j.text });
      const entry = await this.journal.save(this.journal.create({ campaignId: id, seat: j.seat, kind: j.kind, text: j.text.trim() }));
      this.bus.toCampaign(id, 'journal.added', { id: Number(entry.id), seat: entry.seat, kind: entry.kind, text: entry.text, createdAt: entry.createdAt.toISOString() });
    }
    // A thing the heroes carry that the story spoke of again gets its description written anew.
    await this.session.storyMentioned(l, exchange).catch((e: Error) => this.log.warn(`item descriptions not refreshed: ${e.message}`));
    const npcIds = new Set(l.bundle.campaign.npcs.map((n) => n.id));
    // A seat with no hero in the story (an empty chair) gets no bond; the party's attitude moves for "all".
    const heroSeats = new Set(l.seats.filter(inStory).map((x) => String(x.seatNo)));
    const inScene = new Set([...(l.campaign.npcsPresent ?? []), ...(ctx.companions ?? [])]);
    // Liking grows slowly: the scribe raised Kasimir's bond on nearly every turn for "wspólne działanie" and he was a best friend in six (16.12.2026). Who warmed up in one of the last turns warms no more now; a grudge is never held back.
    const lately = [...new Set((await this.transcript.find({ where: { campaignId: id }, order: { id: 'DESC' }, take: 60 })).filter((t) => t.speaker.startsWith('seat:') && t.turnId && t.turnId !== turnId).map((t) => t.turnId!))].slice(0, WARMS_EVERY - 1);
    const warmedUp = new Set(lately.length ? (await this.events.find({ where: { campaignId: id, type: 'relation', turnId: In(lately) } })).filter((e) => Number(e.payload.delta) > 0 || e.payload.kind === 'friend').map((e) => String(e.payload.npc)) : []);
    for (const r of a.relations) {
      if (!npcIds.has(r.npc) || (r.delta === 0 && !r.kind)) continue;
      if ((r.delta > 0 || r.kind === 'friend') && warmedUp.has(r.npc)) {
        this.log.log(`relation of ${r.npc} held back, they warmed up a turn or two ago: ${r.reason}`);
        continue;
      }
      // Someone neither here nor named in the exchange took no part in it: the scribe gave a man left in another place the dog's attack as a reason for hate (16.12.2026).
      const npc = l.bundle.campaign.npcs.find((n) => n.id === r.npc)!;
      if (!inScene.has(r.npc) && !mentions(exchange, npc)) {
        this.log.log(`relation of ${r.npc} dropped, they are not in this scene: ${r.reason}`);
        continue;
      }
      const cur = await this.npcStates.findOne({ where: { campaignId: id, npcId: r.npc } });
      // Friends are not made in one meeting: someone the heroes see for the first time ("pojawił się i nawiązał kontakt") is only better disposed.
      // Nor from one kind word or a meal: friendship grows out of liking, so someone only well disposed (below 2) moves up the scale first.
      const before = { attitude: cur?.attitude ?? l.bundle.campaign.npcs.find((n) => n.id === r.npc)!.attitude, bonds: cur?.bonds ?? {} };
      const liking = r.seat === 'all' ? before.attitude : bondOf(before, r.seat).level;
      const fresh = r.kind === 'friend' && (!cur?.met || liking < 2);
      if (fresh) this.log.log(`no friend ${cur?.met ? `yet (liking ${liking})` : 'on a first meeting'}, only the attitude: ${r.npc} (${r.reason})`);
      const change = { ...r, kind: fresh ? null : r.kind, seat: r.seat !== 'all' && !heroSeats.has(r.seat) ? ('all' as const) : r.seat };
      // A grudge for what one hero did ("skrytykował Kilona za alarmy") falls on that hero: the other, who was not part of it, keeps their standing. So does a liking ("Hanu wsparł Kilona"): Bożena, eating at the table, earned nothing.
      const actor = turn ? l.seats.find((x) => x.seatNo === turn.seat)?.character?.name : undefined;
      const others = l.seats.filter((x) => inStory(x) && x.seatNo !== turn?.seat).map((x) => x.character?.name ?? '');
      if (change.seat === 'all' && change.delta !== 0 && !change.kind && actor && heroSeats.has(String(turn!.seat)) && saysName(r.reason, actor) && !others.some((o) => o && saysName(r.reason, o))) {
        this.log.log(`${change.delta < 0 ? 'grudge' : 'liking'} of ${r.npc} only toward the hero who acted (seat ${turn!.seat}): ${r.reason}`);
        change.seat = String(turn!.seat) as '1' | '2';
      }
      if (change.delta === 0 && !change.kind) continue;
      const next = applyRelation(before, change, [...heroSeats] as ('1' | '2')[]);
      await this.npcStates.upsert({ campaignId: id, npcId: r.npc, met: true, attitude: next.attitude, bonds: next.bonds }, ['campaignId', 'npcId']);
      await this.events.save(this.events.create({ campaignId: id, turnId, type: 'relation', payload: change }));
      if (change.kind) this.log.log(`bond of ${r.npc} with seat ${change.seat}: ${change.kind} (${r.reason})`);
    }
    const patch: Partial<Campaign> = {};
    // New goals join at the end (a quest the scribe still writes into the journal is a side goal too); reached ones were struck out by the books.
    const goals = (l.campaign.goals ?? []).map((g) => ({ ...g }));
    let goalsChanged = false;
    const added = new Set<number>();
    const chapterObjective = l.bundle.campaign.pack.chapters.find((c) => c.id === l.campaign.chapterId)?.objective ?? null;
    const fresh = [...a.goals, ...a.journal.filter((j) => j.kind === 'quest').map((j) => ({ kind: 'side' as const, text: j.text }))];
    for (const g of fresh) {
      const text = g.text.trim().replace(/\s+/g, ' ').replace(/[.!]+$/, '');
      if (!text || sameGoal(text, goals.map((x) => x.text))) continue;
      // Three open goals are as many as the table keeps in mind (and the TV shows): past that the scribe is writing down the next step ("Odciąć nadmiar danych"), not a goal.
      if (goals.filter((x) => !x.done).length >= OPEN_GOALS) {
        this.log.log(`goal dropped, ${OPEN_GOALS} are open already: ${text}`);
        continue;
      }
      // "Ominąć węzeł, aby dotrzeć do szczeliny na piąty pokład": the way to a goal already open, not one more goal.
      const openNow = [...goals.filter((x) => !x.done).map((x) => x.text), ...(chapterObjective ? [chapterObjective] : [])];
      if (stepToward(text, openNow)) {
        this.log.log(`goal dropped, it is a step toward an open one: ${text}`);
        continue;
      }
      if (restatesOpen(text, openNow)) {
        this.log.log(`goal dropped, the open ones say it already: ${text}`);
        continue;
      }
      // "Kupić kawę dla Dess" while the player buys the coffee: the errand of this very turn, done before the goal could be read.
      if (turn && errandOfNow(text, turn.said)) {
        this.log.log(`goal dropped, it is the errand the player does now: ${text}`);
        continue;
      }
      // "Zdecydować, czy podpiąć Ilse do Warstwy, czy wyciągnąć rdzeń": a choice of this very scene, which the next line settles, not a goal to carry.
      if (/(?<!\p{L})czy(?!\p{L}).*(?<!\p{L})czy(?!\p{L})/iu.test(text)) {
        this.log.log(`goal dropped, it is a choice of the moment: ${text}`);
        continue;
      }
      // A chapter's goal from the GM's notes is not the heroes' own; copied in, it hangs open even after the chapter (or the story) closed. The chapter's own goal for the screens is already there, as the main one.
      const chapterGoals = l.bundle.campaign.pack.chapters.flatMap((c) => [c.goal, ...(c.objective ? [c.objective] : [])]);
      if (sameGoal(text, chapterGoals) || chapterGoals.some((c) => fold(c).startsWith(fold(text)))) {
        this.log.log(`goal dropped, it is a chapter goal copied from the notes: ${text}`);
        continue;
      }
      const leaked = unrevealedNames(text, hidden, revealed);
      if (leaked.length) {
        this.log.log(`goal dropped, it names what nobody said yet (${leaked.join(', ')}): ${text}`);
        continue;
      }
      // A favour is an offer, not a goal, until the player says yes; nothing becomes a goal in the turn the player turns something down: the men's container job, turned down, hung open for hours (16.12.2026).
      if (turn && turnsDown(turn.said)) {
        this.log.log(`goal dropped, the player turned something down: ${text}`);
        continue;
      }
      if (favourGoal(text) && !(turn && takesUp(text, turn.said))) {
        this.log.log(`goal dropped, a favour the player did not take on: ${text}`);
        continue;
      }
      // "Uzyskać identyfikator transportu i czas wyjazdu" written down after the reader had shown both (16.12.2026): a goal the story has already met would hang open on the screen.
      if (await this.metAlready(ctx, text)) continue;
      // One main goal at a time: another one the scribe calls main is a side goal next to it.
      const kind = g.kind === 'main' && goals.some((x) => x.kind === 'main' && !x.done) ? 'side' : g.kind;
      goals.push({ id: Math.max(0, ...goals.map((x) => x.id)) + 1, kind, text, done: false, doneAt: null });
      added.add(goals.at(-1)!.id);
      goalsChanged = true;
    }
    if (goalsChanged) patch.goals = goals;
    // The clock moves with the story: the minutes the exchange took (a quarter of an hour at most without words of time going by: a walk down the stairs is not an evening; three minutes for words and deeds on the spot: a standoff at the bar took two hours of game time at fifteen a turn, 16.12.2026), the time of day the story names, a new morning after a night slept. Past midnight is the next day.
    const passes = timePasses(exchange);
    const storyHour = passes ? timeOfDay(a.timeOfDay) : null;
    if (a.timeOfDay && !storyHour) this.log.log(`time of day ${a.timeOfDay} kept out: the exchange says nothing of time going by`);
    const tick = advanceClock(clockNow(this.session.clockOf(l), timeOfDay(l.campaign.timeOfDay ?? this.session.here(l)?.timeOfDay)), { days: a.daysPassed, timeOfDay: storyHour, minutes: Math.min(a.minutesPassed ?? 0, passes ? 720 : turn && !turn.moving ? 3 : 15) });
    patch.clock = tick.clock;
    const hour = periodOf(tick.clock);
    if (hour !== (l.campaign.timeOfDay ?? this.session.here(l)?.timeOfDay)) patch.timeOfDay = hour;
    // Time moves on when the story says so: a night slept, a journey made.
    const cal = l.bundle.world.world.calendar;
    if (cal && tick.days > 0) {
      patch.gameDay = storyDay(cal, l.campaign.gameDay, l.bundle.campaign.pack.startDate) + tick.days;
      const date = gameDate(cal, patch.gameDay);
      await this.events.save(this.events.create({ campaignId: id, turnId, type: 'day', payload: { day: patch.gameDay, label: date.full, passed: tick.days } }));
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
    if (!to && here && a.newPlace[0]) {
      const before = new Set(campaign.locations.map((x) => x.id));
      const visited = new Set([l.bundle.campaign.pack.startLocation, ...(await this.events.find({ where: { campaignId: l.campaign.id, type: 'move' }, select: { payload: true } })).map((m) => (m.payload as { to?: string }).to ?? '')]);
      to = this.improvisePlace(l, a.newPlace[0], here, patch, await this.session.places(l), exchange, visited, await this.placeLore.elsewhere(l).catch(() => []));
      // Only a place made just now brings its people from the scribe's doorway view; a known place has its own.
      improvised = !!to && !before.has(to);
    }
    // People the GM brought in join the cast (with a voice now, a portrait soon) and stand in the scene; so do those seen from the doorway of a new place (the innkeeper behind the counter). A role word ("karczmarka") means someone already known only among those here or where the heroes arrive: the innkeeper of the inn left behind is not the woman behind this counter.
    const at = to ?? here;
    const placed = Object.entries(l.campaign.whereabouts ?? {});
    const around = new Set([...(l.campaign.npcsPresent ?? []), ...placed.filter(([, w]) => w === at).map(([n]) => n)]);
    const elsewhere = new Set(placed.filter(([n, w]) => w !== at && !around.has(n)).map(([n]) => n));
    // Those seen from the doorway of a new place join only when the story shows them: a guard at the gate nobody mentioned is the model's guess.
    const seen = (improvised ? a.newPlace[0]!.people : []).filter((p) => {
      const shown = (p.name && saysName(exchange, p.name)) || named(exchange, { id: '', name: p.label, stranger: p.label, aliases: [] });
      if (!shown) this.log.log(`not joining, the story does not show them at the new place: ${p.label}`);
      return shown;
    });
    // The scribe's long answer often leaves out the people of a scene just reached: then they are asked for on their own, from the narration after the arrival.
    const found = to && to !== here && !a.extras.length && !seen.length ? await this.peopleHere(l, ctx, to, exchange, reached, [...around]) : [];
    if (to && to !== here) {
      const been = new Set([l.bundle.campaign.pack.startLocation, ...(await this.events.find({ where: { campaignId: id, type: 'move' }, select: { payload: true } })).map((m) => (m.payload as { to?: string }).to ?? '')]);
      if (!been.has(to)) await this.nearby(l, ctx, to, afterArrival(exchange, reached), patch);
      // A place found next door earlier and only now walked into gets its picture; one made this very turn is being painted already.
      const place = l.bundle.campaign.locations.find((x) => x.id === to);
      if (place?.imagePrompt && !place.image && !improvised && !this.session.sceneImage(l, to) && !this.sceneArt.painting(id, to)) this.sceneArt.paintPlace(id, to, this.placePicture(place, place.imagePrompt));
    }
    const joined = await this.extras.register(l, [...seen, ...a.extras, ...found, ...this.introductions(l, exchange)], { around, elsewhere, told: exchange });
    // What changed before the eyes gets drawn into the place's picture; a lasting mark stays in it. Not on the way out: the next place shows its own picture.
    const picture = seenHere(a, exchange, here, campaign.locations);
    if (a.picture && !picture) this.log.log(`picture kept out (${paintsPeople(a.picture) ? 'it paints people' : quoted(a.pictureSeen, exchange) ? `another place named, not ${here}` : 'sentence not in the exchange'}): ${a.picture} / ${a.pictureSeen ?? 'no sentence'}`);
    if (here && picture && !(to && to !== here)) this.sceneArt.request(id, { location: here, instruction: picture, lasting: !!patch.placeNotes });
    // Who came here with the heroes (written on the move that brought them): they walk on with them, unlike the people who live here.
    const arrival = here ? await this.events.findOne({ where: { campaignId: id, type: 'move' }, order: { id: 'DESC' } }) : null;
    const cameWith = new Set(arrival?.payload.to === here && Array.isArray(arrival.payload.along) ? (arrival.payload.along as string[]) : []);
    let move: GameEvent | null = null;
    if (to && to !== here) {
      await this.sceneArt.left(id);
      l.campaign.sceneArt = { ...l.campaign.sceneArt, now: null };
      if (to !== l.campaign.locationId) {
        patch.locationId = to;
        move = await this.events.save(this.events.create({ campaignId: id, turnId, type: 'move', payload: { from: l.campaign.locationId, to } }));
      }
    }
    const whereabouts = { ...(l.campaign.whereabouts ?? {}) };
    const spoke = new Set(exchange.split('\n').map((line) => /^([\w:-]+): /.exec(line)?.[1]).filter(Boolean));
    const told = exchange.split('\n').map((line) => line.replace(/^[\w:-]+: /, '')).join('\n');
    // Who stays or parts is the story's word: the player's own line ("Ja zostaję z Juno") is a wish, and says nothing of who is left behind.
    // The exchange opens with the player's own line under the hero's name ("Kilon: Zostawiam Zdziśka, biorę Juno pod rękę"): a wish, not the story.
    const players = l.seats.map((x) => x.character?.name).filter((n): n is string => !!n);
    const story = exchange.split('\n').filter((line) => !playerLine(line, players)).map((line) => line.replace(/^[\w:-]+: /, '')).join('\n');
    const moved = !!to && to !== here;
    // Who walked out while the heroes stayed, in whatever words the story said it.
    const left = moved ? new Set<string>() : await this.gone(l, turnId, ctx, exchange, story);
    // On the way to a new place the scribe likes to bring the old place's people along, or to take a stranger met there for someone of the cast (the trapper from the inn as one of the figures by a fire on the road). From a crowd, someone comes along only when the story says so: they spoke or were named in this exchange, or they were already there. One or two people who walk with the heroes (a guide, a friend) keep walking with them when the exchange speaks of them at all.
    const party = (l.campaign.npcsPresent ?? []).length <= 2;
    const said = exchange.split('\n').filter((line) => playerLine(line, players)).join('\n');
    // The exchange from the line where the heroes reach the new place: "Yun: To mapa…", then "docieracie do kasyna" leaves Yun at his cables.
    const lines = exchange.split('\n');
    const reachedAt = moved && reached ? lines.findIndex((line) => quoted(reached, line)) : -1;
    const there = reachedAt > 0 ? lines.slice(reachedAt).join('\n') : null;
    const spokeThere = new Set(lines.slice(Math.max(0, reachedAt)).map((line) => /^([\w:-]+): /.exec(line)?.[1]).filter(Boolean));
    const stayedBehind = (n: string, npc: Npc) => there !== null && l.campaign.npcsPresent.includes(n) && !(l.campaign.companions ?? []).includes(n) && !cameWith.has(n) && !spokeThere.has(n) && !mentions(there, npc) && !comesAlong(told, npc) && !calledAlong(said, story, npc) && !goesWith(ownWords(exchange, n));
    const present = [
      ...a.npcsPresent.filter((n) => {
        if (!npcIds.has(n)) return false;
        const npc = l.bundle.campaign.npcs.find((x) => x.id === n)!;
        // Someone new in the same place comes in only when the story brings them: they speak, their name is said, or their whole label ("starzec przy ogniu"). A role word alone is often said of a hero ("głos starca" of an old hero) or of anybody.
        // Someone the story shows walking out ("Kasimir wychodzi w deszczową noc") has gone, though the scribe still lists them.
        if (!moved) return !left.has(n) && !walksOff(exchange, npc, players) && (l.campaign.npcsPresent.includes(n) || spoke.has(n) || saysName(told, npc.given ?? npc.name.split(' ')[0]!) || saysLabel(told, npc.stranger));
        // "Zostawiając Olava i chłopca przy ognisku": whoever the story leaves behind stays at the old place, whatever the scribe says; so does a companion the books parted from the heroes this turn.
        if (leftBehind(story, npc) || parted.has(n) || stayedBehind(n, npc)) return false;
        // "Idźcie szybko. Trzymajcie się razem": who sees the heroes off stays where they said it, unless they also say they go along.
        if (!(l.campaign.companions ?? []).includes(n) && sendsOff(ownWords(exchange, n)) && !goesWith(ownWords(exchange, n))) return false;
        // Someone the GM brought in on the way (the guard at the gate, the men by a fire) belongs to that place: they come along only when the story says they go with the heroes, or they talk as one of those who go.
        if (n.startsWith('x-') && whereabouts[n] !== to) return comesAlong(told, npc) || goesWith(ownWords(exchange, n));
        // Only someone who came here with the heroes or whom the exchange talks about: the barman the heroes left behind his counter is no guide, even when he was one of two people in the bar.
        if (party && l.campaign.npcsPresent.includes(n) && (cameWith.has(n) || mentions(told, npc))) return true;
        // A role word ("karczmarka") brings along someone who was with the heroes; anyone else has to speak or be named to be at the new place.
        // Only the story moves people: a player's "przykro mi z powodu siostry" does not bring the dead sister along.
        return whereabouts[n] === to || spoke.has(n) || (l.campaign.npcsPresent.includes(n) && mentions(story, npc)) || saysName(story, npc.given ?? npc.name.split(' ')[0]!);
      }),
      ...joined,
    ];
    if (moved) {
      // Back in a place: those the heroes left there are still there (the scribe only sees who the story names).
      for (const [n, at] of Object.entries(whereabouts)) if (at === to && npcIds.has(n)) present.push(n);
      // A step next door (out of the capsule into the corridor): who was with the heroes and is still in the story there ("Kasimir zaciska pięści") came along, even when the scribe forgot them.
      const from = here ? campaign.locations.find((x) => x.id === here) : undefined;
      const next = !!from && (from.exits.includes(to!) || !!campaign.locations.find((x) => x.id === to)?.exits.includes(from.id));
      // Further off, someone comes along when the player called them ("kiwam na Kasimira", "Kasimir, Juno, idziemy") and the story takes the whole group ("grupa rusza", "pędzicie").
      for (const n of l.campaign.npcsPresent) {
        const npc = l.bundle.campaign.npcs.find((x) => x.id === n);
        if (!npc || present.includes(n) || parted.has(n) || leftBehind(story, npc) || walksOff(exchange, npc, players) || stayedBehind(n, npc)) continue;
        if (sendsOff(ownWords(exchange, n)) && !goesWith(ownWords(exchange, n))) continue;
        if ((next && named(story, npc)) || calledAlong(said, story, npc)) present.push(n);
      }
    } else {
      // The scribe tends to list only those who took part in the exchange. Someone the narration did not even mention has not left: they stay. Someone it mentioned and the scribe dropped did walk off, somewhere unknown, not to wait here.
      for (const n of l.campaign.npcsPresent) {
        if (present.includes(n)) continue;
        const npc = l.bundle.campaign.npcs.find((x) => x.id === n);
        // Who spoke in the exchange is here; who was not even mentioned has not left; nor has who the story shows standing by ("Kilon i Varga stoją obok Bożeny").
        if (npc && !left.has(n) && !walksOff(exchange, npc, players) && (spoke.has(n) || !mentions(told, npc) || stillHere(told, npc))) present.push(n);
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
    // A voice on the phone or from a speaker ("dzwonię do Rhee", "w głośniku słychać jego głos") talks from wherever they are: they do not stand in the scene unless the story brings them in.
    // So does someone the GM labelled as only heard ("Głos z dołu", "Mężczyzna w oddali"): they answer from afar and come in, if at all, in a later turn.
    const voices = present.filter((n) => {
      const npc = l.bundle.campaign.npcs.find((x) => x.id === n)!;
      return !l.campaign.npcsPresent.includes(n) && !companions.has(n) && (onTheLine(exchange, npc) || (n.startsWith('x-') && farLabel(npc.stranger ?? npc.name)));
    });
    if (voices.length) this.log.log(`only a voice, not in the scene: ${voices.join(', ')}`);
    // Whoever threw the hero out stays inside: the scribe put the barman on the street and he threw him out again (19.12.2026).
    patch.npcsPresent = [...new Set(present)].filter((n) => !voices.includes(n) && !(patch.locationId && n === turn?.thrownBy));
    if (move) {
      const along = patch.npcsPresent.filter((n) => l.campaign.npcsPresent.includes(n));
      await this.events.update({ id: move.id }, { payload: { ...move.payload, along } });
    }
    const now = to ?? here;
    if (now) for (const n of patch.npcsPresent) whereabouts[n] = now;
    patch.whereabouts = whereabouts;
    this.extras.paintMissing(l);
    // The people in the scene without a life of their own get one, written after the turn (16.12.2026).
    this.bio.writeMissing(l);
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
    // Every common word of such a label: "robotnikowi Technicznemu" is "robotnikowi technicznemu"; a name inside it ("Laborantka Vellum") stays.
    const roles = l.bundle.campaign.npcs.flatMap((n) => [n.stranger ?? '', ...n.aliases.filter((a) => /^\p{Ll}/u.test(a))]).flatMap((r) => r.split(/\s+/).filter((w, i) => i === 0 || /^\p{Ll}/u.test(w)).map(fold)).filter((r) => r.length >= 4).map((r) => r.slice(0, Math.max(4, r.length - 2)));
    const roleCase = (x: string) => x.replace(/(?<=\s)\p{Lu}\p{Ll}+/gu, (w) => (roles.some((r) => fold(w).startsWith(r)) ? w.charAt(0).toLowerCase() + w.slice(1) : w));
    // A chip that goes where the heroes already are ("Idę do bloku technicznego" in Blok Techniczny) leads nowhere.
    const nowName = this.content.location(l.bundle, now)?.name;
    const goesHere = (x: string) => !!nowName && GOING.test(x) && callsWholePlace(x, nowName);
    // A name the heroes have not heard ("Sprawdzam, czy dace obserwuje") is no word of the player's, in any case.
    const namesUnheard = (x: string) => unheard.some((u) => saysName(x.replace(/(?<!\p{L})\p{Ll}/gu, (c) => c.toUpperCase()), u));
    const chips = (list: string[], seat: string) => (seats.has(seat) ? list.filter((x) => !/\bgracz/i.test(x) && !names.some((n) => x.trim().startsWith(n)) && !byId(x) && !goesHere(x) && !namesUnheard(x)).map(firstPerson).map(roleCase).filter((x, i, all) => !nearDuplicate(x, all.slice(0, i))).slice(0, 3) : []);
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
    // The heroes walk in where the next chapter sends them ("Zejdź do piwnicy…" and they reach the "Chłodnia w piwnicy"), the scribe silent about the chapter: a second look asks whether this one is done (16.12.2026 they spent three turns in the basement with chapter I still open).
    const nextObjective = l.bundle.campaign.pack.chapters[chapters.indexOf(l.campaign.chapterId ?? '') + 1]?.objective;
    const arrived = !a.chapterDone && !overtaken && !!to && to !== here && !!nextObjective && !!nowName && placeIn(nextObjective, nowName) && ctx.chapterActions >= CHAPTER_MIN_TURNS;
    if (arrived) this.log.log(`the heroes are where the next chapter begins (${nowName}), asking whether chapter ${l.campaign.chapterId} is done`);
    // The scribe holds the last chapter back long after the deed that decides it (the proof broadcast to the whole block, still "not done"): a milestone in a long last chapter asks the second look itself, and only its yes ends the story.
    const lastChapter = Math.max(0, chapters.indexOf(l.campaign.chapterId ?? '')) === chapters.length - 1;
    const climax = !a.chapterDone && lastChapter && !!a.milestone && ctx.chapterActions >= PACE_PUSH;
    if (climax) this.log.log(`milestone in the long last chapter ${l.campaign.chapterId}, asking whether the story is decided`);
    const closed = a.chapterDone || overtaken || climax || arrived ? await this.progress.chapterDone(l, turnId, ahead, a.chapterDone || climax || arrived ? (chapterId) => this.confirmGoal(l, chapterId) : undefined) : null;
    if (closed === 'end') {
      // A goal the scribe wrote in the very exchange that ended the story ("Uciec z Arki…" after the epilogue's deed) is a next step that will never come: it would hang open on the finished story.
      if (added.size) {
        const kept = (l.campaign.goals ?? []).filter((g) => !added.has(g.id));
        this.log.log(`goals written as the story ended dropped: ${(l.campaign.goals ?? []).filter((g) => added.has(g.id)).map((g) => g.text).join(' | ')}`);
        await this.campaigns.update(id, { goals: kept });
        l.campaign.goals = kept;
      }
      // The epilogue may fail (the model, the voice); the turn itself is done, and the table can still close the story by hand.
      await this.chronicle.finale(l).catch((e: Error) => this.log.warn(`finale after the last chapter failed: ${e.message}`));
    } else if (closed === 'chapter') await this.reviewGoals(l);
    if (closed !== 'end') await this.keepGoal(l, turnId, exchange, turn?.said);
    await this.session.broadcast(id);
  }

  /** A new chapter: goals of the heroes the story has already left behind (the tunnel they went down turns ago) are struck as reached. The books miss them on the turn it happens, and they would hang on the screen for the rest of the story. */
  private async reviewGoals(l: Loaded): Promise<void> {
    const goals = (l.campaign.goals ?? []).map((g) => ({ ...g }));
    const open = goals.filter((g) => !g.done);
    if (!open.length) return;
    const ctx = await this.session.context(l, { wiki: false });
    const at = new Date().toISOString();
    let changed = false;
    for (const g of open) if (await this.confirmed(ctx, '', g.text)) Object.assign(g, { done: true, doneAt: at }), (changed = true);
    if (!changed) return;
    await this.campaigns.update(l.campaign.id, { goals });
    l.campaign.goals = goals;
  }

  /** Once enough new lines have gathered since the last fold, fold them into the running summary. */
  private async maybeSummarise(l: Loaded, signal?: AbortSignal): Promise<void> {
    const upTo = await this.summarisedUpTo(l.campaign.id);
    // The newest unfolded lines, at most two batches: an old backlog is skipped rather than folded over several turns, each one blocking the table.
    const lines = (await this.transcript.find({ where: { campaignId: l.campaign.id, channel: 'play', id: MoreThan(upTo) }, order: { id: 'DESC' }, take: SUMMARY_EVERY * 2 })).reverse();
    if (lines.length < SUMMARY_EVERY) return;
    try {
      const t0 = Date.now();
      const summary = await foldMemory(this.llm, l.campaign.summary, lines.map((x) => `${x.speakerName}: ${x.text}`), { signal });
      if (signal?.aborted) return;
      l.campaign.summary = summary;
      await this.campaigns.update(l.campaign.id, { summary });
      this.log.log(`story so far folded in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId: null, type: 'summary', payload: { upTo: lines.at(-1)!.id } }));
    } catch (e) {
      if (signal?.aborted) return void this.log.log('folding the story so far cut short by a new turn');
      this.log.warn(`summary failed: ${(e as Error).message}`);
    }
  }

  /** Id of the last transcript line already folded into the summary ('0' when none). */
  async summarisedUpTo(campaignId: string): Promise<string> {
    const last = await this.events.findOne({ where: { campaignId, type: 'summary' }, order: { id: 'DESC' } });
    return String(last?.payload.upTo ?? '0');
  }
}

/** How many of the last player turns a quarrel is remembered for. */
const QUARREL_TURNS = 12;
/** Who runs or guards a place, by their role (folded). */
const HOST = /(?<![a-z])(?:barman\w*|karczmar\w*|gospod\w*|wlasciciel\w*|sprzedaw\w*|kramar\w*|kupiec|ochroniarz\w*|straznik\w*)/;

/** A player's turn as the books read it: who spoke, their own words, the GM's lines ("speaker: text"), and whether the rules already let their hero use an elixir. */
/** A purchase settled or held in code this turn: the books leave its money and goods alone. */
type Deal = { note: string; settled: boolean; hold: string[] };

type PlayerTurn = { seat: SeatNo; said: string; narration: string; using?: boolean; moving?: boolean; thrownBy?: string; gifts?: boolean; blocked?: string[]; blockedMoney?: boolean; took?: string[]; cash?: number | null; deal?: Deal };

/** The skill a theft is rolled on: deft hands, else stealth, else what the interpreter chose. */
function theftSkill(ruleset: Ruleset, chosen: string): string {
  return ['sleight', 'stealth'].find((k) => ruleset.skills.some((s) => s.key === k)) ?? chosen;
}

/** The note for taking what is someone's: a theft, settled by the roll, and they react when they see it. */
function theftLine(v: TakeVerdict, ctx: GameContext): string {
  const id = v.thing?.holder ?? v.thing?.owner;
  const n = ctx.npcsPresent.find((x) => x.id === id);
  const who = n ? nameLabel(n, ctx.knownNames[n.id]) : v.thing ? 'kogoś innego' : 'gospodarza tego miejsca albo kogoś z obecnych';
  return `USTALONY FAKT: ${v.thing?.name ?? v.take} należy do: ${who}. Zabranie to kradzież: wynik testu mówi, czy się udało. Przy porażce właściciel albo świadek łapie bohatera na gorącym uczynku i od razu działa (odbiera, uderza, wyrzuca, wzywa ochronę), a rzecz zostaje na miejscu.`;
}

/** The note for picking up again what the hero took before (the chips gathered twice, 16.12.2026). */
function takenLine(heroName: string): string {
  return `USTALONY FAKT: tego już tu nie ma: ${heroName} zabrał to wcześniej i ma to przy sobie. Opisz jednym zdaniem puste miejsce. Bez nowego znaleziska ani kwoty.`;
}

/** Whether the text names this character in any form: their id (usually the short name), their name or a part of it, their stranger label, an alias ("Jorunn", "Jorunn Frosthild", "karczmarka", "Ambrela" for "Ambrel"). */
export function mentions(text: string, npc: { id: string; name: string; stranger?: string; aliases: string[] }): boolean {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  // In an alias of more words a capitalised one after the first names someone else: "brat Ilse" is no mention of Kasimir where only Ilse is spoken of.
  const own = (x: string) => (x.match(/\p{L}+/gu) ?? []).filter((w, i) => i === 0 || !/^\p{Lu}/u.test(w));
  const stems = [npc.id, npc.name, npc.stranger ?? '', ...npc.aliases.map((a) => own(a).join(' '))]
    .flatMap((x) => x.toLowerCase().match(/\p{L}+/gu) ?? [])
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w))
    .map((w) => w.slice(0, Math.max(4, w.length - 2)));
  return stems.some((stem) => words.some((w) => w.startsWith(stem)));
}

/** Words that leave someone behind: "zostawiając", "zostaje", "pozostają", "żegna". */
const STAYS = /(?<!\p{L})(?:po)?(?:zostaw|zostaj|zostal|zosta[łn]|żegn)\p{L}*/iu;

/** Words of going along with the heroes: "idzie z wami", "rusza za nimi", "towarzyszy", "prowadzi was", "idzie przed wami", "wskazuje wam drogę i idzie przodem" (a hand that shows the way from the door stays at the door). */
const ALONG = /(?<!\p{L})(?:(?:idzie|idą|szedł|szła|szli|rusza|ruszają|ruszył\p{L}*|podąża\p{L}*|wędruje|wędrują|jedzie|jadą)\s+(?:\p{L}+\s+)?(?:z|za)\s+(?:wami|nami|nimi|nim|nią|tobą|bohater\p{L}*)|towarzysz\p{L}*|prowadzi\s+(?:was|ich|cię|ciebie|nas)|dołącza\p{L}*|razem\s+ze?(?!\p{L})|ze\s+sobą|przed\s+(?:wami|tobą|nimi)|wskazuj\p{L}*\s+(?:wam\s+|ci\s+)?drog\p{L}*,?\s+(?:i\s+)?(?:idzie|idąc|rusza|ruszając|prowadzi|prowadząc))/iu;

/** What a portrait prompt says of the person's look, without its background, light and style: "An elderly man with a long beard and a pointed hat." */
export function looks(portrait: string): string {
  return portrait
    .split(/(?<=\.)\s+/)
    .filter((s) => s.trim() && !/background|lighting|light |style|portrait|painting|illustration|framing|close-up/i.test(s))
    .slice(0, 2)
    .join(' ')
    .replace(/\.$/, '');
}

/** A hero going somewhere: "idę", "wychodzimy", "ruszam", "spadam stąd". */
const GOING = /(?<!\p{L})(?:idę|idziemy|pójdę|pójdziemy|wychodzę|wychodzimy|ruszam|ruszamy|wyruszam|wyruszamy|jadę|jedziemy|wracam|wracamy|wędruję|wędrujemy|schodzę|schodzimy|wchodzę|wchodzimy|przechodzę|przechodzimy|uciekam|uciekamy|biegnę|biegniemy|spadam|spadamy|zmywam\s+się|zwijam\s+się|udaję\s+się|udajemy\s+się|wsiadam|wsiadamy|skaczę|wspinam\s+się|zjeżdżam)(?!\p{L})/iu;
/** The player giving something away: "daję jej chip", "oddaję paczkę", "przekazuję jednostkę". */
const HANDS_OVER = /(?<!\p{L})(?:daję|dajemy|oddaję|oddajemy|oddam|przekazuję|przekazujemy|wręczam|wręczamy|podaję|podajemy|dostarczam|dostarczamy|sprzedaję|sprzedajemy|zostawiam)(?!\p{L})/iu;
/** A few steps the player takes, which leave the hero where they are: "odchodzę dwa kroki", "robię krok w tył", "cofam się". */
const FEW_STEPS = /(?<!\p{L})(?:(?:jeden|dwa|trzy|cztery|kilka|parę|pół|o)\s+krok\p{L}*|krok\p{L}*\s+(?:w\s+tył|do\s+tyłu|w\s+bok|dalej|bliżej|naprzód|do\s+przodu)|(?:robię|stawiam)\s+krok\p{L}*|cofam\s+się|odsuwam\s+się|przesuwam\s+się|odstępuję)(?!\p{L})/iu;
/** Whether the player's line in the exchange (its first line) only takes a few steps. */
export function fewSteps(exchange: string): boolean {
  return FEW_STEPS.test((exchange.split('\n')[0] ?? '').replace(/^[^:]+: /, ''));
}
/** Neither the player sends the hero anywhere (the first line of the exchange) nor anyone in the story takes them along. */
export function sentNowhere(exchange: string): boolean {
  const [first = '', ...rest] = exchange.split('\n');
  return !GOING.test(first.replace(/^[^:]+: /, '')) && !TAKEN_ALONG.test(rest.join('\n'));
}
/** Someone taking the heroes somewhere: "prowadzi cię", "wyrzuca was za drzwi", "strażnicy eskortują". */
const TAKEN_ALONG = /(?<!\p{L})(?:prowadz\p{L}*|wyprowadz\p{L}*|odprowadz\p{L}*|zaprowadz\p{L}*|wyrzuc\p{L}*|wypych\p{L}*|wypchn\p{L}*|ciągn\p{L}*|zaciąg\p{L}*|wlecz\p{L}*|eskort\p{L}*|zabiera\s+(?:cię|was)|każe\s+(?:ci|wam)|zmusza\p{L}*|porywa\p{L}*|aresztuj\p{L}*|wsadza\p{L}*|niesie\s+(?:cię|was)|unosi\s+(?:cię|was)|wciąga\s+(?:cię|was))(?!\p{L})/iu;

/** Someone on the way in the story: "przechodzą przez drzwi", "docieracie do kasyna", "ruszają", "drzwi zamykają się za nimi", "wylatujesz na zewnątrz" (thrown out of the bar, kr-a06, 17.12.2026). */
const MOTION = /(?<!\p{L})(?:przechodz\p{L}*|przeszli|przeszł\p{L}*|wchodz\p{L}*|weszli|weszł\p{L}*|wejdzie\p{L}*|wychodz\p{L}*|wyszli|wyszł\p{L}*|idą|idzie|idziecie|idziesz|szli|szła|szedł|rusza\p{L}*|ruszył\p{L}*|ruszy\p{L}*|docier\p{L}*|dotar\p{L}*|dociera\p{L}*|wraca\p{L}*|wrócił\p{L}*|wrócil\p{L}*|schodz\p{L}*|zeszli|zeszł\p{L}*|wspina\p{L}*|przeciska\p{L}*|wsiada\p{L}*|biegn\p{L}*|biegi\p{L}*|ucieka\p{L}*|uciekł\p{L}*|wbiega\p{L}*|wpada\p{L}*|przekracza\p{L}*|przekroczy\p{L}*|opuszcza\p{L}*|opuścił\p{L}*|opuściliście|zmierza\p{L}*|kieruj\p{L}*\s+się|udaj\p{L}*\s+się|udał\p{L}*\s+się|prowadzi\s+(?:was|ich|cię)|jad\p{L}*|jedzie\p{L}*|maszeruj\p{L}*|marsz\p{L}*|wędruj\p{L}*|zjeżdża\p{L}*|wjeżdża\p{L}*|przybywa\p{L}*|ląduj\p{L}*|wylatuj\p{L}*|wyleciał\p{L}*|wypadasz|wypadacie|wypadł\p{L}*|wyrzuca\s+(?:cię|was)|wyrzucon\p{L}*|wypchnięt\p{L}*|wypycha\s+(?:cię|was)|się\s+za\s+(?:nimi|wami|tobą))(?!\p{L})/iu;

/** Whether anybody goes anywhere in this exchange: the player says their hero goes ("idziemy", "wchodzę"), or the story shows someone on the way. Its first line is the player's. */
export function headsOff(exchange: string): boolean {
  const [said = '', ...story] = exchange.split('\n');
  return GOING.test(said.replace(/^[^:]+: /, '')) || story.some((line) => MOTION.test(line.replace(/^[\w:-]+: /, '')));
}

/** Whether the sentence takes the heroes through this place on the way somewhere else: "wracają przez korytarz Piątego Pokładu, aż docierają do baru Rdza i Piana". The place's first word (its head noun) after "przez", and a later "do" after a verb of getting there. */
export function passedThrough(sentence: string, placeName: string): boolean {
  const head = fold(placeName.split(/\s+/).find((w) => w.length >= 4) ?? '').slice(0, 5);
  if (head.length < 4) return false;
  const text = fold(sentence);
  const via = [...text.matchAll(/(?<!\p{L})przez\s+((?:\p{L}+\s+){0,2}?\p{L}+)/gu)].find((m) => m[1]!.split(/\s+/).some((w) => w.startsWith(head)));
  if (!via) return false;
  return /(?<!\p{L})(?:docier|dociera|dotar|trafia|dochodz|doszli|wchodz|wchodza|wejda|weszli|zmierza|ida|idzie|kieruja sie)\p{L}*\s+(?:\p{L}+\s+)?do(?!\p{L})/u.test(text.slice(via.index! + via[0].length));
}

/** "Czekają przy progu kapsuły 31-17", "stoją przed barem": every mention of the place (its head noun) is a spot outside its door, and nobody goes in. */
export function onlyOutside(sentence: string, placeName: string): boolean {
  const head = fold(placeName.split(/\s+/).find((w) => w.length >= 4) ?? '').slice(0, 5);
  if (head.length < 4) return false;
  const text = fold(sentence);
  if (/(?<!\p{L})(?:wchodz|weszl|wszedl|wejd|wkracz|wnetrz|w srodku)/u.test(text)) return false;
  const mentions = [...text.matchAll(/\p{L}+/gu)].filter((m) => m[0].startsWith(head));
  return mentions.length > 0 && mentions.every((m) => /(?<!\p{L})(?:przy progu|na progu|przed|pod drzwiami|u drzwi|przy drzwiach|u wejscia do|przy wejsciu do|obok|naprzeciw)\s+(?:\p{L}+\s+)?$/u.test(text.slice(0, m.index)));
}

/** Whether a sentence shows someone on the way or names the place itself (its head noun): what the proof of a move must at least do. */
export function showsArrival(sentence: string, placeName: string): boolean {
  if (MOTION.test(sentence)) return true;
  const head = fold(placeName.split(/\s+/).find((w) => w.length >= 4) ?? '').slice(0, 5);
  return head.length >= 4 && fold(sentence).split(/[^a-z0-9]+/).some((w) => w.startsWith(head));
}

/** Someone the heroes won over warms up again only this many player turns later. */
const WARMS_EVERY = 3;

/** How long a warmed GM prompt counts as read: past it, a screen that joins warms it again. */
const WARM_EVERY = 10 * 60_000;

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

/** A chapter's objective names this place by one of its longer words, in any form ("Zejdź do piwnicy" for "Chłodnia w piwnicy"). */
export function placeIn(objective: string, placeName: string): boolean {
  const words = fold(objective).match(/\p{L}+/gu) ?? [];
  // The word less its ending, and an ending no longer than three letters: "piwnicy" is "piwnica", "światła" is no "świątynia".
  return (fold(placeName).match(/\p{L}+/gu) ?? []).filter((w) => w.length >= 5).some((w) => words.some((x) => x.startsWith(w.slice(0, Math.max(4, w.length - 2))) && Math.abs(x.length - w.length) <= 3));
}

/** Verbs of being right here, in the present ("stoi", "patrzy", "zaciska pięści"), folded. */
const HERE_NOW = /(?<!\p{L})(?:stoi|stoja|stojac|siedzi|siedza|czeka|czekaja|patrzy|patrza|patrzac|obserwuje|obserwuja|trzyma|trzymaja|trzymajac|kiwa|zaciska|wciaga|cofa sie|przyglada sie|zerka|drzy|marszczy|kuli sie|przestepuje|oddycha)(?!\p{L})/u;

/** The story shows this person still in the scene: a sentence that names them says they stand, look or wait here ("Kilon i Varga stoją obok Bożeny, patrząc na dziewczynę"). */
export function stillHere(told: string, npc: { id: string; name: string; stranger?: string; aliases: string[] }): boolean {
  // By name only: words of a label ("pod drzwiami") are in many sentences about others.
  const byName = { id: npc.id, name: npc.name, aliases: npc.aliases.filter((a) => /^\p{Lu}/u.test(a)) };
  return (told.match(/[^.!?…\n]+[.!?…]*/g) ?? []).some((x) => mentions(x, byName) && HERE_NOW.test(fold(x)));
}

/** People, their bodies and their parts in a picture instruction: painted into a finished scene they came out as grotesque smudges ("Add a large man with a scarred face holding a hammer…", 16.12.2026); the people of a scene show on their portraits instead. */
const PEOPLE_IN_PICTURE = /\b(?:man|men|woman|women|person|persons|people|figure|figures|guy|guys|boy|boys|girl|girls|child|children|kid|kids|crowd|someone|somebody|he|she|his|her|him|they|them|body|bodies|corpse|corpses|hand|hands|face|faces|head|heads|arm|arms|leg|legs|bartender|barman|barmaid|innkeeper|guard|guards|soldier|soldiers|stranger|strangers|hero|heroes|character|characters|thug|thugs|merchant|customer|customers|patron|patrons|worker|workers|elder|knight|priest|wizard|witch|thief|player|players|silhouette|silhouettes)\b/i;

/** Whether a picture instruction paints people into the scene. */
export function paintsPeople(instruction: string): boolean {
  return PEOPLE_IN_PICTURE.test(instruction);
}

/** The scribe's picture change when the narration shows it in this place: its sentence is in the exchange and names no other place ("ekran windy w maszynowni" is not drawn into the bar). */
export function seenHere(a: Pick<Aftermath, 'picture' | 'pictureSeen'>, exchange: string, here: string | null, places: { id: string; name: string }[]): string | null {
  const picture = a.picture?.trim();
  const seen = a.pictureSeen?.trim();
  if (!picture || !seen || !quoted(seen, exchange) || paintsPeople(picture)) return null;
  // A name of more words needs them all: "panelu bramy" in this corridor is no "Brama Arki"; "windy w maszynowni" is "Maszynownia windy".
  return places.some((p) => p.id !== here && (p.name.trim().includes(' ') ? callsWholePlace(seen, p.name) : callsPlace(seen, p.name))) ? null : picture;
}

/** Whether a text says every word of a place's name, in any declined form ("do maszynowni windy" for "Maszynownia windy"); short words ("na", "w") need not be there. */
export function callsWholePlace(text: string, name: string): boolean {
  const words: string[] = fold(text).match(/[\p{L}\d]+/gu) ?? [];
  return (fold(name).match(/[\p{L}\d]+/gu) ?? []).filter((w) => w.length > 2 || /^\d/.test(w)).every((part) => (/^\d/.test(part) ? words.includes(part) : words.some((w) => w.startsWith(part.slice(0, Math.max(3, part.length - 2))))));
}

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

/** The key of the person a name stands for: the key itself, or the one person whose name, given name or alias it is ("Dess" for "dozorczyni"). Anything else stays as it was. */
export function castKey(npcs: readonly Person[], said: string): string {
  if (npcs.some((n) => n.id === said)) return said;
  const key = fold(said.trim());
  const who = npcs.filter((n) => [n.name, n.given, n.stranger, ...n.aliases].some((x) => !!x && fold(x) === key));
  return who.length === 1 ? who[0]!.id : said;
}

/** Whether a text calls someone by name (given or first name, a capitalised alias), by their stranger label, or by its role words before any "z", "od", "przy" ("strażnik" of "Stary strażnik", "dziewczyna" of "Dziewczyna z kapsuły 31-20"). A word of what follows is not them: "Kapsuła pozostaje ciemna" says nothing of the girl from the capsule. */
/** Words of a voice that comes through a device: a call, a speaker, a message. */
const ON_THE_LINE = /(?<![a-z])(?:dzwoni\w*|dzwonie|zadzwon\w*|polaczeni\w*|polacz\w*|komunikator\w*|telefon\w*|sluchawk\w*|glosnik\w*|interkom\w*|domofon\w*|holo\w*|radi\w*|krotkofalowk\w*|transmisj\w*|nagrani\w*|wiadomosc\w*)(?![a-z])/;
/** A screen or a camera: someone seen on it is not in the room. */
const SCREEN = /(?<![a-z])(?:ekran\w*|kamer\w*|wideo|monitor\w*|hologram\w*)(?![a-z])/;
/** Words of someone coming in person. */
const ARRIVES = /(?<![a-z])(?:wchodzi|weszl\w*|wszedl|przychodzi|przyszl\w*|przyszedl|zjawia|pojawia sie w|staje w drzwiach|wpada do|dociera|przybywa|przybyl\w*|zbiega|wbiega)(?![a-z])/;
/** Whether someone speaks in this exchange only through a device: a call or a speaker is in the lines before their first word or in a sentence naming them, and no sentence naming them brings them in. */
export function onTheLine(exchange: string, npc: Person): boolean {
  const lines = exchange.split('\n');
  const first = lines.findIndex((x) => x.startsWith(`${npc.id}: `));
  const before = first > 0 ? lines.slice(Math.max(0, first - 3), first).join(' ') : '';
  const sentences = exchange.split(/(?<=[.!?…])\s+|\n/).filter((x) => !x.startsWith(`${npc.id}: `) && named(x, npc));
  // Someone the story shows standing behind the counter ("Hanu stoi za ladą, a jego ręka uderza w takt muzyki z głośników") is in the room, whatever plays from the speakers; one who "patrzy prosto w kamerę" is still on the screen.
  const inRoom = (x: string) => x.split(/[,;]\s*/u).some((part) => named(part, npc) && HERE_NOW.test(fold(part)) && !ON_THE_LINE.test(fold(part)) && !SCREEN.test(fold(part)));
  if (sentences.some((x) => ARRIVES.test(fold(x)) || inRoom(x))) return false;
  return ON_THE_LINE.test(fold(before)) || sentences.some((x) => ON_THE_LINE.test(fold(x)));
}

/** The adventure's one place whose name starts with the same noun ("Kasyno …"), not visited yet; improvised places ("p-…") never count. Failing that, the one place whose name has that noun in another form ("Piwnica Ula 14" is the pack's "Chłodnia w piwnicy"). */
export function preparedPlace<T extends { id: string; name: string }>(locations: readonly T[], name: string, visited: ReadonlySet<string>): T | null {
  const head = (x: string) => fold(x).match(/\p{L}+/u)?.[0] ?? '';
  const noun = head(name);
  if (noun.length < 4) return null;
  const own = locations.filter((x) => !x.id.startsWith('p-'));
  const kin = own.filter((x) => head(x.name) === noun);
  if (kin.length) return kin.length === 1 && !visited.has(kin[0]!.id) ? kin[0]! : null;
  if (noun.length < 5) return null;
  const inName = own.filter((x) => (fold(x.name).match(/\p{L}+/gu) ?? []).some((w) => w.length >= 5 && w.slice(0, 5) === noun.slice(0, 5)));
  return inName.length === 1 && !visited.has(inName[0]!.id) ? inName[0]! : null;
}

/** The same place name, the words in any order: "Schody Szkieletowe" is the pack's "Szkieletowe Schody". */
export function samePlaceName(a: string, b: string): boolean {
  const words = (x: string) => (fold(x).match(/\p{L}+|\d+/gu) ?? []).sort().join(' ');
  return words(a) === words(b);
}

/** A label for someone heard, not seen: "Głos z tłumu", "Mężczyzna w oddali", "Kobieta zza drzwi". */
export function farLabel(label: string): boolean {
  return /^glos(?![a-z])|(?<![a-z])(?:w oddali|z oddali|zza \w+|z glebi|z dolu|z gory|z ciemnosci)(?![a-z])/.test(fold(label));
}

/** Words for a person that say nothing of who they are: with the rest of a stranger's label ("postać w kapturze") they call the "Mężczyzna w kapturze". "Ktoś" is anyone, not him. */
const ANYONE = ['postać', 'osoba', 'nieznajomy', 'obcy', 'sylwetka'];

/** Tells whether a text calls someone by their whole stranger label ("stary strażnik"), each word in any declined form, or by a word for anyone with the rest of it ("postać w kapturze" for the "Mężczyzna w kapturze"); a number in the label has to be said too. */
export function saysStranger(text: string, label: string | undefined): boolean {
  if (saysLabel(text, label)) return true;
  const rest = (label ?? '').trim().split(/\s+/).slice(1).join(' ');
  if (!/\p{L}{4,}/u.test(rest) || !(rest.match(/\d+/g) ?? []).every((d) => text.includes(d))) return false;
  return ANYONE.some((w) => saysLabel(text, `${w} ${rest}`));
}

export function named(text: string, npc: Person): boolean {
  if (saysOwnName(text, npc) || saysStranger(text, npc.stranger)) return true;
  // The noun of the label only: "techniczny" of "Pracownik techniczny" is said of the block the heroes walk to, not of him.
  const head = roleCaption(npc.stranger ?? '').toLowerCase();
  const stems = (head.match(/\p{L}+/gu) ?? []).filter((w) => w.length >= 4 && !STOP_WORDS.has(w)).map((w) => w.slice(0, Math.max(4, w.length - 2)));
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  return stems.some((stem) => words.some((w) => w.startsWith(stem)));
}

/** Whether a made-up place is only the road to another place of the story: its description names that place, or a sentence of the place it was found at names both ("Z peronów prowadzi schodowa kładka do strefy przeładunkowej"). */
export function leadsTo(name: string, about: string, from: string, others: readonly { name: string }[]): boolean {
  const named = (text: string) => others.some((o) => saysLabel(text, o.name));
  return named(about) || from.split(/(?<=[.!?])\s+/).some((sentence) => saysLabel(sentence, name) && named(sentence));
}

/** The exchange from the sentence where the heroes reach a place, or all of it but the player's own words when that sentence is not known. */
function afterArrival(exchange: string, reached: string | undefined): string {
  const at = reached ? exchange.indexOf(reached) : -1;
  return (at >= 0 ? exchange.slice(at) : exchange.split('\n').slice(1).join('\n')).trim();
}

/** A place the heroes reach for the first time gets places made up next door until it has this many roads. */
const NEAR_ROADS = 3;
/** At most this many places made during one story: past it the map stops growing on its own. */
const MAX_PLACES = 40;

/** Money a hero got, as the books settled it. */
type Gain = { seat: '1' | '2'; delta: number; evidence: string };

/** Steps toward the main goal: open at once, and finished ones kept struck out. */
const STEPS_OPEN = 3;
const STEPS_KEPT = 2;

/** How many goals may be open at once. */
const OPEN_GOALS = 3;

const HOURS = ['rano', 'południe', 'popołudnie', 'wieczór', 'noc'] as const;
/** The scribe's time of day as one of the five the table knows ("wczesny ranek" is "rano"), or null. */
export function timeOfDay(said: string | null | undefined): string | null {
  const t = fold(said ?? '');
  if (!t) return null;
  if (/popoludn/.test(t)) return 'popołudnie';
  if (/poludn|dzien/.test(t)) return 'południe';
  if (/rano|ranek|rank|swit|poranek/.test(t)) return 'rano';
  if (/wieczor|zmierzch|zmrok/.test(t)) return 'wieczór';
  if (/noc|polnoc/.test(t)) return 'noc';
  return HOURS.find((h) => fold(h) === t) ?? null;
}

/** Words of time going by: a time of day named, hours passing, a sleep, a wait ("czekają do zmroku", "mija godzina", "budzi się"). */
const TIME_PASSES = /(?<![a-z])(?:rano|ranek|ranka|rankiem|poranek|poranku|swit\w*|poludni\w*|popoludni\w*|wieczor\w*|zmierzch\w*|zmrok\w*|noc|noca|nocy|nocn\w*|polnoc\w*|godzin\w*|mija\w*|minel\w*|uplyw\w*|uplyn\w*|zasypia\w*|zasnel\w*|budzi\w*|obudzi\w*|przespa\w*|czeka\w* (?:do|az|na zmrok|na swit)|slonce|slonca|ciemnieje|sciemnia\w*|zachod\w*|jasnieje|rozjasnia\w*)(?![a-z])/;
export function timePasses(text: string): boolean {
  return TIME_PASSES.test(fold(text));
}

/** A place name that names one place, not a kind of place: a later word with a capital or a number ("Bar Pod Rurą", "Korytarz piętra 31"), unlike "Karczma" or "Klatka schodowa". */
export function properPlaceName(name: string): boolean {
  return name.trim().split(/\s+/).slice(1).some((w) => /^[\p{Lu}\d]/u.test(w));
}

/** A line of the exchange said by a player: under their seat ("seat:1: ...") or under their hero's name ("Kilon: ...", "Bożowaleczna Bożena: ..."). */
export function playerLine(line: string, players: readonly string[]): boolean {
  return line.startsWith('seat:') || players.some((n) => line.startsWith(`${n}: `));
}

export function leftBehind(text: string, npc: Person): boolean {
  return text.split(/(?<=[.!?…])\s+|\n/u).some((s) => {
    // "Juno i Kilon idą za nią, a Hanu zostaje przy barze": who stays is in the same part of the sentence as the staying.
    const parts = s.split(/,\s*(?:a|ale|zaś|lecz|natomiast|podczas gdy|gdy|kiedy)\s+|;\s*/u);
    return parts.some((p) => STAYS.test(p.replace(STAYS_WITH, ' ')) && named(p.replace(STAYS_WITH, ' '), npc)) || [...s.matchAll(GONE)].some((m) => named(m[1]!, npc));
  });
}

/** Words of walking out of the place: "wychodzi", "odchodzi", "wybiega", "znika za drzwiami". "Przed wyjściem" and a smile gone from a face are no one leaving; nor is someone who "znika w cieniu regałów", still in the room. */
const LEAVES = /(?<!\p{L})(?:wychodzi|wychodzą|wyszedł|wyszła|wyszli|odchodzi|odchodzą|odszedł|odeszła|odeszli|wybiega|wybiegają|wybiegł\p{L}*|odjeżdża|odjeżdżają|odjechał\p{L}*|oddala\s+się|oddalają\s+się|znika\s+(?:w(?!\s+cieniu)|za|na)(?!\p{L}))(?!\p{L})/iu;
/** Any word of someone going away, however told ("biegnie w stronę schodów", "rzuca się do ucieczki", "opuszcza peron", "znika"): only a hint that the question who walked out is worth asking. */
const GOING_AWAY = /(?<!\p{L})(?:wyjści\p{L}*|wyjść\p{L}*|wychodz\p{L}*|wyszedł|wyszł\p{L}*|wyszli|ucie\p{L}*|uciek\p{L}*|bieg\p{L}*|biegn\p{L}*|pędz\p{L}*|odbieg\p{L}*|wybieg\p{L}*|opuszcz\p{L}*|opuści\p{L}*|opuść\p{L}*|znik\p{L}*|odchodz\p{L}*|odszed\p{L}*|odesz\p{L}*|oddal\p{L}*|odjeżdż\p{L}*|odjecha\p{L}*|odjad\p{L}*|rusza\p{L}*|ruszy\p{L}*|zmyka\p{L}*|rozbieg\p{L}*|ewaku\p{L}*|wynosi|wynoszą|wyprowadz\p{L}*|odprowadz\p{L}*)(?!\p{L})/iu;
/** Going with the heroes, so not away from them: "wychodzi z wami", "razem z nimi", "przed wami". */
const WITH_HEROES = /(?<!\p{L})(?:ze?\s+(?:wami|nami|tobą|nimi|bohater\p{L}*)|razem|za\s+(?:wami|tobą))(?!\p{L})/iu;

/** Tells whether the story shows someone walk out of the place and not come back in the same exchange: the last word about them decides ("Kasimir wychodzi w deszczową noc"); their own later line or a mention without leaving ("Kasimir wraca") means they are here. Only the story counts, not the players' lines. Watching someone go is not going: the leaving has to be in the same part of the sentence as the person. */
export function walksOff(exchange: string, npc: Person, players: readonly string[] = []): boolean {
  let off = false;
  for (const line of exchange.split('\n')) {
    const speaker = /^([\w:-]+): /.exec(line)?.[1];
    if (playerLine(line, players)) continue;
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

/** A player's words that take someone along ("kiwam na Kasimira", "Kasimir, Juno, idziemy", "biorę Juno za rękę"). */
const TAKES_ALONG = /(?<!\p{L})(?:idziemy|chodźmy|chodźcie|biegniemy|ruszamy|jedziemy|wracamy|uciekamy|za\s+mną|kiwam|biorę|łapię|zabieram|ciągnę)(?!\p{L})/iu;
/** The story moving the whole group: "grupa", "wszyscy", "razem", "towarzysze", or the plural "you" of a verb ("pędzicie", "wchodzicie"), which a solo game's GM uses only for the hero with company. */
const GROUP_MOVES = /(?<!\p{L})(?:grupa|grupą|wszyscy|razem|towarzysz\p{L}*|drużyn\p{L}*|\p{L}{3,}(?:acie|ecie|icie|ycie))(?!\p{L})/iu;
/** Tells whether the player called someone along and the story took the group, without leaving them behind. */
export function calledAlong(said: string, story: string, npc: Person): boolean {
  return named(said, npc) && TAKES_ALONG.test(said) && GROUP_MOVES.test(story);
}

/** Words that see the heroes off: "Idźcie", "Trzymajcie się", "Powodzenia", "Uważajcie na siebie". */
const SEE_OFF = /(?<!\p{L})(?:idźcie|idź|jedźcie|jedź|ruszajcie|leć|lećcie|trzymajcie\s+się|trzymaj\s+się|powodzenia|uważajcie\s+na\s+siebie|uważaj\s+na\s+siebie|do\s+zobaczenia|bywajcie|żegnajcie|szczęśliwej\s+drogi)(?!\p{L})/iu;
/** Tells whether someone's own words send the heroes on their way, so they are not the ones going. */
export function sendsOff(own: string): boolean {
  return SEE_OFF.test(own);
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
  sprawdzic: 'Sprawdzam', zapytac: 'Pytam', spytac: 'Pytam', poprosic: 'Proszę', przeszukac: 'Przeszukuję', spojrzec: 'Patrzę', popatrzec: 'Patrzę', podejsc: 'Podchodzę', zbadac: 'Badam', zwrocic: 'Zwracam', wyciagnac: 'Wyciągam', obejrzec: 'Oglądam', porozmawiac: 'Rozmawiam', przyjrzec: 'Przyglądam', sprobowac: 'Próbuję', otworzyc: 'Otwieram', dotknac: 'Dotykam', pomoc: 'Pomagam', isc: 'Idę', pojsc: 'Idę', wyjsc: 'Wychodzę', wejsc: 'Wchodzę', usiasc: 'Siadam', zamowic: 'Zamawiam', ukryc: 'Chowam', schowac: 'Chowam', zaatakowac: 'Atakuję', uspokoic: 'Uspokajam', przekonac: 'Przekonuję', poszukac: 'Szukam', odszukac: 'Szukam', szukac: 'Szukam', przeczytac: 'Czytam', nasluchiwac: 'Nasłuchuję', rozejrzec: 'Rozglądam', wypytac: 'Wypytuję', zawolac: 'Wołam', opatrzyc: 'Opatruję', zaproponowac: 'Proponuję', podac: 'Podaję', zostac: 'Zostaję', wrocic: 'Wracam', sledzic: 'Śledzę', zlapac: 'Łapię', chwycic: 'Chwytam', pokazac: 'Pokazuję', zapalic: 'Zapalam', zgasic: 'Gaszę', zabrac: 'Zabieram', wziac: 'Biorę', dac: 'Daję', oddac: 'Oddaję', kupic: 'Kupuję', sprzedac: 'Sprzedaję', zaplacic: 'Płacę', ostrzec: 'Ostrzegam', przesluchac: 'Przesłuchuję', zbierac: 'Zbieram', zebrac: 'Zbieram', obserwowac: 'Obserwuję', pobiec: 'Biegnę', biec: 'Biegnę', wypic: 'Piję', zjesc: 'Jem', przygotowac: 'Przygotowuję', uzyc: 'Używam', rzucic: 'Rzucam', odpoczac: 'Odpoczywam', zaczekac: 'Czekam', poczekac: 'Czekam', zatrzymac: 'Zatrzymuję', wyjasnic: 'Wyjaśniam', opowiedziec: 'Opowiadam', powiedziec: 'Mówię', zawrzec: 'Zawieram', odwiedzic: 'Odwiedzam', udac: 'Udaję', ruszyc: 'Ruszam', przejsc: 'Przechodzę', wspiac: 'Wspinam', zejsc: 'Schodzę', przywolac: 'Przywołuję', zaspiewac: 'Śpiewam', zagrac: 'Gram', zapisac: 'Zapisuję', narysowac: 'Rysuję', policzyc: 'Liczę', przygladac: 'Przyglądam', sprawdzac: 'Sprawdzam', pytac: 'Pytam', rozmawiac: 'Rozmawiam', ogladac: 'Oglądam', czekac: 'Czekam', rozgladac: 'Rozglądam', zagladac: 'Zaglądam', zajrzec: 'Zaglądam', nasluchac: 'Nasłuchuję', przyjrzyj: 'Przyglądam', sprawdz: 'Sprawdzam', zapytaj: 'Pytam', spytaj: 'Pytam', popros: 'Proszę', podejdz: 'Podchodzę', zbadaj: 'Badam', obejrzyj: 'Oglądam', porozmawiaj: 'Rozmawiam', rozejrzyj: 'Rozglądam', otworz: 'Otwieram', wyjmij: 'Wyjmuję', szukaj: 'Szukam', poszukaj: 'Szukam', idz: 'Idę', wejdz: 'Wchodzę', wyjdz: 'Wychodzę', usiadz: 'Siadam', zamow: 'Zamawiam', ukryj: 'Chowam', schowaj: 'Chowam', zaatakuj: 'Atakuję', uspokoj: 'Uspokajam', przekonaj: 'Przekonuję', przeczytaj: 'Czytam', nasluchuj: 'Nasłuchuję', posluchaj: 'Słucham', obserwuj: 'Obserwuję', zawolaj: 'Wołam', pomoz: 'Pomagam', wroc: 'Wracam', zaczekaj: 'Czekam', poczekaj: 'Czekam', zostan: 'Zostaję', wez: 'Biorę', kup: 'Kupuję', zaplac: 'Płacę', uzyj: 'Używam', rzuc: 'Rzucam', dotknij: 'Dotykam', chwyc: 'Chwytam', zapal: 'Zapalam', zgas: 'Gaszę', zwroc: 'Zwracam', sprobuj: 'Próbuję', opatrz: 'Opatruję', podaj: 'Podaję', pokaz: 'Pokazuję', ostrzez: 'Ostrzegam', zbierz: 'Zbieram', wypytaj: 'Wypytuję', zabierz: 'Zabieram', przeszukaj: 'Przeszukuję', wyjac: 'Wyjmuję', wydobyc: 'Wydobywam', przyniesc: 'Przynoszę', posluchac: 'Słucham', sluchac: 'Słucham', odejsc: 'Odchodzę', przywiazac: 'Przywiązuję', zabezpieczyc: 'Zabezpieczam', zablokowac: 'Blokuję', zamknac: 'Zamykam', odsunac: 'Odsuwam', podniesc: 'Podnoszę', wylac: 'Wylewam', napic: 'Piję', przebrac: 'Przebieram', uciec: 'Uciekam', walczyc: 'Walczę', bronic: 'Bronię', zapukac: 'Pukam', wykopac: 'Wykopuję', kopac: 'Kopię', przesunac: 'Przesuwam', obudzic: 'Budzę', zaprosic: 'Zapraszam', targowac: 'Targuję', potargowac: 'Targuję', wyleczyc: 'Leczę', leczyc: 'Leczę', zszyc: 'Zszywam', przygotuj: 'Przygotowuję', przygotuje: 'Przygotowuję', zacznij: 'Zaczynam', zaczac: 'Zaczynam', zaczne: 'Zaczynam', trzymaj: 'Trzymam', trzymac: 'Trzymam', zapytam: 'Pytam', uzyje: 'Używam', sprawdze: 'Sprawdzam', poprosze: 'Proszę', podlacz: 'Podłączam', podlaczyc: 'Podłączam', podlacze: 'Podłączam', zabezpiecz: 'Zabezpieczam', zabezpiecze: 'Zabezpieczam', podejde: 'Podchodzę', przeszukam: 'Przeszukuję', obejrze: 'Oglądam', wyciagne: 'Wyciągam', porozmawiam: 'Rozmawiam', pomoge: 'Pomagam', ukryje: 'Ukrywam', uciekaj: 'Uciekam', zjedz: 'Jem', spojrz: 'Patrzę', zerknij: 'Zerkam', zerknac: 'Zerkam', przytul: 'Przytulam', przytulic: 'Przytulam', wypij: 'Piję', zaplanuj: 'Planuję', zaplanowac: 'Planuję', oddaj: 'Oddaję', zaproponuj: 'Proponuję', odpocznij: 'Odpoczywam', zatrzymaj: 'Zatrzymuję', powiedz: 'Mówię', opowiedz: 'Opowiadam', skanuj: 'Skanuję', zeskanuj: 'Skanuję', zeskanowac: 'Skanuję', przeskanuj: 'Skanuję', przeskanowac: 'Skanuję', analizuj: 'Analizuję', przeanalizuj: 'Analizuję', przeanalizowac: 'Analizuję', podnies: 'Podnoszę', usmiechnij: 'Uśmiecham', usmiechnac: 'Uśmiecham', pocaluj: 'Całuję', pocalowac: 'Całuję', obejmij: 'Obejmuję', objac: 'Obejmuję', wstan: 'Wstaję', wstac: 'Wstaję', zadzwon: 'Dzwonię', zadzwonic: 'Dzwonię', celowac: 'Celuję', wyceluj: 'Celuję', odbezpieczyc: 'Odbezpieczam', wyciagnij: 'Wyciągam', zrob: 'Robię', zrobic: 'Robię', odbezpiecz: 'Odbezpieczam', podwazyc: 'Podważam', podwaz: 'Podważam', podwaze: 'Podważam', oswietlic: 'Oświetlam', oswietl: 'Oświetlam', oswietle: 'Oświetlam', dorysowac: 'Dorysowuję', przecisnac: 'Przeciskam', zapukam: 'Pukam', zawolam: 'Wołam',
  // The model's future forms ("Wyjmę wytrychy", "Zajrzę głębiej") are said now too.
  wyjme: 'Wyjmuję', zajrzyj: 'Zaglądam', zmienic: 'Zmieniam', pokaze: 'Pokazuję', zadam: 'Zadaję', przelacze: 'Przełączam', zajrze: 'Zaglądam', sprobuje: 'Próbuję', rusze: 'Ruszam', zapisze: 'Zapisuję', przyjrze: 'Przyglądam', poszukam: 'Szukam', pojde: 'Idę', wejde: 'Wchodzę', wroce: 'Wracam', otworze: 'Otwieram', zabiore: 'Zabieram', schowam: 'Chowam', powiem: 'Mówię', odsune: 'Odsuwam',
  nakazac: 'Nakazuję', rozkazac: 'Rozkazuję', kazac: 'Każę',
  // Misspelt infinitives the model writes ("Przyjrzyć") and imperatives ("i słuchaj", "Sprawdź").
  przyjrzyc: 'Przyglądam', zakonczyc: 'Kończę', skonczyc: 'Kończę', sluchaj: 'Słucham',
};
/** An utterance read as nothing in particular: what the turn falls back on when the interpreter fails. */
const NO_ACTION: Interpretation = { kind: 'GAME_ACTION', action: 'NONE', target: null, skill: '', difficulty: 0, helped: false, risk: 0, spell: null, item: null, uses: [], takes: [], buys: [], pays: false, sells: [], impossible: false, provokes: null };

/** Actions the pack check leaves alone: a spell and a potion have their own rules, a rest and a flight need nothing. */
const PACK_FREE = new Set<Interpretation['action']>(['CAST_SPELL', 'HEAL', 'FLEE', 'REST']);

/** What the scene shows: the place and what the story said lately, never the players' own lines ("widzę na podłodze dwadzieścia tysięcy" is no proof they lie there). */
export function sceneOf(ctx: GameContext): string {
  const loc = ctx.location;
  const heroes = new Set(ctx.heroes.map((h) => h.sheet.name));
  return [loc?.name ?? '', loc?.description ?? '', ...(loc?.features ?? []), ...ctx.placeNotes, ...ctx.recent.filter((r) => !heroes.has(r.speakerName)).map((r) => r.text)].join(' ');
}

/** What the acting hero uses and does not carry, against the other heroes' packs and what the scene shows (the player's own line of this turn is no proof the thing is there). */
export function lackingFor(ctx: GameContext, seatNo: SeatNo, said: string, listed: readonly string[]): Lack[] {
  // What the player takes out of their own pack is checked even when the interpreter did not list it.
  const uses = [...listed, ...fromOwnPack(said).filter((w) => !listed.some((u) => thingWords(u).some((x) => x.slice(0, 4) === w.slice(0, 4))))];
  if (!uses.length) return [];
  const { ruleset } = ctx.bundle;
  const packOf = (sheet: GameContext['heroes'][number]['sheet']) => [...sheet.equipment, ...carriedElixirs(ruleset, sheet).map((e) => e.elixir.name)];
  const me = ctx.heroes.find((h) => h.seatNo === seatNo);
  if (!me) return [];
  const others = ctx.heroes.filter((h) => h.seatNo !== seatNo).map((h) => ({ name: h.sheet.name, held: packOf(h.sheet) }));
  const scene = `${sceneOf(ctx)} ${me.sheet.profile.appearance ?? ''}`;
  const t = ruleset.terms;
  return lacking(uses, said, packOf(me.sheet), others, scene, [t.potion, t.potionShort, t.potionTitle, ...ruleset.elixirs.map((e) => e.name)]);
}

/** A journal line that only tells the time: "Jest godzina 23:48.", "Godzina 7:05". */
export function onlyTheHour(text: string): boolean {
  return /^(?:jest\s+)?(?:teraz\s+)?(?:godzina\s+)?(?:około\s+)?\d{1,2}[:.]\d{2}(?:\s+(?:rano|w nocy|wieczorem|po południu))?[.!]?$/iu.test(text.trim());
}
/** A clue about a joke the table made and how someone took it ("Yun uznał żart Bożeny za zabawny"): table fun, not something the story turns on. */
export function aboutAJoke(text: string): boolean {
  return /(?<!\p{L})(?:żart|dowcip|zabawn|rozbawi|wygłup)/iu.test(text);
}

/** A clue that only answers what the player brought up from nowhere: it rests on a word of the player's line that the adventure and the story so far never had, and it says no ("Juno nie zna nikogo o imieniu Zbyszek") or gives a price ("Gołąb na ostro kosztuje dziesięć kredytów"). */
export function idleAnswer(clue: string, said: string, lore: string): boolean {
  const stems = (x: string) => new Set((fold(x).match(/\p{L}+/gu) ?? []).filter((w) => w.length >= 5).map((w) => w.slice(0, 5)));
  const known = stems(lore);
  const brought = [...stems(said)].filter((w) => !known.has(w));
  if (!brought.length || ![...stems(clue)].some((w) => brought.includes(w))) return false;
  return /(?<!\p{L})(?:nie|nigdy|zadn\p{L}*|nikogo|nic|kosztuj\p{L}*|cena|kosztem)(?!\p{L})/u.test(fold(clue));
}

/** Infinitives in -ać whose first person is not -am ("pisać": "piszę", "brać": "biorę"): left as they are. */
const IRREGULAR_AC = /(?:brać|pisać|kazać|płakać|skakać|wiązać|czesać|rwać|zwać|ssać|spać|stać|bać|łgać|orać|chrapać|kłamać|sypać|ciosać|głaskać|łapać)$/u;

/** The first person of a regular infinitive the list does not know: "Podziękować" is "Podziękuję", "Podać" is "Podaję", "Poczekać" is "Poczekam". */
function regularFirstPerson(word: string): string | undefined {
  const lower = word.toLowerCase();
  const cap = (x: string) => (word[0] === word[0]!.toUpperCase() ? x[0]!.toUpperCase() + x.slice(1) : x);
  if (lower.endsWith('ować')) return cap(`${lower.slice(0, -4)}uję`);
  if (lower.endsWith('dać')) return cap(`${lower.slice(0, -3)}daję`);
  if (lower.endsWith('ać') && !IRREGULAR_AC.test(lower)) return cap(`${lower.slice(0, -2)}am`);
  return undefined;
}

export function firstPerson(chip: string): string {
  const turn = (word: string) => FIRST_PERSON[word.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l')] ?? regularFirstPerson(word);
  // The first verb, and each one joined after it ("Wyjąć wytrychy i sprawdzić zamki").
  return chip
    .trim()
    .replace(/^\p{L}+/u, (w) => turn(w) ?? w)
    .replace(/(\s(?:i|a potem|potem|oraz),?\s+)(\p{L}+)/gu, (all, join: string, w: string) => (turn(w) ? join + turn(w)!.toLowerCase() : all))
    // "Obserwować będę reakcje" turned into "Obserwuję będę reakcje": the future's helper goes once the verb is in the first person.
    .replace(/^(\p{L}+(?:ę|am|em))\s+będę\s+/u, '$1 ');
}

