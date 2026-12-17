import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { addressHero, amounts, NarrationStreamParser, cleanSpeech, unletter, echoes, fold, mendWords, reportsSpeech, heardNames, maskUnheard, soundCue, voicedParts, joinVoiced, type KnownName, type NarrationSegment } from '@mythkeeper/engine';
import { config } from '../config';
import { TranscriptEntry } from '../entities';
import { MediaService } from '../media/media.service';
import { ChatMessage, OllamaService } from '../llm/ollama.service';
import { VoiceClient } from '../voice/voice.client';
import { Broadcaster } from './broadcaster.service';
import { Loaded, SessionService } from './session.service';

/** How many lines of a player's turn answer may run before it ends at a question (soft) or anyway (hard). */
export const ANSWER_SOFT = 8;
export const ANSWER_HARD = 11;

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

/** A line that only says a hero stands by and watches ("Kilon stoi obok Bożeny, trzymając rękę na terminalu", "Bożena obserwuje całą scenę z lekkim uśmiechem"): it opens with the hero's name and an idle verb, and says where they stand or how they watch. */
export function onlyStandsBy(line: string, heroName: string): boolean {
  const first = heroName.trim().split(/\s+/)[0];
  if (!first || line.length > 160 || /[„"«]/.test(line)) return false;
  // "Obok niego Bożena stoi nieruchomo…": a short phrase of where may come first.
  const start = new RegExp(`^(?:(?:obok|przy|za|tuż\\s+obok|nieopodal|z\\s+boku)\\s+\\p{L}+\\s+)?${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(?:(?:wciąż|nadal|tylko|cały\\s+czas)\\s+)?(?:stoi|stoją|obserwuje|przygląda\\s+się|czeka|patrzy)(?!\\p{L})`, 'iu');
  return start.test(line.trim()) && /(?<!\p{L})(?:obok|blisko|z\s+boku|obserwując|przyglądając|uśmiech\p{L}*|w\s+milczeniu|w\s+gotowości|w\s+pobliżu)(?!\p{L})/iu.test(line);
}

/** Two lines made mostly of the same words (two thirds of all their longer words shared), whatever their order: a sentence said again with a word or two swapped. A long line that only contains a short earlier one ("Gospodyni wzrusza ramionami") says something new. */
export function sameWords(a: string, b: string): boolean {
  const words = (x: string) => new Set(fold(x).match(/\p{L}{4,}/gu) ?? []);
  const x = words(a);
  const y = words(b);
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / (x.size + y.size - shared) >= 0.6;
}

/** A one-word alias that is the first word of the stranger label ("Strażnik" of "Strażnik w mundurze"): a role, which elsewhere names somebody else. */
export function roleAlias(alias: string, stranger?: string | null): boolean {
  return !/\s/.test(alias.trim()) && !!stranger && fold(stranger.trim().split(/\s+/)[0]!) === fold(alias.trim());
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

  /** The world's proper names (people, places, factions), each word of them that starts with a capital. */
  properNouns(l: Loaded): string[] {
    const names = [l.bundle.world.world.name, ...l.bundle.world.lore.flatMap((e) => [e.title, ...e.aliases]), ...l.bundle.campaign.npcs.flatMap((n) => [n.name, n.given ?? '', n.family ?? '']), ...l.bundle.campaign.locations.map((x) => x.name)];
    return [...new Set(names.flatMap((x) => x.split(/\s+/)).filter((w) => /^\p{Lu}\p{Ll}{2,}$/u.test(w)).map((w) => w.toLowerCase()))];
  }

  aliases(l: Loaded): Record<string, string> {
    const out: Record<string, string> = {};
    const present = new Set(l.campaign.npcsPresent ?? []);
    // Two people may share a name (a woman in the bar called Ines, while Ines Okafor sits in the café): the one here speaks under it, so those here are written last.
    const cast = [...l.bundle.campaign.npcs].sort((a, b) => Number(present.has(a.id)) - Number(present.has(b.id)));
    for (const n of cast) {
      out[n.id.toLowerCase()] = n.id;
      // The GM writes a newcomer's id as a label without its "x-" ("Mężczyzna-z-mechanicznym-wszczęp" for x-mezczyzna-z-mechanicznym-wszcz, 16.12.2026): a typo away from it, not four letters.
      if (n.id.startsWith('x-') && present.has(n.id)) out[n.id.slice(2).toLowerCase()] = n.id;
      // Someone the GM brought in without a name is called by a role ("Strażnik", "Barman"): elsewhere that is some other guard, a newcomer, not the one left at the street door.
      if (n.id.startsWith('x-') && !n.given && !present.has(n.id)) continue;
      out[n.name.toLowerCase()] = n.id;
      out[n.name.split(' ')[0].toLowerCase()] = n.id;
      // The GM speaks for a stranger under the label the table knows them by ("KARCZMARKA:"), so their name stays out of the prompt until they say it.
      if (n.stranger && present.has(n.id)) out[n.stranger.toLowerCase()] = n.id;
      // A role word ("handlarz", "karczmarka") names this person only where they are: in a town far from the inn, "HANDLARZ:" is some other merchant, who speaks as a newcomer, not in the inn's merchant's voice.
      // Someone the GM brought in who has said their name speaks under it ("BRAM:"); the label they had before ("MĘŻCZYZNA:") is now some other man, a newcomer, not Bram.
      const named = n.id.startsWith('x-') && !!n.given;
      // So does a one-word alias that is the first word of their stranger label ("Strażnik" of "Strażnik w mundurze"), capital letter or not: in the casino "STRAŻNIK:" is a Gardane guard, not Dace (16.12.2026).
      for (const a of n.aliases) if ((present.has(n.id) || (!/^\p{Ll}/u.test(a) && !roleAlias(a, n.stranger))) && !(named && !fold(a).includes(fold(n.given!)))) out[a.toLowerCase()] = n.id;
    }
    // The GM calls people by their surname too ("VARGA:" for Kasimir Varga). A family name two people share (a brother and a sister) is the one who is here, and nobody's when neither or both are.
    const families = new Map<string, string[]>();
    for (const n of l.bundle.campaign.npcs) if (n.family) families.set(n.family.toLowerCase(), [...(families.get(n.family.toLowerCase()) ?? []), n.id]);
    for (const [family, ids] of families) {
      const here = ids.length === 1 ? ids : ids.filter((x) => present.has(x));
      if (here.length === 1 && !out[family]) out[family] = here[0]!;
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
  /** `forbid` holds what the code ruled out this turn (a conjured thing's words, the player's own sums): a line that brings it in anyway is neither read aloud nor kept in the story (16.12.2026). */
  async narrate(l: Loaded, turnId: string, messages: ChatMessage[], opts: { channel?: string; maxTokens?: number; keepTallies?: boolean; signal?: AbortSignal; timing?: TurnTiming; actor?: number; said?: string; onText?: (lines: SpokenLine[]) => void; forbid?: { words: string[]; amounts: number[] } } = {}): Promise<SpokenLine[]> {
    const parser = new NarrationStreamParser({ aliases: this.aliases(l), properNouns: this.properNouns(l), keepTallies: opts.keepTallies });
    const emitter = this.emitter(l, turnId, opts.channel ?? 'play', opts.timing);
    // Only the acting player's hero may speak, and only what that player said; a line the GM made up for another hero ("Zbyszek: To żyje.") takes the words out of their player's mouth. A recap may quote the past.
    const own = opts.actor ? `seat:${opts.actor}` : null;
    // The heroes who did not act this turn: the GM likes to park them in a closing line ("Kilon stoi obok Bożeny, obserwując…"); their players say what they do.
    const idle = opts.actor && (opts.channel ?? 'play') === 'play' ? l.seats.filter((x) => x.seatNo !== opts.actor && x.character?.name).map((x) => x.character!.name) : [];
    // The hero speaks in their own voice only what the player told them to say ("mówię mu, że…"): words the player said straight were heard at the table already, and a thought or a look ("zastanawiam się", "patrzę") is not said aloud at all.
    const mayTalk = opts.said === undefined || reportsSpeech(opts.said);
    // The small model sometimes copies whole lines of its last answer ("Słowa chłopca sprawiają, że..."): heard twice, the table hears a stuck record ("No i mamy ją! Babcia słucha, Kilonie." in the next answer). Short lines ("Co robicie?") may repeat.
    const key = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const lately = joinVoiced((await this.transcript.find({ where: { campaignId: l.campaign.id }, order: { id: 'DESC' }, take: 40 })).reverse()).filter((t) => t.speaker !== 'system' && !t.speaker.startsWith('seat:'));
    const heard = new Set(lately.map((t) => key(t.text)));
    // A long narrator line said again with a word or two swapped ("Bożena stoi obok Kilona, obserwując całą scenę z lekkim uśmiechem" and then "…jego działania…") is the same stuck record.
    const narrated = lately.filter((t) => t.speaker === 'narrator').map((t) => t.text);
    const retold = (seg: { speaker: string; text: string }) => seg.speaker === 'narrator' && key(seg.text).split(' ').length >= 8 && narrated.some((t) => key(t).split(' ').length >= 8 && sameWords(seg.text, t));
    let told = false;
    let spoke = false;
    // Names the table has heard so far, this answer included: a name the narrator says before the person gave it is taken out (the model does it all the time).
    const people = l.bundle.campaign.npcs;
    let known: Record<string, KnownName> = { ...(l.campaign.knownNames ?? {}) };
    // Where the scene is, and what this answer told so far ("dociera do baru"): a stranger's label does not repeat it ("kucharz", not "kucharz z baru na parterze").
    let scene = this.session.here(l)?.name ?? '';
    // The narrator talks to the hero ("Sięgasz do kieszeni"); the model slips into "Śruba sięga", and every such line it reads back makes the next answer slip more.
    const you = this.session.addressed(l, opts.actor);
    const toHero = (text: string) => {
      const turned = you ? addressHero(text, you) : text;
      if (turned !== text) this.log.log(`turn ${turnId}: told to the hero: ${text} -> ${turned}`);
      return turned;
    };
    const add = (said: { speaker: string; text: string }) => {
      const raw = { ...said, text: mendWords(said.text) };
      const seg = raw.speaker === 'narrator' ? { ...raw, text: toHero(maskUnheard(raw.text, people, known, scene)) } : raw;
      if (seg.speaker === 'narrator') scene = `${scene} ${seg.text}`;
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
      if (seg.speaker !== own && opts.forbid && bringsIn(seg.text, opts.forbid)) {
        this.log.log(`turn ${turnId}: dropped a line that brings in what the code ruled out: ${seg.text}`);
        return;
      }
      if (seg.speaker === 'narrator' && idle.some((name) => onlyStandsBy(seg.text, name))) {
        this.log.log(`turn ${turnId}: dropped a line that only parks a hero who did not act: ${seg.text}`);
        return;
      }
      // A narrator's line before the hero has spoken ("Bożena prostuje się") is no answer yet; after it, or anyone else's line, is.
      if (seg.speaker === own) spoke = true;
      else if (seg.speaker !== 'narrator' || spoke) told = true;
      // A recap tells the past again on purpose; a repeat in play is held back, and dropped once the answer brings something new. A character's stuck line is caught shorter than the narrator's, who may well say "Przed wami brama." again.
      if ((opts.channel ?? 'play') !== 'recap' && seg.text.length >= (seg.speaker === 'narrator' ? 40 : 25) && key(seg.text).split(' ').length >= 4 && (heard.has(key(seg.text)) || retold(seg))) {
        if (fresh) this.log.log(`turn ${turnId}: dropped a line the GM repeated: ${seg.text}`);
        else held.push(seg);
        return;
      }
      if (!fresh && held.length) for (const h of held.splice(0)) this.log.log(`turn ${turnId}: dropped a line the GM repeated: ${h.text}`);
      fresh = true;
      emitter.add(seg);
    };
    // An answer made only of repeats is still told: the table hears the same again rather than silence.
    let fresh = false;
    const held: NarrationSegment[] = [];
    let cut = false;
    try {
      const onEnd = (info: { cut: boolean }) => (cut = info.cut);
      // A player's turn is answered in a few lines (the prompt asks for six at most); the small model sometimes runs on for eighteen, a minute of listening. Past ANSWER_SOFT lines the answer ends at the next question, past ANSWER_HARD lines it ends there.
      const long = (opts.channel ?? 'play') === 'play' && !!opts.actor;
      let stopped = false;
      for await (const chunk of this.llm.stream(messages, { maxTokens: opts.maxTokens ?? 2000, signal: opts.signal, onEnd })) {
        for (const seg of parser.push(chunk)) {
          add(seg);
          const n = emitter.lines.length;
          if (long && (n >= ANSWER_HARD || (n >= ANSWER_SOFT && /\?["”»]?\s*$/u.test(emitter.lines[n - 1]!.text)))) stopped = true;
          if (stopped) break;
        }
        if (stopped) break;
      }
      if (stopped) this.log.log(`turn ${turnId}: a long answer cut short after ${emitter.lines.length} lines`);
      // An answer cut at the length limit ends mid-word ("jakby każ"): the unfinished sentence is dropped, not read.
      if (cut) this.log.warn(`turn ${turnId}: the answer hit the length limit, its last unfinished sentence dropped`);
      if (!stopped) for (const seg of parser.end({ cut })) add(seg);
      if (!fresh && held.length) {
        this.log.log(`turn ${turnId}: the GM only repeated itself, the repeats are told anyway`);
        for (const h of held.splice(0)) emitter.add(h);
      }
      // Everything the GM said was ruled out: the table still hears the plain fact, not silence.
      if (opts.forbid && !emitter.lines.length) {
        this.log.log(`turn ${turnId}: every line was ruled out, the plain fact is told instead`);
        emitter.add({ speaker: 'narrator', text: 'Niczego takiego tu nie ma.' });
        emitter.add({ speaker: 'narrator', text: 'Co robisz?' });
      }
      opts.onText?.([...emitter.lines]);
    } finally {
      await emitter.flush();
    }
    return emitter.lines;
  }

  /** Speaks ready-made lines (creator questions, reveals). */
  async speak(l: Loaded, turnId: string, lines: SpokenLine[], channel = 'play'): Promise<void> {
    const emitter = this.emitter(l, turnId, channel);
    // Lines written outside the narration stream (the bond, a recap) get the same clean-up as the stream's own.
    for (const line of lines) emitter.add({ ...line, text: mendWords(unletter(cleanSpeech(line.text))) });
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
      lines.push(seg);
      const cue = seg.speaker === 'narrator' ? soundCue(seg.text, cues.available, played, cues.rules) : null;
      if (cue) played.add(cue);
      const sfx = cue ? `${this.session.audioBase(l)}/sfx-${cue}.ogg` : null;
      // The table waits for the first line in silence: a long one is voiced in two parts, so the first words come sooner. The answer's text keeps it whole (the books quote it).
      // The voice server reads one line at a time: the second part is sent a moment later, so the first gets there first, and both are queued before the next sentence.
      const parts = seq === 0 ? voicedParts(seg.text) : [seg.text];
      parts.forEach((text, i) => {
        const mySeq = ++seq;
        const part = { ...seg, text };
        const audio = i === 0 ? this.synthesize(l, turnId, mySeq, part) : new Promise((r) => setTimeout(r, 50)).then(() => this.synthesize(l, turnId, mySeq, part));
        chain = chain.then(async () => {
          try {
            await this.emitOne(l, turnId, mySeq, part, await audio, channel, i === 0 ? sfx : null);
            if (timing && timing.firstVoice === undefined) timing.firstVoice = Date.now();
          } catch (e) {
            this.log.error(`segment ${mySeq} failed: ${(e as Error).message}`);
          }
        });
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

/** Whether a line brings in what the code ruled out this turn: a word of a conjured thing in any form, or a sum only the player named ("2137 kredytów"). */
export function bringsIn(text: string, forbid: { words: readonly string[]; amounts: readonly number[] }): boolean {
  const words = fold(text).match(/\p{L}+/gu) ?? [];
  const stem = (w: string) => w.slice(0, Math.max(4, Math.min(6, w.length - 2)));
  return forbid.words.some((f) => words.some((w) => w.startsWith(stem(f)))) || amounts(text).some((n) => forbid.amounts.includes(n));
}
