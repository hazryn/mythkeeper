import {
  aftermathSchema,
  chapterCheckSchema,
  clueCheckSchema,
  chronicleSchema,
  finaleSchema,
  bondSchema,
  npcBioAnswerSchema,
  creatorDraftSchema,
  creatorFinalSchema,
  creatorRefineSchema,
  interpretSchema,
  ledgerSchema,
  nameFormsSchema,
  newPlaceSchema,
  peopleHereSchema,
  nearbySchema,
  type CreatorDraftView,
  type ServerEvents,
  type VoiceSetting,
} from '@mythkeeper/engine';
import type { z } from 'zod';
import type { ChatMessage, ChatOptions } from '../src/llm/ollama.service';
import { GONE_MARKER, NEARBY_MARKER, NEW_GOAL_MARKER, GOAL_KEEPER_MARKER, PEOPLE_MARKER, PLACE_LORE_MARKER, REACTION_MARKER, WHERE_MARKER } from '../src/llm/prompts';
import { Broadcaster } from '../src/game/broadcaster.service';

const emptyDraft: CreatorDraftView = { name: null, archetype: null, ancestry: null, strength: null, concept: null, appearance: null, fear: null, pronouns: null };

/** Scripted stand-in for Ollama. Structured answers are chosen by schema; free text by a queue or a default. */
export class FakeLlm {
  calls: { kind: string; messages: ChatMessage[] }[] = [];
  narration: string[] = [];
  /** What a provoked person does when their patience is out. */
  reaction: { act: string; might: string } = { act: 'push', might: 'ordinary' };
  extract: Partial<CreatorDraftView>[] = [];
  /** What the model changes when a player polishes a finished hero by voice. */
  refine: Record<string, unknown>[] = [];
  interpret: Record<string, unknown> = { kind: 'GAME_ACTION', action: 'NPC_INTERACTION', target: 'mira', skill: 'persuasion', difficulty: 10, helped: false };
  /** The answer to the second look before running ahead. */
  chapterCheck: { reached: boolean; evidence: string } = { reached: true, evidence: 'Bohaterowie wypowiedzieli imiona zapomnianych na placu.' };
  /** Whether a goal the scribe just wrote down is met by the story already: no, unless a test says so. */
  goalMet: (goal: string) => { reached: boolean; evidence: string } = () => ({ reached: false, evidence: '' });
  /** Who the heroes find where they arrive, when asked on its own (the scribe named nobody there). */
  peopleHere: Record<string, unknown>[] = [];
  /** The longer story of a place for the wiki; the place's name is added at its end. */
  placeLore = 'Miejsce stoi tu od czasów pierwszych osadników. Prowadzi je rodzina, która przejęła je po wielkiej zimie, a ludzie mówią, że w piwnicy straszy. Bywają tu woźnice i wędrowcy z całej okolicy.';
  /** Places made up next door to one the heroes reach for the first time. */
  nearby: Record<string, unknown>[] = [];
  /** Who walked out, as the question who left answers it. */
  gone: { id: string; evidence: string }[] = [];
  /** The next main goal, as the question what the heroes are after now answers it. */
  goalKeeper: { evidence: string; goal: string | null; steps: string[]; stepsDone: string[] } = { evidence: '', goal: null, steps: [], stepsDone: [] };
  /** The answer to the second look at a clue: does it lead anywhere. */
  clueCheck: (clue: string) => { helps: boolean; why: string } = () => ({ helps: true, why: 'prowadzi dalej' });
  /** Overrides merged into the scripted aftermath (combat, moveTo, ...). */
  aftermathPatch: Record<string, unknown> = {};
  /** The accountant's answer for the next turns: what changed hands, which goals closed, who joined, each with its quote. Empty by default. */
  ledger: Record<string, unknown> = {};
  /** The accountant's call fails, as a model that times out or answers nonsense. */
  ledgerFails = false;
  /** The answer to the question where the heroes are; null: the same move as the scripted aftermath (its moveTo and newPlace). */
  where: { where: string; newPlace?: Record<string, unknown>[]; evidence?: string } | null = null;
  /** The question where the heroes are fails: the scribe's move stands. */
  whereFails = false;

  async *stream(messages: ChatMessage[], _opts: ChatOptions = {}): AsyncGenerator<string> {
    this.calls.push({ kind: 'stream', messages });
    const text = this.narration.shift() ?? 'NARRATOR: Deszcz bębni o szyby, a w kominku trzaska ogień.\nMIRA: Płacicie z góry. Umarli nie płacą.';
    for (const chunk of text.match(/.{1,7}/gs) ?? []) yield chunk;
  }

  async complete(messages: ChatMessage[], _opts: ChatOptions = {}): Promise<string> {
    this.calls.push({ kind: 'complete', messages });
    if (messages[0].content.startsWith(PLACE_LORE_MARKER)) return `${this.placeLore} ${messages[1].content.match(/^Miejsce: (.+)$/m)?.[1] ?? ''}`;
    return 'Opowiedz mi o tym więcej, wędrowcze. Kim jesteś?';
  }

  async json<T>(schema: z.ZodType<T>, messages: ChatMessage[], _opts: ChatOptions = {}): Promise<T> {
    this.calls.push({ kind: 'json', messages });
    const s = schema as unknown;
    if (s === interpretSchema) return interpretSchema.parse(this.interpret) as T;
    if (messages[0].content.startsWith(REACTION_MARKER)) return schema.parse({ why: 'test', ...this.reaction }) as T;
    if (messages[0].content.startsWith(WHERE_MARKER)) {
      if (this.whereFails) throw new Error('where: the model did not answer');
      const p = this.aftermathPatch as { moveTo?: string | null; newPlace?: Record<string, unknown>[] };
      const w = this.where ?? (p.newPlace?.length ? { where: 'new', newPlace: p.newPlace } : { where: p.moveTo ?? 'stay', newPlace: [] });
      return { evidence: ('evidence' in w && w.evidence) || '', where: w.where, newPlace: (w.newPlace ?? []).map((x) => newPlaceSchema.parse(x)) } as T;
    }
    if (s === creatorDraftSchema) return { ...emptyDraft, ...(this.extract.shift() ?? {}) } as T;
    if (s === creatorFinalSchema) {
      const draft = JSON.parse(messages[1].content.match(/Dane od gracza: (\{.*\})/)![1]) as CreatorDraftView;
      return {
        name: draft.name,
        archetype: draft.archetype,
        ancestry: draft.ancestry,
        strength: draft.strength,
        pronouns: draft.pronouns ?? 'on',
        concept: draft.concept ?? 'Wędrowiec',
        backstory: 'Kiedyś miał dom. Teraz ma długi.',
        appearance: draft.appearance ?? 'Zmęczona twarz',
        personality: 'Uparty.',
        fear: draft.fear ?? 'Ciemność',
        goal: 'Przeżyć.',
        portraitPrompt: 'portrait of a tired traveler',
        reveal: `Oto ${draft.name}, który wie, że nic nie wie.`,
      } as T;
    }
    if (s === creatorRefineSchema) {
      const now = JSON.parse(messages[1].content.match(/Bohater teraz: (\{.*\})/)![1]) as { name: string; profile: Record<string, string>; portraitPrompt: string };
      return creatorRefineSchema.parse({ name: now.name, ...now.profile, portraitPrompt: now.portraitPrompt, repaint: false, say: 'Zrobione.', ...this.refine.shift() }) as T;
    }
    if (s === chronicleSchema) return { title: 'Wilki u progu', text: 'Bohaterowie poszli do lasu i wrócili, choć nie wszyscy w jednym kawałku.', teaser: 'A w gospodzie ktoś postawił czwarty kubek.' } as T;
    if (s === finaleSchema) {
      // One fate per hero named in the prompt, plus one for a stranger the table never met (dropped by the service).
      const heroes = messages[1].content.match(/Bohaterowie: (.*)\./)![1].split(', ');
      return {
        epilogue: 'Światło w Brzezinach zapłonęło znowu, a wilki odeszły w głąb boru.',
        fates: [...heroes.map((h) => ({ hero: h, text: `${h} odszedł z blizną i długiem u Miry.` })), { hero: 'Ktoś Obcy', text: 'Nie było go tam.' }],
        legacy: ['Mira z Brzezin pamięta, kto jej nie zapłacił.', ' ', 'Stary most na Czarnej runął.'],
      } as T;
    }
    if (s === npcBioAnswerSchema) {
      this.bios.push(messages[1].content);
      const who = messages[1].content.match(/^Postać: (.+?)[.(]/m)?.[1]?.trim() ?? 'ktoś';
      return npcBioAnswerSchema.parse({ job: `zawód: ${who}`, daily: 'Wstaje przed świtem i pracuje do nocy.', life: 'Urodził się w Brzezinach i nigdy stąd nie wyjechał.', looks: 'Krępy, z odciskami na dłoniach. Pachnie dymem.', likes: ['kwaśne piwo'], dislikes: ['obcych, którzy nie płacą'], fears: ['wilków'], cash: 40, wealth: 'Ledwo wiąże koniec z końcem.', yesterday: 'Naprawiał płot.', today: 'Czekał na dostawę mąki.', personality: 'Ostrożny i nieufny.', humor: 'Ponury. „Wilk też płaci, tylko inaczej.”' }) as T;
    }
    if (s === bondSchema) return { bond: 'Oboje są winni Mirze pieniądze.', say: 'Długi łączą mocniej niż krew.' } as T;
    if (s === chapterCheckSchema && messages[0].content.startsWith(NEW_GOAL_MARKER)) return chapterCheckSchema.parse(this.goalMet(messages[1].content.split('\n')[0]!.replace('Cel do sprawdzenia: ', ''))) as T;
    if (s === chapterCheckSchema) return chapterCheckSchema.parse(this.chapterCheck) as T;
    if (messages[0].content.startsWith(GOAL_KEEPER_MARKER)) return { ...this.goalKeeper } as T;
    if (messages[0].content.startsWith(GONE_MARKER)) return { gone: this.gone } as T;
    if (messages[0].content.startsWith(NEARBY_MARKER)) return nearbySchema.parse({ places: this.nearby }) as T;
    if (messages[0].content.startsWith(PEOPLE_MARKER)) return peopleHereSchema.parse({ people: this.peopleHere }) as T;
    if (s === clueCheckSchema) return clueCheckSchema.parse(this.clueCheck(messages.at(-1)!.content.split('Wpis do oceny: ').at(-1)!)) as T;
    if (s === nameFormsSchema) {
      const name = messages[1].content.match(/Imię: (.*?)\. Zaimek/)![1];
      return { gen: `${name}a`, dat: `${name}owi`, acc: `${name}a`, ins: `${name}em`, loc: `${name}ie`, voc: `${name}ie` } as T;
    }
    if (s === ledgerSchema) {
      if (this.ledgerFails) throw new Error('ledger: the model did not answer');
      return ledgerSchema.parse(this.ledger) as T;
    }
    if (s === aftermathSchema)
      return aftermathSchema.parse({
        journal: [{ seat: 'all', kind: 'clue', text: 'Gospodyni stawia pusty kubek każdego wieczoru.' }],
        relations: [{ npc: 'mira', delta: 1, reason: 'Uprzejmość' }],
        moveTo: null,
        npcsPresent: ['mira', 'wit'],
        suggestions1: ['Pytam gospodynię o kubek', 'Rozglądam się', 'Zamawiam piwo'],
        suggestions2: ['Zagaduję Wita', 'Wychodzę na plac', 'Siadam przy ogniu'],
        privateMessages: [{ seat: '2', text: 'Kątem oka widzisz, że nieznajomy nie oddycha.' }],
        ...this.aftermathPatch,
      }) as T;
    if (messages[0].content.includes('z polem about')) {
      this.abouts++;
      return { about: 'Stara rzecz, wytarta w wielu dłoniach. Przyda się, kiedy najmniej się tego spodziewasz.' } as T;
    }
    throw new Error('unexpected schema');
  }

  unloads = 0;
  warmups = 0;
  abouts = 0;
  /** What the bio writer was asked, one entry a person. */
  bios: string[] = [];
  async unload(): Promise<void> {
    this.unloads++;
  }
  async warmup(): Promise<void> {
    this.warmups++;
  }
  /** System prompts read ahead after each turn, newest last. */
  primes: string[][] = [];
  async prime(systems: string[]): Promise<void> {
    this.primes.push(systems);
  }
}

export class FakeVoice {
  spoken: { text: string; voice: VoiceSetting; fallback?: VoiceSetting; color?: string }[] = [];
  unloads = 0;
  async speak(text: string, voice: VoiceSetting, fallback?: VoiceSetting, color?: string): Promise<{ wav: Buffer; fellBack: boolean }> {
    this.spoken.push({ text, voice, fallback, color });
    return { wav: Buffer.from('RIFF....WAVEfmt '), fellBack: false };
  }
  async unloadClones(): Promise<void> {
    this.unloads++;
  }
  /** Pages the voice service "finds by meaning" for the next lines, by page id; none unless a test sets them. */
  meant: string[] = [];
  wikiAsked: string[][] = [];
  wikiPrepared = 0;
  async wikiPrepare(): Promise<void> {
    this.wikiPrepared++;
  }
  async wikiMatch(_pages: { id: string; text: string }[], lines: string[], limit: number): Promise<{ id: string; score: number }[]> {
    this.wikiAsked.push(lines);
    return this.meant.slice(0, limit).map((id) => ({ id, score: 1 }));
  }
  /** Clones the voice service was asked to make from players' recordings, and the ones it was asked to remove. */
  clones: { id: string; name: string }[] = [];
  removed: string[] = [];
  async addClone(name: string): Promise<{ id: string; kind: 'clone'; name: string; deletable: true; seconds: number }> {
    const id = `clone:gracz-${this.clones.length + 1}`;
    this.clones.push({ id, name });
    return { id, kind: 'clone', name, deletable: true, seconds: 8 };
  }
  async addCloneFrom(name: string, parts: { audio: Buffer; mime: string }[]): Promise<{ id: string; kind: 'clone'; name: string; deletable: true; seconds: number }> {
    const made = await this.addClone(name);
    this.cloneParts.push(parts.length);
    return made;
  }
  /** How many recordings each clone was joined from. */
  cloneParts: number[] = [];
  async remove(id: string): Promise<void> {
    this.removed.push(id);
  }
  /** What the recogniser "hears" next: per seat when a test needs two phones to hear differently. */
  heard = 'Próbuję przekonać Mirę, żeby powiedziała prawdę.';
  async transcribe(): Promise<{ text: string; ms: number }> {
    return { text: this.heard, ms: 5 };
  }
  /** Library voices the voice service would offer (empty: no library installed). */
  library: { id: string; kind: 'library'; name: string; deletable: false; gender: 'female' | 'male'; register: 'low' | 'mid' | 'high' }[] = [];
  async list() {
    return [{ id: 'piper:pl_PL-gosia-medium', kind: 'piper', name: 'Gosia (Piper)', deletable: false }, ...this.library];
  }
  async healthy() {
    return true;
  }
}

export class FakeImages {
  rendered: string[] = [];
  edited: { instruction: string; bytes: number }[] = [];
  async edit(picture: Buffer, instruction: string): Promise<Buffer> {
    this.edited.push({ instruction, bytes: picture.length });
    return Buffer.from([0x89, 0x50, 0x4e, 0x47, this.edited.length]);
  }
  async render(prompt: string): Promise<Buffer> {
    this.rendered.push(prompt);
    return Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  }
  portraits: { instruction: string; bytes: number }[] = [];
  canEdit = true;
  async editPortrait(picture: Buffer, instruction: string): Promise<Buffer> {
    this.portraits.push({ instruction, bytes: picture.length });
    return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x40 + this.portraits.length]);
  }
}

type Ev = { event: keyof ServerEvents; payload: unknown; seat?: number };

/** Records everything that would go out over Socket.IO. */
export class RecordingBroadcaster extends Broadcaster {
  events: Ev[] = [];
  /** Holds are the broadcaster's own business (broadcaster.spec); here only where a turn asked for one, as a marker in the event order. */
  override conceal(): void {
    this.events.push({ event: 'conceal' as keyof ServerEvents, payload: {} as never });
  }
  override toCampaign(_c: string, event: keyof ServerEvents, payload: never): void {
    this.events.push({ event, payload });
  }
  override toSeat(_c: string, seat: 1 | 2, event: keyof ServerEvents, payload: never): void {
    this.events.push({ event, payload, seat });
  }
  of<T = Record<string, unknown>>(event: keyof ServerEvents): T[] {
    return this.events.filter((e) => e.event === event).map((e) => e.payload as T);
  }
}
