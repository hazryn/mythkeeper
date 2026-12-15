import { fold } from './text';

/** What the table has heard of one person's name. */
export interface KnownName {
  given: boolean;
  family: boolean;
  /** The person gave the nickname from their name ("Odessa „Dess” Marlowe" said "jestem Dess"): the first name counts as heard, and the screens show the nickname. */
  nick?: boolean;
}

/** The nickname written in quotes inside a full name ("Odessa „Dess” Marlowe" -> "Dess"), if any. */
export function nickname(p: Pick<NamedPerson, 'name'>): string | null {
  return /[„"]([^”"]+)[”"]/u.exec(p.name)?.[1]?.trim() || null;
}

export interface NamedPerson {
  id: string;
  name: string;
  stranger?: string;
  given?: string;
  family?: string;
  /** The name is the story's riddle (the boy nobody remembers): said in narration it tells nobody whose it is, so it counts only in their own line or a hero's. */
  nameIsMystery?: boolean;
  /** Other ways the table calls them; the lower-case ones are role words ("karczmarka", "handlarz"). */
  aliases?: readonly string[];
}

/** Polish endings run at most three letters past the stem ("Jagn|ę", "Kostk|owi", "Ambroż|ego"). */
const MAX_ENDING = 3;

/** Stems a name is recognised by in any case: the name less its last letter, and for a mobile e ("Kostek", "Szczygieł") also the form without it ("Kostk", "Szczygł", the "ie" goes too). */
function stems(word: string): string[] {
  const w = fold(word);
  const out = [w.length <= 3 ? w : w.slice(0, -1)];
  const mobile = /^(.*?)i?e([kcl])$/.exec(w);
  if (mobile) out.push(`${mobile[1]}${mobile[2]}`);
  return out;
}

/** True when one word is a form of this name ("Kostka" of "Kostek"). */
function isForm(word: string, name: string): boolean {
  const w = fold(word);
  return stems(name).some((f) => w.startsWith(f) && w.length - f.length <= MAX_ENDING);
}

/** Stems of the words a person's role is told by ("Karczmarka", "handlarz relikwii", "kurierka"): the word less its ending, at least four letters. */
function roleStems(p: NamedPerson): string[] {
  const roles = [p.stranger ?? '', ...(p.aliases ?? []).filter((a) => /^\p{Ll}/u.test(a))];
  return roles
    .flatMap((r) => fold(r).match(/\p{L}+/gu) ?? [])
    .filter((w) => w.length >= 5)
    .map((w) => w.slice(0, Math.max(4, w.length - 2)));
}

/**
 * Takes out of the narrator's words the names the table has not heard yet: the model writes "Kethra Vethak spogląda" or "karczmarka Jorunn" before the person ever introduced herself. A name right after a word of the person's role goes ("karczmarka Jorunn" becomes "karczmarka", "handlarza Ssavrina" becomes "handlarza"); a name in the nominative alone becomes the stranger label ("Kethra Vethak spogląda" becomes "Krasnoludzka kurierka spogląda"). Other declined forms stay, as there is no telling their case.
 */
export function maskUnheard(text: string, people: readonly NamedPerson[], known: Readonly<Record<string, KnownName>>): string {
  let out = text;
  for (const p of people) {
    if (!p.stranger) continue;
    const k = known[p.id];
    const hidden = [p.given && !k?.given ? p.given : null, p.family && !k?.family ? p.family : null].filter((x): x is string => !!x);
    if (!hidden.length) continue;
    const parts = [p.given, p.family].filter((x): x is string => !!x);
    const roles = roleStems(p);
    const words = [...out.matchAll(/\p{L}+/gu)].map((m) => ({ word: m[0], at: m.index!, end: m.index! + m[0].length }));
    // Runs of name words ("Kethra Vethak", "Jorunn"), right to left so the indices hold while the text changes.
    for (let i = words.length - 1; i >= 0; i--) {
      if (!/^\p{Lu}/u.test(words[i]!.word) || !parts.some((n) => isForm(words[i]!.word, n))) continue;
      let start = i;
      while (start > 0 && /^\p{Lu}/u.test(words[start - 1]!.word) && parts.some((n) => isForm(words[start - 1]!.word, n)) && /^\s+$/.test(out.slice(words[start - 1]!.end, words[start]!.at))) start--;
      const run = words.slice(start, i + 1);
      i = start;
      if (!run.some((w) => hidden.some((h) => isForm(w.word, h)))) continue;
      const before = start > 0 ? words[start - 1]! : null;
      const joined = before && /^\s+$/.test(out.slice(before.end, run[0]!.at));
      const from = run[0]!.at;
      const to = run.at(-1)!.end;
      if (joined && roles.some((r) => fold(before.word).startsWith(r))) {
        out = out.slice(0, before.end) + out.slice(to);
        continue;
      }
      // Only the bare name: a run with a known part keeps it ("Kethra" when only the surname is unheard).
      const keep = run.filter((w) => !hidden.some((h) => isForm(w.word, h)));
      if (keep.length) {
        out = out.slice(0, from) + keep.map((w) => w.word).join(' ') + out.slice(to);
        continue;
      }
      if (!run.every((w) => parts.some((n) => fold(w.word) === fold(n)))) continue;
      const opens = /(^|[.!?…:]\s*["„«]?\s*)$/u.test(out.slice(0, from));
      const label = opens ? p.stranger.charAt(0).toUpperCase() + p.stranger.slice(1) : p.stranger.charAt(0).toLowerCase() + p.stranger.slice(1);
      out = out.slice(0, from) + label + out.slice(to);
    }
  }
  return out;
}

/** True when a capitalised word of the text is a form of this name ("Kostka", "Jagnę"). */
export function saysName(text: string, name: string): boolean {
  const forms = stems(name);
  for (const m of text.matchAll(/\p{Lu}\p{Ll}+/gu)) {
    const w = fold(m[0]);
    if (forms.some((f) => w.startsWith(f) && w.length - f.length <= MAX_ENDING)) return true;
  }
  return false;
}

/** The parts of each name this text lets the table hear for the first time. Only people with a stranger label are tracked; the others are known from the start. */
export function heardNames(people: readonly NamedPerson[], known: Readonly<Record<string, KnownName>>, text: string, speaker?: string): Record<string, KnownName> {
  const out: Record<string, KnownName> = {};
  for (const p of people) {
    if (!p.stranger) continue;
    if (p.nameIsMystery && speaker !== p.id && !speaker?.startsWith('seat:')) continue;
    const was = known[p.id] ?? { given: false, family: false };
    const nick = nickname(p);
    const nickHeard = !!was.nick || (!!nick && saysName(text, nick));
    const now: KnownName = { given: was.given || nickHeard || (!!p.given && saysName(text, p.given)), family: was.family || (!!p.family && saysName(text, p.family)) };
    if (nickHeard) now.nick = true;
    if (now.given !== was.given || now.family !== was.family || !!now.nick !== !!was.nick) out[p.id] = now;
  }
  return out;
}

/** The name for the screens, in two lines: the first name (or the stranger label while nobody has said it) and the surname once heard. */
export function nameLines(p: NamedPerson, known: KnownName | undefined): [string, string | null] {
  if (!p.stranger) return [p.name, null];
  const nick = known?.nick ? nickname(p) : null;
  const first = known?.given && p.given ? (nick ?? p.given) : p.stranger;
  return [first, known?.family && p.family ? p.family : null];
}

/** The same name in one line, for subtitles and lists. */
export function nameLabel(p: NamedPerson, known: KnownName | undefined): string {
  return nameLines(p, known).filter(Boolean).join(' ');
}

/** Parts of the true name the table has not heard yet, to keep them out of the journal and the GM's narration. */
export function unheardNames(p: NamedPerson, known: KnownName | undefined): string[] {
  if (!p.stranger) return [];
  return [...(p.given && !known?.given ? [p.given] : []), ...(p.family && !known?.family ? [p.family] : [])];
}

const ROLE_STOP = new Set(['w', 'we', 'z', 'ze', 'od', 'do', 'na', 'u', 'spod', 'zza', 'dla', 'przy', 'który', 'która', 'które', 'o']);

/** Adjectives that open a role ("Królewski poborca", "Milcząca zakonnica"): the caption keeps the noun. */
const ADJECTIVE_END = /(ski|cki|dzki|ska|cka|ny|na|wy|wa|ty|ta|ący|ąca|ony|ona|ały|ała|my|ma|szy|sza|ry|ra|ni|ki)$/i;
/** A role cut to a caption under a portrait, so the table remembers who is who: "Karczmarka w Dun Morvah, z ludu Fenrów" -> "Karczmarka", "Królewski poborca podatku od dusz" -> "Poborca". One word: the noun of the first clause, opening adjectives dropped. */
export function roleCaption(role: string): string {
  const words = role.split(/[,;:.(]/)[0]!.trim().split(/\s+/).filter(Boolean);
  const cut = words.findIndex((w, i) => i > 0 && ROLE_STOP.has(w.toLowerCase()));
  const clause = cut > 0 ? words.slice(0, cut) : words;
  let start = 0;
  while (start < clause.length - 1 && ADJECTIVE_END.test(clause[start]!)) start++;
  const kept = clause[start] ?? '';
  return kept ? kept[0]!.toUpperCase() + kept.slice(1) : '';
}
