import { fold } from './text';

/** What the table has heard of one person's name. */
export interface KnownName {
  given: boolean;
  family: boolean;
}

export interface NamedPerson {
  id: string;
  name: string;
  stranger?: string;
  given?: string;
  family?: string;
  /** The name is the story's riddle (the boy nobody remembers): said in narration it tells nobody whose it is, so it counts only in their own line or a hero's. */
  nameIsMystery?: boolean;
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
    const now = { given: was.given || (!!p.given && saysName(text, p.given)), family: was.family || (!!p.family && saysName(text, p.family)) };
    if (now.given !== was.given || now.family !== was.family) out[p.id] = now;
  }
  return out;
}

/** The name for the screens, in two lines: the first name (or the stranger label while nobody has said it) and the surname once heard. */
export function nameLines(p: NamedPerson, known: KnownName | undefined): [string, string | null] {
  if (!p.stranger) return [p.name, null];
  const first = known?.given && p.given ? p.given : p.stranger;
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
