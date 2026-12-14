/** Lower case without Polish diacritics, so "Łódź" and "lodz" compare equal. */
export function fold(text: string): string {
  return text.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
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
