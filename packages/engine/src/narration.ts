import { editDistance, fold, nearWord } from './text';

/**
 * Streaming parser for the Game Master narration format:
 *
 *   NARRATOR: Mira patrzy na kubek długo.
 *   MIRA: Nie wiem. Od tygodnia stawiam go co wieczór.
 *
 * Text arrives token by token from the model. The parser cuts it into speakable segments (whole sentences of one speaker) as early as possible, so text-to-speech can start before the model finishes writing.
 */

export interface NarrationSegment {
  /** Speaker id: "narrator", an NPC id from the campaign pack, or "extra:<label>" for someone not in the cast. */
  speaker: string;
  text: string;
}

export interface NarrationParserOptions {
  /** Maps lower-cased speaker labels (ids, names, first names) to speaker ids. "narrator" is always known. */
  aliases: Record<string, string>;
  /** Sentences shorter than this are merged with the next one of the same speaker (avoids choppy TTS). */
  minSegmentLength?: number;
  /** Proper names of the world, lower-cased ("vellum", "kasimir"): a label in capitals ("REPREZENTANT VELLUM:") keeps their capital ("Reprezentant Vellum"). */
  properNouns?: readonly string[];
  /** Keeps health counts: the answer to "Ile mam punktów życia?" is the count itself (17.12.2026: dropTallies took it out of every answer). */
  keepTallies?: boolean;
}

const NARRATOR = 'narrator';
/** Speaker id of someone the GM brought in who is not in the cast (yet): "extra:Starzec". */
export const EXTRA_SPEAKER = 'extra:';
const NARRATOR_ALIASES = ['narrator', 'narrator mg', 'mg', 'mistrz gry', 'narrator (mg)'];
// A label may carry a number ("MĘŻCZYZNA POD DRZWIAMI 31-17:"), but a colon with a digit after it is a clock time ("O 3:17 dzwoni domofon"), not a speaker.
// A label may carry a stage direction in brackets ("VARGA (cicho):"), which nobody reads aloud.
const PREFIX_RE = /^[\s>*_-]*([\p{L}][\p{L}\p{N} .'/-]{0,38}?)[\s*_]*(?:\([^)\n]{0,60}\)[\s*_]*)?:(?!\d)\s*/u;
/** A speaker's label in the middle of a line, after a finished sentence ("Varga patrzy. VARGA: To ja pisałem."): a name in capitals, or a known name, then a colon and a capital letter. */
const INLINE_LABEL_RE = /^\s*([\p{Lu}][\p{L}\p{N} .'-]{1,38}?)[\s*_]*(?:\([^)\n]{0,60}\)[\s*_]*)?:\s+["„«\u2014-]?\s*\p{Lu}/u;
// A stop followed by a small letter does not end the sentence: "tu konstrukcja ma... niestabilne parametry", "np. kable".
const SENTENCE_END_RE = /([.!?…]+["”»)]*)(\s+)(?=[^\s\p{Ll}])/u;
/** Words of a narrator describing how someone speaks, which a speaker does not say of themselves mid-speech. */
const ASIDE_RE = /(?<![\p{L}])(jej|jego|głos\p{L}*|oddech\p{L}*|westchn\p{L}*|szepn\p{L}*|szepcze|szeptem|mrukn\p{L}*|mruczy|rzekł\p{L}*|dodał\p{L}*|dodaje|powiedział\p{L}*|odpowiedział\p{L}*|zaczął|zaczęła|ciągnął|ciągnęła|wzruszył\p{L}*|uniósł|uniosła|spojrzał\p{L}*)(?![\p{L}])/iu;
/** Words by which a speaker talks of themselves (or of us), which narration in the second and third person does not use. */
const FIRST_PERSON_RE = /(?<![\p{L}])(ja|mnie|mi|mną|mój|moja|moje|moją|mojego|mojej|moim|moich|my|nas|nam|nami|nasz|nasza|nasze|naszą|naszego|naszej|naszych|jestem|jesteśmy|byłam|byłem|muszę|mogę|wiem|chcę|znam|widzę)(?![\p{L}])/iu;

/** Words by which a speaker talks to the listener, which a stage direction about the speaker does not use. */
const SECOND_PERSON_RE = /(?<![\p{L}])(ty|ci|cię|ciebie|tobie|tobą|twój|twoja|twoje|twoją|twojego|twojej|wy|was|wam|wami|wasz|wasza|wasze|waszą|waszego|waszej|pan|pani|pana|panu|panie|państwo)(?![\p{L}])/iu;
/** The GM's own question to the players at the end of an answer ("Co robisz?", "Śruba, co robicie teraz?", "Co dalej?"): the narrator asks it, even when the model wrote it at the end of a character's line. */
const TURN_QUESTION_RE = /^\s*(?:\p{Lu}[\p{L}-]*(?:\s+\p{Lu}[\p{L}-]*)?,\s*)?(?:[Aa]\s+)?[Cc]o\s+(?:(?:teraz|dalej)\s+)?(?:robisz|robicie|zrobisz|zrobicie|teraz|dalej)(?:\s+(?:teraz|dalej))?(?:\s*,\s*\p{Lu}[\p{L}-]*(?:\s+\p{Lu}[\p{L}-]*)?)?\s*\?["”»]*\s*$/u;
/** A gesture told in the third person present ("poprawia kurtkę", "gładzi brodę", "przebija się świst"): with "jego", "jej" or "się" it describes the speaker instead of being said by them. */
const GESTURE_RE = /(?<![\p{L}])(poprawia|gładzi|drapie|kiwa|przebija|zerka|spogląda|patrzy|marszczy|wzdycha|pochyla|nachyla|unosi|podnosi|opuszcza|odchrząkuje|wzrusza|krzywi|uśmiecha|rozgląda|ścisza|zaciska|stuka|przestępuje|ociera|przeciera|odkłada|wskazuje|mruży|przełyka|chrząka|kaszle|drży|trzęsą|trzęsie)(?![\p{L}])/iu;
const ABOUT_SPEAKER_RE = /(?<![\p{L}])(jego|jej|się)(?![\p{L}])/iu;

/** A health or Echo strain count: the word for what is counted next to a number or "points". */
const TALLY_WHAT = /\b(zdrowi[a-zęó]*|napięci[a-zęó]*|hp|punkt[a-zóy]* życia)\b/i;
const TALLY_COUNT = /\bpunkt[a-zóy]*\b|\bpkt\b|\d/i;
const isTally = (t: string) => TALLY_WHAT.test(t) && TALLY_COUNT.test(t);

/**
 * Takes health and strain counts out of what the GM says ("twoje zdrowie spada do sześciu punktów"). The rules forbid speaking points, the model still does it and gets the number wrong; the screens show the real count. A sentence loses only the clause with the count; one that is nothing but the count goes.
 */
export function dropTallies(text: string): string {
  const sentences = text.match(/[^.!?…]+[.!?…]*/g) ?? [];
  return sentences
    .map((sentence) => {
      if (!isTally(sentence)) return sentence.trim();
      const end = sentence.trim().match(/[.!?…]+$/)?.[0] ?? '.';
      const clauses = sentence.trim().replace(/[.!?…]+$/, '').split(/,\s*/);
      const kept = clauses.filter((clause) => !isTally(clause));
      if (!kept.length || !/\p{L}{3}/u.test(kept.join(' '))) return '';
      // The count opened the sentence: what follows loses its joining word and starts with a capital.
      if (kept[0] !== clauses[0]) kept[0] = kept[0].replace(/^(a|i|ale|lecz|zaś)\s+/i, '').replace(/^\p{Ll}/u, (c) => c.toUpperCase());
      return `${kept.join(', ')}${end}`;
    })
    .filter(Boolean)
    .join(' ');
}

function normalizeLabel(label: string): string {
  return label.toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Removes markdown emphasis, stage-direction asterisks and wrapping quotes; collapses whitespace. */
export function cleanSpeech(text: string): string {
  let t = text.replace(/\*\*|__/g, '').replace(/(^|\s)\*([^*]+)\*(?=\s|$|[.,!?])/g, '$1$2');
  t = t.replace(/[*_]/g, '').replace(/\s+/g, ' ').trim();
  // Stage directions in brackets ("(głos suchy i gardłowy)") are for no one at the table: neither read aloud nor shown.
  t = t.replace(/\s*[(\[][^()\[\]]{0,120}[)\]]\s*/g, ' ').replace(/\s+([.,!?…])/g, '$1').replace(/\s+/g, ' ').trim();
  const pairs: [string, string][] = [['"', '"'], ['„', '”'], ['„', '"'], ['“', '”'], ['«', '»'], ['»', '«']];
  for (const [open, close] of pairs) {
    if (t.startsWith(open) && t.endsWith(close) && t.length > 2) {
      const inner = t.slice(open.length, t.length - close.length);
      if (!inner.includes(open) && !inner.includes(close)) t = inner.trim();
      break;
    }
  }
  // Dialogue dashes (U+2014, or an en dash with spaces used as one, "Blok Techniczny – pomieszczenie"): a leading one goes, an inner one reads as a comma. The table never shows a long dash; a range ("8–14") keeps its short one.
  t = t.replace(/^[-–\u2014]\s+/, '').replace(/\s*(?:\u2014|\s\u2013\s)\s*([.,!?…]|$)/g, '$1').replace(/\s*(?:\u2014|\s\u2013\s)\s*/g, ', ').replace(/,\s*,/g, ',');
  // A quote opened in one sentence and closed in the next leaves dangling marks in both segments: drop them.
  const opening = (t.match(/[„“«]/g) ?? []).length;
  const closing = (t.match(/[”»]/g) ?? []).length;
  const straight = (t.match(/"/g) ?? []).length;
  if (opening !== closing || straight % 2 === 1) t = t.replace(/[„“”«»"]/g, '').trim();
  return t;
}

/** Words in capitals ("Karczmarka JORUNN", a sign that reads "TWOJA TOŻSAMOŚĆ ROZMYWA SIĘ") are read letter by letter by the voice: each such run becomes plain text with a capital first letter. Roman numerals ("III") stay. */
export function unshout(text: string, names: ReadonlySet<string> = new Set()): string {
  return text.replace(/(?<!\p{L})\p{Lu}{2,}(?:[\s,;-]+\p{Lu}{2,})*(?!\p{L})/gu, (run) => (/^[IVXLC]+$/.test(run) || (acronym(run) && !names.has(run.toLowerCase())) ? run : run.charAt(0) + run.slice(1).toLowerCase()));
}

/** Short words a shout is made of ("NIE!", "TAK", "STOP"): lowered like the rest. */
const SHOUTED_WORDS = new Set(['nie', 'tak', 'co', 'to', 'ja', 'ty', 'my', 'wy', 'on', 'ona', 'ono', 'oni', 'na', 'do', 'za', 'od', 'po', 'bo', 'jak', 'ten', 'ta', 'te', 'aż', 'już', 'hej', 'oj', 'aj', 'no', 'ale', 'lub', 'czy', 'kto', 'ile', 'tu', 'tam', 'hop', 'ha', 'ło', 'ups', 'och', 'ach', 'ech', 'ej', 'też', 'się', 'mi', 'mu', 'go', 'ją', 'je', 'ze', 'we', 'w', 'z', 'a', 'i', 'o', 'u']);

/** A lone short word in capitals that is no Polish word and no name of the story ("YUN" is Yun): an abbreviation ("lampa UV", "DNA"), which stays as written. */
function acronym(run: string): boolean {
  return /^\p{Lu}{2,3}$/u.test(run) && !SHOUTED_WORDS.has(run.toLowerCase());
}

/** Second-person pronouns the model writes with a capital, as in a letter ("ten Twój ton", "czekają na Was"): spoken lines lower them unless they open a sentence. */
const LETTER_PRONOUNS = /(?<=[\p{L}\p{N},;)]\s+)(Ty|Ci|Cię|Ciebie|Tobie|Tobą|Twój|Twoja|Twoje|Twojego|Twojej|Twojemu|Twoim|Twoją|Twoich|Twoimi|Wy|Was|Wam|Wami|Wasz|Wasza|Wasze|Waszego|Waszej|Waszemu|Waszym|Waszą|Waszych|Waszymi)(?!\p{L})/gu;
export function unletter(text: string): string {
  return text.replace(LETTER_PRONOUNS, (w) => w.toLowerCase());
}

export class NarrationStreamParser {
  private readonly aliases = new Map<string, string>();
  private readonly minLength: number;
  private readonly proper: Set<string>;
  private readonly keepTallies: boolean;
  private line = '';
  private lineSpeaker: string | null = null;
  private currentSpeaker = NARRATOR;
  private pending: NarrationSegment | null = null;
  /** The character who spoke last in this reply, and whether the narrator's line just ended with a colon that hands the word back to them ("Wzięła oddech:"). */
  private lastCharacter: string | null = null;
  private handBack = false;
  private lastText = '';
  /** Sentences already emitted from the current line: only the first one can be a stage direction. */
  private lineSentences = 0;

  constructor(options: NarrationParserOptions) {
    for (const a of NARRATOR_ALIASES) this.aliases.set(a, NARRATOR);
    for (const [label, id] of Object.entries(options.aliases)) this.aliases.set(normalizeLabel(label), id);
    this.minLength = options.minSegmentLength ?? 24;
    this.keepTallies = !!options.keepTallies;
    this.proper = new Set((options.properNouns ?? []).map((w) => w.toLowerCase()));
  }

  /** Feeds a chunk of model output. Returns segments that are complete and ready for speech. */
  push(chunk: string): NarrationSegment[] {
    const out: NarrationSegment[] = [];
    for (const ch of chunk) {
      if (ch === '\n') {
        this.finishLine(out);
      } else {
        this.line += ch;
        this.tryResolvePrefix(false);
        if (this.lineSpeaker !== null) this.emitSentences(out, false);
      }
    }
    return out;
  }

  /** Call when the stream ends. Returns everything that is left; with `cut` (the model stopped at its length limit) the unfinished last sentence is dropped. */
  end(opts: { cut?: boolean } = {}): NarrationSegment[] {
    const out: NarrationSegment[] = [];
    if (opts.cut) this.line = this.line.match(/^[\s\S]*[.!?…:]["”»)]*(?=\s|$)/u)?.[0] ?? '';
    this.finishLine(out);
    if (this.pending) {
      out.push(this.pending);
      this.pending = null;
    }
    return out;
  }

  private resolveSpeaker(label: string): string | null {
    const key = normalizeLabel(label);
    if (this.aliases.has(key)) return this.aliases.get(key)!;
    const first = key.split(' ')[0];
    if (this.aliases.has(first)) return this.aliases.get(first)!;
    return this.nearSpeaker(key);
  }

  /** A label the model misspelled ("Osmyy" for Osmy, "Mężyczna w grubym kurtorze" for the man in the thick jacket): one typo in a short name, two in a long one, word by word in a label of several words, and only when it points at a single person. */
  private nearSpeaker(key: string): string | null {
    const word = fold(key);
    if (word.includes(' ')) {
      const words = word.split(' ');
      const hits = new Set<string>();
      for (const [alias, id] of this.aliases) {
        const a = fold(alias).split(' ');
        if (a.length === words.length && a.every((w, i) => w === words[i] || nearWord(w, words[i]!)) && a.some((w, i) => w === words[i] && w.length >= 4)) hits.add(id);
      }
      return hits.size === 1 ? [...hits][0]! : null;
    }
    if (word.length < 4) return null;
    const allowed = word.length <= 6 ? 1 : 2;
    const hits = new Set<string>();
    for (const [alias, id] of this.aliases) {
      const a = fold(alias);
      if ((Math.abs(a.length - word.length) <= allowed && editDistance(a, word) <= allowed) || (!a.includes(' ') && nearWord(a, word))) hits.add(id);
    }
    return hits.size === 1 ? [...hits][0]! : null;
  }

  /** Decides who speaks this line once the prefix is visible (or once it is clear there is no prefix). */
  private tryResolvePrefix(lineComplete: boolean): void {
    if (this.lineSpeaker !== null) return;
    const m = PREFIX_RE.exec(this.line);
    // A colon that ends the text so far may still turn out to be a clock time ("O 3:" before "17"): wait for the next character.
    if (m && !lineComplete && this.line.endsWith(':')) return;
    if (m) {
      const speaker = this.resolveSpeaker(m[1]);
      if (speaker) {
        this.lineSpeaker = speaker;
        this.currentSpeaker = speaker;
        this.line = this.line.slice(m[0].length);
        return;
      }
      const label = m[1].trim();
      const words = label.split(/\s+/);
      const shouted = label.length >= 3 && label === label.toUpperCase() && label !== label.toLowerCase();
      const rest = this.line.slice(m[0].length);
      // "Windykator 1:" numbers one of a few alike.
      const titledLabel = label.length >= 3 && words.length <= 3 && /^\p{Lu}/u.test(words[0]) && words.every((w) => /^[\p{Lu}\p{N}]/u.test(w));
      // "Starzec: Możesz..." is speech; "Wtem: za oknem..." is prose. A titled label counts only before a capital, so wait for the first letter.
      if (titledLabel && !rest && !lineComplete) return;
      const titled = titledLabel && /^["„«(\u2014-]?\s*\p{Lu}/u.test(rest);
      if (shouted || titled) {
        // An unlisted extra in the speaker format ("MĘŻCZYZNA PRZY OKNIE: ...", "Starzec: ..."): their own line under their own label, not the narrator reading the label aloud.
        const name = shouted ? words.map((w, i) => (i === 0 || this.proper.has(w.toLowerCase()) ? w.charAt(0) + w.slice(1).toLowerCase() : w.toLowerCase())).join(' ') : label;
        this.lineSpeaker = `${EXTRA_SPEAKER}${name}`;
        this.currentSpeaker = this.lineSpeaker;
        this.line = rest;
        return;
      }
      // "Something: ..." in ordinary prose ("Mira mówi: ..."): the whole line is text of the current speaker.
      this.lineSpeaker = this.continuing();
      return;
    }
    // After a character's line, wait for the first full sentence: only then can it be told whether the character goes on speaking or the narrator describes them.
    const undecided = !lineComplete && ((!this.line.includes(':') && this.line.length < 40) || (this.currentSpeaker !== NARRATOR && !SENTENCE_END_RE.test(this.line)));
    if (!undecided) this.lineSpeaker = this.continuing();
  }

  /**
   * Who speaks a line without a label. The model often drops the NARRATOR label after a character's line, so such a line is the narrator's prose unless its first sentence sounds like more of the character's speech: a dialogue dash or quote, a question or exclamation, or the speaker talking of themselves ("mnie", "moją", "jestem"). A hero's line is always one, and a line naming someone of the cast ("Jorunn milczy...") is always prose.
   */
  private continuing(): string {
    if (this.currentSpeaker === NARRATOR) {
      // "Wzięła głęboki oddech:" and then a line without a label: her words again.
      if (this.handBack && this.lastCharacter) this.currentSpeaker = this.lastCharacter;
      return this.currentSpeaker;
    }
    const first = this.line.slice(0, (SENTENCE_END_RE.exec(this.line)?.index ?? this.line.length) + 1);
    const spoken = /^\s*["„«\u2014-]/u.test(this.line) || /[?!]/.test(first) || FIRST_PERSON_RE.test(first);
    if (this.currentSpeaker.startsWith('seat:') || !spoken || this.namesSomeone(first)) this.currentSpeaker = NARRATOR;
    return this.currentSpeaker;
  }

  /** Whether the text names a known speaker (any form of their name: "Ambrela" counts for "ambrel"). */
  private namesSomeone(text: string): boolean {
    const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
    for (const [alias, id] of this.aliases) {
      if (id === NARRATOR || alias.length < 4 || alias.includes(' ')) continue;
      if (words.some((w) => w.startsWith(alias) && w.length <= alias.length + 3)) return true;
    }
    return false;
  }

  private emitSentences(out: NarrationSegment[], flushAll: boolean): void {
    // A new speaker's label after a finished sentence starts a new line, as if the model had broken it there.
    if (this.lineSentences > 0 && this.labelInLine()) {
      this.flushPending(out);
      this.lineSpeaker = null;
      this.lineSentences = 0;
      this.tryResolvePrefix(flushAll);
      if (this.lineSpeaker === null) return;
    }
    for (;;) {
      const m = SENTENCE_END_RE.exec(this.line);
      if (this.splitAside(out, m?.index ?? this.line.length)) continue;
      if (!m) break;
      const end = m.index + m[1].length;
      this.emitSentence(out, this.line.slice(0, end));
      this.line = this.line.slice(end + m[2].length);
    }
    if (flushAll && this.line.trim()) {
      this.emitSentence(out, this.line);
      this.line = '';
    }
  }

  /** Whether the rest of the line opens with a speaker's label: one in capitals ("VARGA:") or a name the story knows ("Kasimir:"). */
  private labelInLine(): boolean {
    const m = INLINE_LABEL_RE.exec(this.line);
    if (!m) return false;
    const label = m[1]!.trim();
    if (label.replace(/[^\p{L}]/gu, '').length >= 3 && label === label.toUpperCase()) return true;
    const who = this.resolveSpeaker(label);
    return !!who && who !== this.lineSpeaker;
  }

  /** Sends what waits to be merged, so the next speaker starts clean. */
  private flushPending(out: NarrationSegment[]): void {
    if (!this.pending) return;
    out.push(this.pending);
    this.pending = null;
  }

  /** Emits one sentence of the line, giving a stage direction that opens a character's line, and the GM's closing question to the players, to the narrator. */
  private emitSentence(out: NarrationSegment[], sentence: string): void {
    // A character who first said something and then "Co robisz?" hands the turn on in the GM's words, not their own.
    const asksTable = this.lineSentences > 0 && this.isCharacter() && TURN_QUESTION_RE.test(sentence);
    const aside = asksTable || (this.lineSentences === 0 && this.describesSpeaker(sentence));
    this.lineSentences++;
    if (!aside) {
      this.emit(out, sentence);
      return;
    }
    const who = this.lineSpeaker;
    this.lineSpeaker = NARRATOR;
    this.emit(out, sentence);
    this.lineSpeaker = who;
  }

  private isCharacter(): boolean {
    const who = this.lineSpeaker;
    return !!who && who !== NARRATOR && !who.startsWith('seat:');
  }

  /**
   * A narrator's aside inside a character's line ("KETHRA: Kamień musi być pełny. Wzięła głęboki oddech, a jej głos stał się suchy: Jeśli..."): a sentence ending in a colon that describes the speaker instead of being spoken. It goes to the narrator; what follows stays the character's. Returns whether it split one off.
   */
  private splitAside(out: NarrationSegment[], sentenceEnd: number): boolean {
    const who = this.lineSpeaker;
    if (!who || who === NARRATOR || who.startsWith('seat:')) return false;
    const colon = this.line.search(/:\s/);
    if (colon < 0 || colon > sentenceEnd) return false;
    const aside = this.line.slice(0, colon + 1);
    if (!ASIDE_RE.test(aside) || FIRST_PERSON_RE.test(aside)) return false;
    this.lineSpeaker = NARRATOR;
    this.emit(out, aside);
    this.lineSpeaker = who;
    this.line = this.line.slice(colon + 1).trimStart();
    return true;
  }

  /**
   * The first sentence of a character's line that is a stage direction about them ("KASIMIR: Przez filtr w jego gardle przebija się świst, gdy poprawia kurtkę. Vellum przysłało mi rachunek..."): a gesture in the third person, with no word of the speaker about themselves or to anyone, and no question, exclamation or quote. It goes to the narrator; the rest of the line stays the character's.
   */
  private describesSpeaker(sentence: string): boolean {
    const who = this.lineSpeaker;
    if (!who || who === NARRATOR || who.startsWith('seat:')) return false;
    if (!/\.["”»)]*\s*$/u.test(sentence) || /[?!]/.test(sentence) || /^\s*["„«\u2014-]/u.test(sentence)) return false;
    return GESTURE_RE.test(sentence) && ABOUT_SPEAKER_RE.test(sentence) && !FIRST_PERSON_RE.test(sentence) && !SECOND_PERSON_RE.test(sentence);
  }

  private finishLine(out: NarrationSegment[]): void {
    this.tryResolvePrefix(true);
    if (this.lineSpeaker !== null) this.emitSentences(out, true);
    this.lineSentences = 0;
    if (this.lineSpeaker !== null && this.lineSpeaker !== NARRATOR && !this.lineSpeaker.startsWith('seat:')) this.lastCharacter = this.lineSpeaker;
    this.handBack = this.lineSpeaker === NARRATOR && this.lastText.endsWith(':');
    this.line = '';
    this.lineSpeaker = null;
    // A finished line of an NPC ends their utterance: do not merge it with what comes next.
    if (this.pending && this.pending.text.length >= this.minLength / 2) {
      out.push(this.pending);
      this.pending = null;
    }
  }

  private emit(out: NarrationSegment[], raw: string): void {
    const text = unletter(unshout(this.keepTallies ? cleanSpeech(raw) : dropTallies(cleanSpeech(raw)), this.proper));
    if (!text || !/[\p{L}\p{N}]/u.test(text)) return;
    this.lastText = text;
    const speaker = this.lineSpeaker ?? this.currentSpeaker;
    if (this.pending && this.pending.speaker === speaker) {
      this.pending = { speaker, text: `${this.pending.text} ${text}` };
    } else {
      if (this.pending) out.push(this.pending);
      this.pending = { speaker, text };
    }
    if (this.pending.text.length >= this.minLength) {
      out.push(this.pending);
      this.pending = null;
    }
  }
}

/** Convenience for non-streaming use and tests. */
export function parseNarration(text: string, options: NarrationParserOptions): NarrationSegment[] {
  const parser = new NarrationStreamParser(options);
  return [...parser.push(text), ...parser.end()];
}
