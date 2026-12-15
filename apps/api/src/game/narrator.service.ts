import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NarrationStreamParser, echoes, fold, reportsSpeech, heardNames, maskUnheard, soundCue, type KnownName, type NarrationSegment } from '@mythkeeper/engine';
import { config } from '../config';
import { TranscriptEntry } from '../entities';
import { MediaService } from '../media/media.service';
import { ChatMessage, OllamaService } from '../llm/ollama.service';
import { VoiceClient } from '../voice/voice.client';
import { Broadcaster } from './broadcaster.service';
import { Loaded, SessionService } from './session.service';

export interface SpokenLine {
  speaker: string;
  text: string;
}

/**
 * Turns text into voiced, subtitled segments on the table: streams the model, cuts sentences per speaker, synthesises each one (in parallel, emitted strictly in order) and stores the transcript.
 */
/** Moments of one turn, for the latency log: epoch milliseconds. */
export interface TurnTiming {
  firstVoice?: number;
}

@Injectable()
export class NarratorService {
  private readonly log = new Logger(NarratorService.name);

  constructor(
    private readonly llm: OllamaService,
    private readonly voice: VoiceClient,
    private readonly media: MediaService,
    private readonly session: SessionService,
    private readonly bus: Broadcaster,
    @InjectRepository(TranscriptEntry) private readonly transcript: Repository<TranscriptEntry>,
  ) {}

  aliases(l: Loaded): Record<string, string> {
    const out: Record<string, string> = {};
    const present = new Set(l.campaign.npcsPresent ?? []);
    for (const n of l.bundle.campaign.npcs) {
      out[n.id.toLowerCase()] = n.id;
      out[n.name.toLowerCase()] = n.id;
      out[n.name.split(' ')[0].toLowerCase()] = n.id;
      // The GM speaks for a stranger under the label the table knows them by ("KARCZMARKA:"), so their name stays out of the prompt until they say it.
      if (n.stranger && present.has(n.id)) out[n.stranger.toLowerCase()] = n.id;
      // A role word ("handlarz", "karczmarka") names this person only where they are: in a town far from the inn, "HANDLARZ:" is some other merchant, who speaks as a newcomer, not in the inn's merchant's voice.
      // Someone the GM brought in who has said their name speaks under it ("BRAM:"); the label they had before ("MĘŻCZYZNA:") is now some other man, a newcomer, not Bram.
      const named = n.id.startsWith('x-') && !!n.given;
      for (const a of n.aliases) if ((present.has(n.id) || !/^\p{Ll}/u.test(a)) && !(named && !fold(a).includes(fold(n.given!)))) out[a.toLowerCase()] = n.id;
    }
    // A hero's line (given back from what the player said their hero says) speaks as that seat.
    for (const s of l.seats) {
      const name = s.character?.name;
      if (!name) continue;
      out[name.toLowerCase()] = `seat:${s.seatNo}`;
      out[name.split(' ')[0]!.toLowerCase()] = `seat:${s.seatNo}`;
    }
    return out;
  }

  /** Streams a model answer to the table. Returns the spoken lines. */
  /** `onText` gets the whole answer as soon as the model has written it, while the table is still reading it aloud: what follows from it (the scribe) need not wait for the voice. */
  async narrate(l: Loaded, turnId: string, messages: ChatMessage[], opts: { channel?: string; maxTokens?: number; signal?: AbortSignal; timing?: TurnTiming; actor?: number; said?: string; onText?: (lines: SpokenLine[]) => void } = {}): Promise<SpokenLine[]> {
    const parser = new NarrationStreamParser({ aliases: this.aliases(l) });
    const emitter = this.emitter(l, turnId, opts.channel ?? 'play', opts.timing);
    // Only the acting player's hero may speak, and only what that player said; a line the GM made up for another hero ("Zbyszek: To żyje.") takes the words out of their player's mouth. A recap may quote the past.
    const own = opts.actor ? `seat:${opts.actor}` : null;
    // The hero speaks in their own voice only what the player told them to say ("mówię mu, że…"): words the player said straight were heard at the table already, and a thought or a look ("zastanawiam się", "patrzę") is not said aloud at all.
    const mayTalk = opts.said === undefined || reportsSpeech(opts.said);
    // The small model sometimes copies whole lines of its last answer ("Słowa chłopca sprawiają, że..."): heard twice, the table hears a stuck record. Short lines ("Co robicie?") may repeat.
    const key = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const heard = new Set((await this.transcript.find({ where: { campaignId: l.campaign.id }, order: { id: 'DESC' }, take: 40 })).filter((t) => t.speaker !== 'system' && !t.speaker.startsWith('seat:')).map((t) => key(t.text)));
    let told = false;
    // Names the table has heard so far, this answer included: a name the narrator says before the person gave it is taken out (the model does it all the time).
    const people = l.bundle.campaign.npcs;
    let known: Record<string, KnownName> = { ...(l.campaign.knownNames ?? {}) };
    const add = (raw: { speaker: string; text: string }) => {
      const seg = raw.speaker === 'narrator' ? { ...raw, text: maskUnheard(raw.text, people, known) } : raw;
      if (seg.text !== raw.text) this.log.log(`turn ${turnId}: a name nobody has said yet taken out: ${raw.text}`);
      known = { ...known, ...heardNames(people, known, seg.text, seg.speaker) };
      if ((opts.channel ?? 'play') !== 'recap' && seg.speaker.startsWith('seat:') && seg.speaker !== own) {
        this.log.log(`turn ${turnId}: dropped a line the GM gave ${seg.speaker}: ${seg.text}`);
        return;
      }
      if (seg.speaker === own && (!mayTalk || echoes(seg.text, opts.said ?? ''))) {
        this.log.log(`turn ${turnId}: dropped a hero line the player did not ask for or already said: ${seg.text}`);
        return;
      }
      // The acting hero's line opens the answer (what the player said, put neatly); lines for them after the world has answered are words the player never said.
      if (seg.speaker === own && told) {
        this.log.log(`turn ${turnId}: dropped a line the GM added for ${seg.speaker}: ${seg.text}`);
        return;
      }
      if (seg.speaker !== own) told = true;
      if (seg.text.length >= 40 && heard.has(key(seg.text))) {
        this.log.log(`turn ${turnId}: dropped a line the GM repeated: ${seg.text}`);
        return;
      }
      emitter.add(seg);
    };
    let cut = false;
    try {
      const onEnd = (info: { cut: boolean }) => (cut = info.cut);
      for await (const chunk of this.llm.stream(messages, { maxTokens: opts.maxTokens ?? 2000, signal: opts.signal, onEnd })) {
        for (const seg of parser.push(chunk)) add(seg);
      }
      // An answer cut at the length limit ends mid-word ("jakby każ"): the unfinished sentence is dropped, not read.
      if (cut) this.log.warn(`turn ${turnId}: the answer hit the length limit, its last unfinished sentence dropped`);
      for (const seg of parser.end({ cut })) add(seg);
      opts.onText?.([...emitter.lines]);
    } finally {
      await emitter.flush();
    }
    return emitter.lines;
  }

  /** Speaks ready-made lines (creator questions, reveals). */
  async speak(l: Loaded, turnId: string, lines: SpokenLine[], channel = 'play'): Promise<void> {
    const emitter = this.emitter(l, turnId, channel);
    for (const line of lines) emitter.add(line);
    await emitter.flush();
  }

  /** Stores a line without voice, e.g. what a player said. */
  async record(campaignId: string, turnId: string, speaker: string, speakerName: string, text: string, channel = 'play'): Promise<TranscriptEntry> {
    return this.transcript.save(this.transcript.create({ campaignId, turnId, seq: 0, speaker, speakerName, text, channel }));
  }

  private emitter(l: Loaded, turnId: string, channel: string, timing?: TurnTiming) {
    let seq = 0;
    // The narrator's words call up a sound now and then (the bell over the door); a recap tells the past and plays none.
    const cues = channel === 'play' ? this.session.soundCues(l) : { available: new Set<string>(), rules: [] };
    const played = new Set<string>();
    let chain: Promise<void> = Promise.resolve();
    const lines: SpokenLine[] = [];
    const add = (seg: NarrationSegment) => {
      const mySeq = ++seq;
      lines.push(seg);
      const cue = seg.speaker === 'narrator' ? soundCue(seg.text, cues.available, played, cues.rules) : null;
      if (cue) played.add(cue);
      const sfx = cue ? `${this.session.audioBase(l)}/sfx-${cue}.ogg` : null;
      const audio = this.synthesize(l, turnId, mySeq, seg);
      chain = chain.then(async () => {
        try {
          await this.emitOne(l, turnId, mySeq, seg, await audio, channel, sfx);
          if (timing && timing.firstVoice === undefined) timing.firstVoice = Date.now();
        } catch (e) {
          this.log.error(`segment ${mySeq} failed: ${(e as Error).message}`);
        }
      });
    };
    return { add, lines, flush: () => chain };
  }

  private async emitOne(l: Loaded, turnId: string, mySeq: number, seg: NarrationSegment, audioUrl: string | null, channel: string, sfx: string | null = null): Promise<void> {
    // A person who says their own name ("Jestem Kostek") is already called by it under that very line.
    if (await this.session.hearNames(l, seg.text, seg.speaker)) void this.session.broadcast(l.campaign.id);
    const info = this.session.speakerInfo(l, seg.speaker);
    const entry = await this.transcript.save(this.transcript.create({ campaignId: l.campaign.id, turnId, seq: mySeq, speaker: seg.speaker, speakerName: info.name, text: seg.text, audioUrl, channel }));
    this.bus.toCampaign(l.campaign.id, 'narration.segment', { turnId, seq: mySeq, speaker: seg.speaker, speakerName: info.name, portrait: info.portrait, text: seg.text, audioUrl: entry.audioUrl, sfx });
  }

  private async synthesize(l: Loaded, turnId: string, seq: number, seg: NarrationSegment): Promise<string | null> {
    try {
      const setting = this.session.voiceFor(l, seg.speaker);
      const fallback = this.session.fallbackVoice(l, seg.speaker);
      // Without a second GPU a clone would push the GM model off the card, so the table uses the Piper stand-in with the speaker's style.
      const voice = setting.voice.startsWith('clone:') && !config.liveClones ? fallback : setting;
      const { wav } = await this.voice.speak(seg.text, voice, fallback, this.session.colorFor(l, seg.speaker));
      return await this.media.save(`campaigns/${l.campaign.id}/audio/${turnId}-${seq}.wav`, wav);
    } catch (e) {
      this.log.warn(`tts failed for ${seg.speaker}: ${(e as Error).message}`);
      return null;
    }
  }
}
