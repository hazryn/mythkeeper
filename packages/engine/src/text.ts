/** Lower case without Polish diacritics, so "Łódź" and "lodz" compare equal. */
export function fold(text: string): string {
  return text.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length]!;
}

/** How many letters one word has that the other lacks, counted both ways: "mezyczna" and "mezczyzna" differ by one "z". */
function letterGap(a: string, b: string): number {
  const count = new Map<string, number>();
  for (const c of a) count.set(c, (count.get(c) ?? 0) + 1);
  for (const c of b) count.set(c, (count.get(c) ?? 0) - 1);
  let gap = 0;
  for (const n of count.values()) gap += Math.abs(n);
  return gap;
}

/**
 * True when two labels are the same word misspelt: one or two typos (by length), or the same letters shuffled about with at most one missing, as the model writes "Mężyczna" for "Mężczyzna". Folded, whole labels; short words must match more closely.
 */
export function nearWord(a: string, b: string): boolean {
  const x = fold(a).trim();
  const y = fold(b).trim();
  if (x === y) return true;
  if (Math.min(x.length, y.length) < 4) return false;
  const allowed = Math.max(x.length, y.length) <= 6 ? 1 : 2;
  if (Math.abs(x.length - y.length) <= allowed && editDistance(x, y) <= allowed) return true;
  return x.length >= 6 && x.slice(0, 2) === y.slice(0, 2) && Math.abs(x.length - y.length) <= 1 && letterGap(x, y) <= 1;
}

/** Rough word stems: Polish endings vary ("drzewa", "drzewach"), the first five letters mostly do not. Short words are dropped. */
function stems(text: string): Set<string> {
  return new Set(
    fold(text)
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3)
      .map((w) => w.slice(0, 5)),
  );
}

/**
 * True when a new note says what an existing one already says: one is (almost) contained in the other, or most of their words are shared. Keeps the journal from filling up with the model's rephrasings.
 */
export function nearDuplicate(text: string, existing: readonly string[]): boolean {
  const a = stems(text);
  if (!a.size) return false;
  return existing.some((other) => {
    const b = stems(other);
    if (!b.size) return false;
    let shared = 0;
    for (const w of a) if (b.has(w)) shared++;
    const smaller = Math.min(a.size, b.size);
    return (smaller >= 2 && shared / smaller >= 0.8) || shared / (a.size + b.size - shared) >= 0.6;
  });
}

function stemList(text: string): string[] {
  return fold(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2)
    .map((w) => w.slice(0, 5));
}

/**
 * True when what a phone heard is the table's own voice: most word pairs of the transcript appear, in order, in what the GM has just said. Single shared words are not enough, because players naturally repeat names and places from the narration ("Pytam Halinę o łódź").
 */
export function echoOf(heard: string, spoken: readonly string[]): boolean {
  const words = stemList(heard);
  // Short answers often echo the question by nature ("Idziemy do latarni nad zatoką?" "Idziemy do latarni nad zatoką."): judge only longer stretches.
  if (words.length < 6) return false;
  const pairs = new Set<string>();
  for (const line of spoken) {
    const w = stemList(line);
    for (let i = 0; i + 1 < w.length; i++) pairs.add(`${w[i]} ${w[i + 1]}`);
  }
  let hits = 0;
  for (let i = 0; i + 1 < words.length; i++) if (pairs.has(`${words[i]} ${words[i + 1]}`)) hits++;
  return hits / (words.length - 1) >= 0.6;
}

/** Phrases the Polish speech model invents from silence or noise: film subtitle credits and video outros it saw in training. */
const PHANTOMS = [/^[[(].*[\])]\.?$/, /^(muzyka|cisza|smiech|oklaski)\.?$/, /napisy (stworzone|wykonane|przygotowane)/, /amara\.?org/, /dziekuje za (uwage|obejrzenie|ogladanie)/, /dzieki za (uwage|obejrzenie|ogladanie)/, /subskrybuj/, /zapraszam na (kolejny|nastepny) odcinek/, /do zobaczenia w (kolejnym|nastepnym)/, /tlumaczenie i napisy/];

/** True for a transcript that is no speech at all: empty, only punctuation, or one of the recogniser's phantom phrases. */
export function phantomSpeech(text: string): boolean {
  const t = fold(text).trim();
  if (!/[a-z0-9]/.test(t)) return true;
  return PHANTOMS.some((re) => re.test(t));
}

const NAME_RE = /\p{Lu}\p{Ll}{3,}/gu;
const NAME_STEM = 4;

/** Proper names in a text (a journal line the model wants to write) that come from hidden notes and that nothing said at the table has used yet: the model knows the secret, the players do not. Names are compared by their first letters, so "Kostka" in a note and "Kostek" in the text are the same name. */
export function unrevealedNames(text: string, hidden: readonly string[], revealed: string): string[] {
  // Polish swaps k for c inside a word ("Epoka", "w Epoce"), so both count as one letter here.
  const stem = (w: string) => fold(w).replace(/c/g, 'k').slice(0, NAME_STEM);
  // In the notes only words capitalised inside a sentence count: the first word of a sentence or a quote ("Jest", "Ktoś") is no name.
  const secret = new Set(hidden.flatMap((h) => h.split(/(?<=[.!?…])\s+|[„"]/).flatMap((part) => [...part.matchAll(NAME_RE)].filter((m) => m.index !== part.search(/\S/)).map((m) => stem(m[0])))));
  const known = fold(revealed).split(/[^a-z0-9]+/).filter(Boolean);
  return [...new Set([...text.matchAll(NAME_RE)].map((m) => m[0]))].filter((w) => secret.has(stem(w)) && !known.some((k) => k.replace(/c/g, 'k').startsWith(stem(w))));
}


/** Gestures and feelings a small model reaches for again and again, as the narration words them. */
const TICS: { label: string; re: RegExp }[] = [
  { label: 'drżenie (drżące dłonie, drżący głos)', re: /drż/iu },
  { label: 'gwałtowne ruchy („gwałtownie odwraca”, „gwałtownie wstaje”)', re: /gwałtown/iu },
  { label: 'desperacka nadzieja', re: /desperack/iu },
  { label: 'lodowate, zimne jak lód dłonie i palce', re: /lodowat|zimn\p{L}*\s+jak\s+lód/iu },
  { label: 'błagalny wzrok', re: /błaga/iu },
  { label: 'mrużenie oczu', re: /mruż/iu },
  { label: 'zaciskanie dłoni i palców', re: /zacisk|zaciśn/iu },
  { label: 'przerażenie', re: /przeraż/iu },
  { label: 'łzy', re: /(?<!\p{L})łz/iu },
  { label: 'wstrzymany oddech', re: /wstrzym\p{L}*\s+oddech/iu },
];

/** Stock gestures and feelings the narration has used in at least `min` of these lines, the most used first, with how many lines had them. */
export function overusedTics(lines: readonly string[], min = 3): { label: string; lines: number }[] {
  return TICS.map((t) => ({ label: t.label, lines: lines.filter((l) => t.re.test(l)).length }))
    .filter((t) => t.lines >= min)
    .sort((a, b) => b.lines - a.lines);
}

/** Verbs a player uses to tell what their hero says ("mówię mu, że…", "pytam ich o imiona"), folded; the hero's own words spoken straight ("Ile za wodę?") or thoughts and looks ("zastanawiam się", "patrzę") have none. */
const SPEECH_VERB = /(?<!\p{L})(?:mowie|mowi|powiem|odpowiadam|odpowiada|odpowiem|pytam|pyta|zapytam|spytam|dopytuje|dziekuje|witam sie|pozdrawiam|zegnam sie|opowiadam|opowiem|tlumacze|wyjasniam|krzycze|wolam|zawolam|szepcze|przekonuje|proponuje|obiecuje|zagaduje|zwracam sie|przedstawiam sie|informuje|ostrzegam|namawiam|zapewniam|odzywam sie)(?!\p{L})/u;

/** Did the player tell what their hero says, rather than say it themselves? Only then the GM puts those words in the hero's mouth, read in the hero's voice: words the player spoke straight have been heard already, and a thought or a look is not said at all. */
export function reportsSpeech(said: string): boolean {
  return SPEECH_VERB.test(fold(said));
}

/** A hero's line that only says again what the player just said (most of its words are the player's): the table would hear the same thing twice. */
export function echoes(line: string, said: string): boolean {
  const words = (x: string) => fold(x).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const theirs = new Set(words(said));
  const mine = words(line);
  return mine.length > 0 && mine.filter((w) => theirs.has(w)).length / mine.length >= 0.8;
}

/** Words that open a short answer but are no one's name ("Nieważne.", "Wystarczy."). */
const NOT_NAMES = new Set(['nie', 'tak', 'nikt', 'nic', 'co', 'czego', 'kto', 'dobrze', 'zgoda', 'wystarczy', 'niewazne', 'pozniej', 'spokojnie', 'jasne', 'oczywiscie', 'moze', 'prosze', 'dosc', 'cisza', 'milcz', 'idz', 'wsiadaj', 'wsiadajcie', 'jedziemy', 'ruszamy', 'dzieki', 'dziekuje', 'witaj', 'witajcie', 'zegnaj', 'hej', 'ech', 'hm', 'hmm', 'ano', 'pewnie', 'zaraz', 'teraz', 'tutaj', 'tam', 'wiem', 'wiesz', 'patrz', 'sluchaj', 'chodz', 'chodzcie', 'mowilem', 'powiedzialem']);

/** The name a person gives in their own line: "Nazywam się Jaromir", "Mów mi Kostek", or, right after the hero asked for it, a bare answer like "Jaromir z Zakrzynia." Null when the line gives no name. */
export function selfName(line: string, asked: boolean): string | null {
  const told = /(?:nazywam\s+się|na\s+imię\s+mi|mam\s+na\s+imię|mów(?:cie)?\s+(?:mi|na\s+mnie)|wołają\s+(?:mnie|na\s+mnie)|zwą\s+mnie|jestem)\s+(\p{Lu}\p{Ll}{2,})/u.exec(line.replace(/(^|[.!?…]\s+)(\p{Lu})/gu, (_, a: string, c: string) => a + c.toLowerCase()));
  if (told && !NOT_NAMES.has(fold(told[1]!))) return told[1]!;
  if (!asked) return null;
  const first = line.trim().split(/(?<=[.!?…])\s+/u)[0]!;
  const bare = /^(\p{Lu}\p{Ll}{2,})(?:\s+(?:z|ze|syn|córka)\s+\p{Lu}\p{Ll}+)?\s*[.!…]?$/u.exec(first);
  return bare && !NOT_NAMES.has(fold(bare[1]!)) ? bare[1]! : null;
}

/** Did the hero ask someone's name ("Jak masz na imię?", "Kim jesteś?")? */
export function asksName(said: string): boolean {
  return /imi[eę]|nazywasz|nazywacie|kim\s+jeste|jak\s+(?:cię|was|ciebie)\s+(?:zwą|wołają)/iu.test(said);
}
