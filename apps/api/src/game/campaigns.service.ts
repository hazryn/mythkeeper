import { BadRequestException, ConflictException, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Like, Not, Repository } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { LegacyEntry, Purchase, SeatNo, VoiceSetting } from '@mythkeeper/engine';
import { MAX_TONE, echoOf, journey, nextOccurrence, phantomSpeech, rest, spendPoints, storyDay } from '@mythkeeper/engine';
import { config } from '../config';
import { ContentService, type PackBundle } from '../content/content.service';
import { Campaign, Character, JournalEntry, Seat, TranscriptEntry } from '../entities';
import { OllamaService } from '../llm/ollama.service';
import { castVoices, libraryVoices } from '../voice/casting';
import { VoiceClient } from '../voice/voice.client';
import { Broadcaster } from './broadcaster.service';
import { CreatorInput, CreatorService } from './creator.service';
import { NarratorService } from './narrator.service';
import { SessionService, defaultVoices, inStory } from './session.service';
import { ProgressService } from './progress.service';
import { TurnService } from './turn.service';
import { ChronicleService } from './chronicle.service';
import { HeroVoiceService } from './hero-voice.service';
import { CrosstalkService } from './crosstalk.service';

export interface SayInput extends CreatorInput {
  audio?: { buffer: Buffer; mimetype: string };
  /** Caught by the phone's open microphone rather than a press of the button; `level` is how loud it was there (dBFS). */
  handsFree?: boolean;
  level?: number;
  /** A question to the GM out of the story: answered from what the heroes know, with no action and no time passing. */
  ask?: boolean;
}

/** Why a hands-free utterance was dropped: recogniser noise, the table's own voice, or the other phone heard it louder. */
export type Ignored = 'noise' | 'echo' | 'crosstalk' | 'ended' | 'away';

/** At most this many lines of the table's latest turn are compared with what a phone heard. */
const ECHO_LINES = 16;

/** Where a campaign keeps its own files, each in a folder named by its id: spoken lines, scene pictures, looks, extras, and the recordings gathered for the players' clones. The heroes' portraits (characters/) and the clones themselves outlive the story. */
const CAMPAIGN_DIRS = ['campaigns', 'voice-samples'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Removes what one campaign left in storage. */
export async function removeFiles(id: string): Promise<void> {
  if (!UUID.test(id)) return;
  await Promise.all(CAMPAIGN_DIRS.map((d) => rm(join(config.storageDir, d, id), { recursive: true, force: true })));
}

/** Phase transitions and routing of what players say to the creator, the bond question or the play loop. */
@Injectable()
export class CampaignsService implements OnApplicationBootstrap {
  private readonly log = new Logger(CampaignsService.name);

  constructor(
    private readonly content: ContentService,
    private readonly session: SessionService,
    private readonly creator: CreatorService,
    private readonly turns: TurnService,
    private readonly chronicle: ChronicleService,
    private readonly narrator: NarratorService,
    private readonly voice: VoiceClient,
    private readonly llm: OllamaService,
    private readonly bus: Broadcaster,
    private readonly crosstalk: CrosstalkService,
    private readonly heroVoice: HeroVoiceService,
    private readonly progress: ProgressService,
    @InjectRepository(Campaign) private readonly campaigns: Repository<Campaign>,
    @InjectRepository(Seat) private readonly seats: Repository<Seat>,
    @InjectRepository(TranscriptEntry) private readonly transcript: Repository<TranscriptEntry>,
    @InjectRepository(JournalEntry) private readonly journal: Repository<JournalEntry>,
  ) {}

  /**
   * A new playthrough of a pack. With `sequelOf` the heroes of a finished campaign in the same world go on: same players in the same seats, rested, and the world remembers what they did. Each finished story has at most one sequel, since the heroes cannot live two stories at once.
   */
  async create(packId: string, sequelOf?: string): Promise<{ id: string }> {
    const bundle = this.content.bundle(packId);
    if (!sequelOf) {
      const voices = await this.cast(bundle, defaultVoices(bundle));
      const campaign = await this.campaigns.save(this.campaigns.create({ packId, phase: 'lobby', tone: { ...MAX_TONE }, voices, npcsPresent: [], suggestions: {}, summary: '' }));
      await this.seats.save([1, 2].map((n) => this.seats.create({ campaignId: campaign.id, seatNo: n as SeatNo })));
      void this.llm.warmup();
      return { id: campaign.id };
    }
    if (!(await this.campaigns.exists({ where: { id: sequelOf } }))) throw new BadRequestException('Nie ma takiej kroniki.');
    const cast = await this.cast(bundle, defaultVoices(bundle));
    // In the finished story's queue: the heroes rest only once whatever that table was still doing is done.
    const id = await this.session.enqueue(sequelOf, () =>
      this.campaigns.manager.transaction(async (m) => {
        const prev = await m.getRepository(Campaign).findOne({ where: { id: sequelOf }, relations: { seats: true } });
        if (!prev?.completedAt || !prev.finale) throw new ConflictException('Ta opowieść jeszcze się nie skończyła.');
        if (await m.getRepository(Campaign).exists({ where: { sequelOf } })) throw new ConflictException('Ci bohaterowie już ruszyli dalej.');
        const before = this.content.bundle(prev.packId);
        if (before.world.world.id !== bundle.world.world.id) throw new BadRequestException('Bohaterowie mogą iść dalej tylko w tym samym świecie.');
        const seated = prev.seats.filter((s) => s.characterId).sort((a, b) => a.seatNo - b.seatNo);
        const heroes = m.getRepository(Character);
        const names: string[] = [];
        for (const s of seated) {
          // Between the stories there was time to heal: a long rest.
          const hero = await heroes.findOneByOrFail({ id: s.characterId! });
          rest(hero.sheet);
          await heroes.update(hero.id, { sheet: hero.sheet });
          names.push(hero.name);
        }
        // The road from the old story to the new one, when both stand on the great map: it takes days, and a story bound to its season waits for it.
        const map = bundle.world.world.map;
        const from = before.campaign.pack.worldPlace;
        const to = bundle.campaign.pack.worldPlace;
        const road = map && from && to && from !== to ? journey(map, from, to) : null;
        const cal = bundle.world.world.calendar;
        let gameDay: number | null = null;
        if (cal) {
          const arrival = storyDay(cal, prev.gameDay, before.campaign.pack.startDate) + (road?.days ?? 0);
          const start = bundle.campaign.pack.startDate;
          gameDay = start ? nextOccurrence(cal, arrival, start) : arrival;
        }
        const legacy: LegacyEntry[] = [...(prev.legacy ?? []), { campaignId: prev.id, packId: prev.packId, heroes: names, title: before.campaign.pack.title, epilogue: prev.finale.epilogue, facts: prev.finale.legacy, ...(road ? { journey: road } : {}) }];
        // The narrator the table got used to keeps its voice; the new pack's people get theirs.
        // So do the heroes who go on: the player's cloned voice follows the hero into the new story.
        const heroVoices = Object.fromEntries(seated.filter((s) => s.characterId && prev.voices[`seat:${s.seatNo}`]).map((s) => [`seat:${s.seatNo}`, prev.voices[`seat:${s.seatNo}`]!]));
        const voices = { ...(prev.voices.narrator ? { ...cast, narrator: prev.voices.narrator } : cast), ...heroVoices };
        const campaign = await m.getRepository(Campaign).save(
          m.getRepository(Campaign).create({ packId, phase: 'lobby', tone: { ...MAX_TONE }, voices, npcsPresent: [], suggestions: {}, summary: '', sequelOf: prev.id, legacy, gameDay }),
        );
        await m.getRepository(Seat).save(
          ([1, 2] as SeatNo[]).map((n) => {
            const old = seated.find((s) => s.seatNo === n);
            return m.getRepository(Seat).create({ campaignId: campaign.id, seatNo: n, playerName: old?.playerName ?? null, characterId: old?.characterId ?? null, voiceSample: old?.characterId ? (old.voiceSample ?? null) : null });
          }),
        );
        return campaign.id;
      }),
    ).catch((e: Error & { code?: string }) => {
      // Two screens asking at once: the unique index lets one through.
      if (e.code === '23505') throw new ConflictException('Ci bohaterowie już ruszyli dalej.');
      throw e;
    });
    // Phones still on the finished story follow their heroes to the new one.
    this.bus.toCampaign(sequelOf, 'campaign.sequel', { id });
    await this.session.broadcast(sequelOf);
    void this.llm.warmup();
    return { id };
  }

  /** After the epilogue the table stays in the story a while longer: the end card goes away and play goes on. */
  async linger(id: string): Promise<void> {
    const l = await this.session.load(id);
    if (!l.campaign.completedAt) throw new ConflictException('Opowieść jeszcze trwa.');
    if (await this.campaigns.exists({ where: { sequelOf: id } })) throw new ConflictException('Ci bohaterowie już ruszyli dalej.');
    await this.campaigns.update(id, { lingering: true });
    await this.session.broadcast(id);
  }

  /** The table closes the story by hand during the last chapter: the epilogue is told as if the goal were reached. */
  async finale(id: string): Promise<void> {
    const l = await this.session.load(id);
    if (l.campaign.phase !== 'playing') throw new ConflictException('Opowieść jeszcze się nie zaczęła.');
    if (l.campaign.completedAt) throw new ConflictException('Ta opowieść już się skończyła.');
    if (l.bundle.campaign.pack.chapters.at(-1)?.id !== l.campaign.chapterId) throw new ConflictException('Zakończyć można dopiero w ostatnim rozdziale.');
    if (l.campaign.encounter) throw new ConflictException('Najpierw skończcie walkę.');
    void this.session
      .enqueue(id, async () => this.chronicle.finale(await this.session.load(id)))
      .catch((e: Error) => this.bus.toCampaign(id, 'error', { message: `Kronikarz nie skończył epilogu: ${e.message}` }))
      .finally(() => this.session.broadcast(id));
  }

  /** A hero steps out of the story (their player went home) or comes back. The hero is kept as is; while away, the GM, the fights and the turns leave them out. Queued behind the table's turn, so no turn counts them halfway. */
  async stepOut(id: string, seatNo: SeatNo, away: boolean): Promise<void> {
    const l0 = await this.session.load(id);
    const seat0 = this.session.seat(l0, seatNo);
    if (l0.campaign.phase !== 'playing') throw new ConflictException('Opowieść jeszcze się nie zaczęła.');
    if (!seat0.character || seat0.creator?.ready === false) throw new ConflictException('Ten bohater jeszcze nie jest gotowy.');
    if (seat0.away === away) return;
    if (away && !l0.seats.some((s) => s.seatNo !== seatNo && inStory(s))) throw new ConflictException('Ktoś musi zostać w opowieści.');
    await this.session.enqueue(id, async () => {
      const l = await this.session.load(id);
      const seat = this.session.seat(l, seatNo);
      if (seat.away === away) return;
      if (away && !l.seats.some((s) => s.seatNo !== seatNo && inStory(s))) throw new ConflictException('Ktoś musi zostać w opowieści.');
      await this.seats.update(seat.id, { away });
      seat.away = away;
      // A hero back from elsewhere catches up with the party's experience.
      if (!away) await this.progress.catchUp(l, seatNo);
      // The journal tells the GM (and the table) why the hero is gone or back.
      const name = seat.character!.name;
      const entry = await this.journal.save(this.journal.create({ campaignId: id, seat: 'all', kind: 'note', text: away ? `${name} odłącza się od drużyny.` : `${name} wraca do drużyny.` }));
      this.bus.toCampaign(id, 'journal.added', { id: Number(entry.id), seat: entry.seat, kind: entry.kind, text: entry.text, createdAt: entry.createdAt.toISOString() });
    });
    await this.session.broadcast(id);
  }

  async remove(id: string): Promise<void> {
    await this.session.load(id);
    // The players' cloned voices stay in the voice library: they belong to the heroes, who may go on in another story.
    await this.campaigns.delete(id);
    await removeFiles(id).catch((e: Error) => this.log.warn(`files of campaign ${id} not removed: ${e.message}`));
  }

  /** Files of stories deleted before their files went with them (or left by a turn that finished after the delete): swept once at start, in the background. */
  onApplicationBootstrap(): void {
    void this.sweep().catch((e: Error) => this.log.warn(`storage sweep failed: ${e.message}`));
  }

  private async sweep(): Promise<void> {
    const live = new Set((await this.campaigns.find({ select: { id: true } })).map((c) => c.id));
    const found = new Set<string>();
    for (const dir of CAMPAIGN_DIRS) {
      const names = await readdir(join(config.storageDir, dir)).catch(() => [] as string[]);
      for (const n of names) if (UUID.test(n) && !live.has(n)) found.add(n);
    }
    for (const id of found) await removeFiles(id);
    if (found.size) this.log.log(`storage: removed the files of ${found.size} deleted campaigns`);
  }

  async join(id: string, seatNo: SeatNo, playerName: string): Promise<void> {
    const name = playerName.trim().slice(0, 40);
    if (!name) throw new BadRequestException('Podaj imię gracza.');
    const l = await this.session.load(id);
    const seat = this.session.seat(l, seatNo);
    await this.seats.update(seat.id, { playerName: name });
    seat.playerName = name;
    // A player who joins after the others started creating heroes, or sits down at a story under way (also one the table stayed in after the epilogue), gets their own creator. Queued behind whatever the table is doing, and checked again there, so a double tap does not start it twice.
    const open = l.campaign.phase === 'creation' || (l.campaign.phase === 'playing' && (!l.campaign.completedAt || l.campaign.lingering));
    if (open && !seat.creator && !seat.character) {
      void this.session
        .enqueue(id, async () => {
          const fresh = await this.session.load(id);
          const s = this.session.seat(fresh, seatNo);
          if (!s.creator && !s.character) await this.creator.begin(fresh, s);
        })
        .catch((e: Error) => this.log.error(`creator for a late seat failed: ${e.stack ?? e.message}`))
        .finally(() => this.session.broadcast(id));
    }
    await this.session.broadcast(id);
  }

  /**
   * The pack's people get their own voices from the voice library, by the `cast` each one has (gender, register). Only when clones speak at the table (a second GPU), unless asked for: without it a library voice would only ever be heard as its Piper stand-in. No library, or no voice service: the pack's own voices.
   */
  private async cast(bundle: PackBundle, voices: Record<string, VoiceSetting>, always = false): Promise<Record<string, VoiceSetting>> {
    if (!config.liveClones && !always) return voices;
    const library = libraryVoices(await this.voice.list().catch(() => []));
    if (!library.length) return voices;
    const picked = castVoices(bundle.campaign.npcs, library, randomUUID());
    const out = { ...voices };
    const narrator = bundle.world.world.narratorClone;
    // Only over the pack's own narrator: one the table chose in the workshop stays.
    if (narrator && library.some((v) => v.id === narrator) && out.narrator?.voice === bundle.world.world.narratorVoice) out.narrator = { ...out.narrator, voice: narrator, pitch: 0 };
    for (const npc of bundle.campaign.npcs) {
      if (picked[npc.id]) out[npc.id] = { voice: picked[npc.id], speed: npc.voiceStyle.speed, pitch: 0, exaggeration: npc.voiceStyle.exaggeration };
    }
    return out;
  }

  /** Deals the library voices out again (the voice workshop's button): new voices for everyone with a `cast`, the narrator and the rest as they were. */
  async recast(id: string): Promise<{ cast: number }> {
    const l = await this.session.load(id);
    const voices = await this.cast(l.bundle, l.campaign.voices, true);
    const cast = l.bundle.campaign.npcs.filter((n) => n.cast && voices[n.id] !== l.campaign.voices[n.id]).length;
    if (!cast) throw new BadRequestException('Biblioteka głosów jest pusta albo usługa głosu nie odpowiada.');
    await this.campaigns.update(id, { voices });
    await this.session.broadcast(id);
    return { cast };
  }

  async setVoice(id: string, speaker: string, setting: VoiceSetting): Promise<void> {
    const l = await this.session.load(id);
    if (speaker !== 'narrator' && !l.bundle.campaign.npcs.some((n) => n.id === speaker)) throw new BadRequestException('unknown speaker');
    await this.campaigns.update(id, { voices: { ...l.campaign.voices, [speaker]: setting } });
    await this.session.broadcast(id);
  }

  async start(id: string): Promise<void> {
    const l = await this.session.load(id);
    if (l.campaign.phase !== 'lobby') throw new ConflictException('Kampania już trwa.');
    const joined = l.seats.filter((s) => s.playerName);
    if (!joined.length) throw new BadRequestException('Najpierw dołączcie telefonami.');
    await this.campaigns.update(id, { phase: 'creation' });
    l.campaign.phase = 'creation';
    await this.session.broadcast(id);
    void this.llm.warmup();
    void this.session.enqueue(id, async () => {
      for (const seat of joined) {
        if (seat.character) continue;
        await this.creator.begin(l, seat);
      }
      await this.advanceIfReady(id);
    });
  }

  /** What a player said (voice or text) or tapped. Returns the transcribed text so the phone can show it. */
  /** What a player said: tracked as a whole, so a restart while the words are still being transcribed waits for them and the turn they start instead of losing them. */
  say(id: string, seatNo: SeatNo, input: SayInput): Promise<{ text: string; ignored?: Ignored }> {
    return this.session.track(this.sayNow(id, seatNo, input));
  }

  private async sayNow(id: string, seatNo: SeatNo, input: SayInput): Promise<{ text: string; ignored?: Ignored }> {
    const l0 = await this.session.load(id);
    // A hero out of the story has no say in it until the table brings them back.
    if (this.session.seat(l0, seatNo).away) {
      if (input.handsFree) return { text: '', ignored: 'away' };
      throw new ConflictException('Twój bohater odpoczywa poza opowieścią.');
    }
    // After the epilogue the story waits for the table's choice; once the heroes went on, it is closed for good (they live in the sequel now).
    if (l0.campaign.completedAt && (!l0.campaign.lingering || (await this.campaigns.exists({ where: { sequelOf: id } })))) {
      if (input.handsFree) return { text: '', ignored: 'ended' };
      throw new ConflictException('Ta opowieść się skończyła. Na stole wybierzcie, co dalej.');
    }
    let text = input.text?.trim() ?? '';
    let seconds: number | undefined;
    // The recording ended about when it arrived, before transcription.
    const arrived = Date.now();
    if (input.audio) {
      // Registered before transcription: the other phone's copy of the same sentence may be transcribed faster or slower than this one.
      const heard = this.crosstalk.open(id, seatNo, { handsFree: !!input.handsFree, level: input.level });
      try {
        // Proper names the recogniser would otherwise mangle: people, places and the world of this pack.
        const hint = [...l0.bundle.campaign.npcs.map((n) => n.name), ...l0.seats.map((s) => s.character?.name ?? s.creator?.draft.name).filter(Boolean), ...l0.bundle.campaign.locations.map((x) => x.name), l0.bundle.world.world.name].join(', ');
        const heardText = await this.voice.transcribe(input.audio.buffer, input.audio.mimetype, hint);
        text = heardText.text.trim();
        seconds = heardText.audioSeconds;
      } catch (e) {
        this.crosstalk.drop(heard);
        throw e;
      }
      const ignored = !text ? null : input.handsFree ? await this.screen(id, text) : null;
      if (!text || ignored) {
        this.crosstalk.drop(heard);
        if (ignored) this.log.log(`hands-free seat ${seatNo} ignored (${ignored}): ${text}`);
        return ignored ? { text, ignored } : { text: '' };
      }
      if (!(await this.crosstalk.settle(heard, text))) {
        this.log.log(`seat ${seatNo} ignored (crosstalk): ${text}`);
        return { text, ignored: 'crosstalk' };
      }
      // Hands-free recordings catch the room as well; a held button is the player alone.
      if (!input.handsFree) this.heroVoice.offer(id, seatNo, input.audio, text, arrived, seconds);
    }
    if (!text && !input.option) throw new BadRequestException('Nic nie usłyszałem.');
    void this.session
      .enqueue(id, async () => {
        const l = await this.session.load(id);
        const seat = this.session.seat(l, seatNo);
        switch (l.campaign.phase) {
          case 'lobby':
            return;
          case 'creation': {
            if (!seat.creator) await this.creator.begin(l, seat);
            else await this.creator.answer(l, seat, { text: text || undefined, option: input.option });
            await this.advanceIfReady(id);
            return;
          }
          case 'bond':
            await this.turns.bond(l, seatNo, input.option === 'surprise' ? '' : text);
            return;
          case 'playing':
            // A late arrival talks with the creator first; the story goes on for the others meanwhile, and the new hero walks in when ready.
            // A finished hero not yet accepted is still the creator's: the player may change it before walking in.
            if (!seat.character || seat.creator?.ready === false) {
              if (!seat.creator) await this.creator.begin(l, seat);
              else if (await this.creator.answer(l, seat, { text: text || undefined, option: input.option }, true)) {
                await this.turns.welcome(await this.session.load(id), seatNo);
                // Painted at once when another machine paints; otherwise held back until now, so the local card served the story meanwhile.
                if (!this.creator.paintsAway) void this.creator.renderPortrait(id, seatNo, seat.character!, l.bundle.world.world.artStyle);
              }
              return;
            }
            await this.turns.play(l, seatNo, text, { handsFree: input.handsFree, ask: input.ask });
            return;
        }
      })
      .catch((e: Error) => {
        this.log.error(`say failed: ${e.stack ?? e.message}`);
        this.bus.toCampaign(id, 'error', { message: 'Coś poszło nie tak. Spróbujcie jeszcze raz.' });
      })
      .finally(() => this.session.broadcast(id));
    await this.session.broadcast(id);
    return { text };
  }

  /** An open microphone hears more than the player: the recogniser's phantoms, the TV narrating, the other player. Returns why to drop it, or null to play it. */
  private async screen(id: string, text: string): Promise<'noise' | 'echo' | null> {
    if (phantomSpeech(text)) return 'noise';
    // Only the latest turn of the table voice: phones hold while the table speaks, so echo is a leak from the last thing said, and older lines would mostly catch players repeating the GM's words.
    // While someone makes a hero mid-game the table speaks on two channels, story and creator, so the latest turn of each counts.
    const spoken = await this.transcript.find({ where: { campaignId: id, speaker: Not(Like('seat:%')) }, order: { id: 'DESC' }, take: ECHO_LINES });
    const turns = new Set(['play', 'creator'].map((c) => spoken.find((x) => x.channel === c)?.turnId).filter(Boolean));
    if (echoOf(text, spoken.filter((x) => turns.has(x.turnId)).map((x) => x.text))) return 'echo';
    return null;
  }

  /** Once every joined player has a hero: two heroes go to the bond question, a single hero starts right away. */
  private async advanceIfReady(id: string): Promise<void> {
    const l = await this.session.load(id);
    if (l.campaign.phase !== 'creation') return;
    const joined = l.seats.filter((s) => s.playerName);
    // A hero still being changed by voice holds the story back until its player says it is ready.
    if (!joined.length || !joined.every((s) => s.character && s.creator?.ready !== false)) return;
    if (joined.length > 1) {
      await this.campaigns.update(id, { phase: 'bond' });
      l.campaign.phase = 'bond';
      await this.session.broadcast(id);
      await this.narrator.speak(l, randomUUID(), [{ speaker: 'narrator', text: this.session.bondQuestion(l) }]);
    } else {
      await this.turns.opening(l);
    }
  }

  async stopScene(id: string, seatNo: SeatNo | null): Promise<void> {
    const l = await this.session.load(id);
    if (l.campaign.phase !== 'playing') return;
    this.turns.interrupt(id);
    void this.session.enqueue(id, async () => this.turns.stopScene(await this.session.load(id), seatNo)).finally(() => this.session.broadcast(id));
  }

  /** "Previously in...": the narrator reminds the table where the story stopped. */
  async recap(id: string, auto = false): Promise<void> {
    const l = await this.session.load(id);
    if (l.campaign.phase !== 'playing') throw new ConflictException('Opowieść jeszcze się nie zaczęła.');
    // Loaded again inside the queue: the turns ahead of it may still move the story. An automatic recap (the TV after a break) is skipped if another screen already asked for one.
    void this.session
      .enqueue(id, async () => {
        if (auto && !(await this.session.recapDue(id))) return;
        await this.chronicle.recap(await this.session.load(id));
      })
      .catch((e: Error) => this.log.warn(`recap failed: ${e.message}`));
  }

  /** "That's it for tonight": chronicle entry, summary, a hook for next time. */
  async endSession(id: string): Promise<void> {
    const l = await this.session.load(id);
    if (l.campaign.phase !== 'playing') throw new ConflictException('Opowieść jeszcze się nie zaczęła.');
    void this.session
      .enqueue(id, async () => this.chronicle.endSession(await this.session.load(id)))
      .catch((e: Error) => this.bus.toCampaign(id, 'error', { message: `Kronikarz zgubił pióro: ${e.message}` }))
      .finally(() => this.session.broadcast(id));
  }

  /** Re-sends the last GM turn so the table can play it again. */
  async replay(id: string): Promise<void> {
    const l = await this.session.load(id);
    // The story's last words, not the creator's question to a player who sat down late.
    const last = await this.transcript.findOne({ where: { campaignId: id, speaker: 'narrator', channel: 'play' }, order: { id: 'DESC' } });
    if (!last) return;
    const lines = await this.transcript.find({ where: { campaignId: id, turnId: last.turnId }, order: { seq: 'ASC' } });
    for (const t of lines) {
      if (t.speaker.startsWith('seat:') || t.speaker === 'system') continue;
      const line = this.session.line(l, t);
      this.bus.toCampaign(id, 'narration.segment', { turnId: `${t.turnId}-replay-${Date.now()}`, seq: t.seq, speaker: t.speaker, speakerName: t.speakerName, portrait: line.portrait, text: t.text, audioUrl: t.audioUrl });
    }
  }

  /** The player spends level points on the phone. Goes through the campaign queue, so it never races a turn that changes the same sheet. */
  async spendPoints(id: string, seatNo: SeatNo, p: Purchase): Promise<void> {
    await this.session.enqueue(id, async () => {
      const l = await this.session.load(id);
      const c = this.session.seat(l, seatNo).character;
      if (!c) throw new BadRequestException('Ten gracz nie ma jeszcze bohatera.');
      try {
        spendPoints(l.bundle.ruleset, c.sheet, p);
      } catch (e) {
        throw new BadRequestException((e as Error).message);
      }
      await this.seats.manager.getRepository(Character).update(c.id, { sheet: c.sheet });
    });
    await this.session.broadcast(id);
  }

  /** Re-renders the hero portrait (e.g. when the first one came out wrong). */
  async rerollPortrait(id: string, seatNo: SeatNo): Promise<void> {
    const l = await this.session.load(id);
    const seat = this.session.seat(l, seatNo);
    if (!seat.character) throw new BadRequestException('Ten gracz nie ma jeszcze bohatera.');
    seat.character.portraitPending = true;
    await this.seats.manager.getRepository(Character).update(seat.character.id, { portraitPending: true });
    await this.session.broadcast(id);
    void this.creator.renderPortrait(id, seatNo, seat.character, l.bundle.world.world.artStyle);
  }
}
