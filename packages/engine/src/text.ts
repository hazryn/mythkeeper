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

/** Joining words that say nothing of what a goal is about. */
const GOAL_STOP = new Set(['oraz', 'przed', 'przez', 'zanim', 'ktory', 'ktora', 'ktore', 'zeby', 'tego', 'jego', 'albo', 'takze', 'jeszcze', 'potem']);

/** "Ominąć węzeł wentylacyjny, aby dotrzeć do szczeliny na piąty pokład": a goal whose purpose is a goal already open is a step on the way to it, not a goal of its own. */
export function stepToward(text: string, open: readonly string[]): boolean {
  const purpose = text.match(/(?<!\p{L})(?:aby|żeby|by)(?!\p{L})(.+)$/iu)?.[1];
  if (!purpose) return false;
  const content = (t: string) => new Set(stemList(t).filter((w) => w.length >= 4 && !GOAL_STOP.has(w)));
  const a = content(purpose);
  return open.some((other) => {
    const b = content(other);
    let shared = 0;
    for (const w of a) if (b.has(w)) shared++;
    return shared >= 2 && shared / Math.min(a.size, b.size) >= 0.5;
  });
}

/** Whether a new wording of the main goal is still about the same thing: it shares a word of substance with the old one ("Dostarcz jednostkę do magazynu przy nabrzeżu 4" for "Dostarcz jednostkę priorytetową do doków"), so a goal made more exact replaces it, and one about something else does not. */
export function sameAim(text: string, old: string): boolean {
  const content = (t: string) => new Set(stemList(t).filter((w) => w.length >= 4 && !GOAL_STOP.has(w)));
  const b = content(old);
  return [...content(text)].some((w) => b.has(w));
}

/**
 * True when a new goal is one the heroes already have, said again with a qualifier: "Zdecydować los Ilse oraz dowodu przed przyjściem Czyścicieli" is "Poznać całą prawdę od Babci i zdecydować los Ilse oraz dowodu". Looser than nearDuplicate: three of the shorter goal's words that carry meaning, and most of them.
 */
export function sameGoal(text: string, existing: readonly string[]): boolean {
  if (nearDuplicate(text, existing)) return true;
  const content = (t: string) => new Set(stemList(t).filter((w) => w.length >= 4 && !GOAL_STOP.has(w)));
  const a = content(text);
  return existing.some((other) => {
    const b = content(other);
    let shared = 0;
    for (const w of a) if (b.has(w)) shared++;
    // Five shared word starts are one fact retold even when the rest is reworded ("Windykatorzy zgodzili się na układ: oddają Babcię…" after "Czyściciele zaakceptowali propozycję…: oddanie Babci…").
    const part = shared / Math.min(a.size, b.size);
    return (shared >= 3 && part >= 0.6) || (shared >= 5 && part >= 0.5);
  });
}

/** "Pobrać nośnik danych z terminala" while "Odzyskaj nośnik danych…" and "Zabezpieczyć dane z terminala…" are open: a new goal whose every word but its verb already stands in the open goals (two words at least) is those goals again, cut differently. */
export function restatesOpen(text: string, open: readonly string[]): boolean {
  const content = (t: string) => stemList(t).filter((w) => w.length >= 4 && !GOAL_STOP.has(w));
  const [, ...rest] = content(text);
  if (rest.length < 2) return false;
  const known = new Set(open.flatMap(content));
  return rest.every((w) => known.has(w));
}

/** The player turns a matter down ("nie będę z wami szedł", "odmawiam", "beze mnie"). */
const TURNS_DOWN = /(?<![a-z])(?:odmawiam|odmawiamy|nie ma mowy|beze mnie|nie interesuje mnie|spadaj|spierdalaj|odpuszczam|nie (?:ide|pojde|pomoge|zrobie|wchodze|biore)|nie bede(?: [a-z]+){0,3} (?:szedl|szla|isc|pomagal|pomagala|pomagac|robil|robila|robic|wchodzil|wchodzic))(?![a-z])/;
/** The player takes a matter on: says yes to it ("dobra, pomogę wam", "biorę to", "umowa"). */
const TAKES_ON = /(?<![a-z])(?:zgoda|zgadzam sie|umowa|wchodze w to|biore to|biore zlecenie|przyjmuje|pomoge|pomozemy|zrobie to|zrobimy to|zajme sie|mozesz na mnie liczyc|mozecie na mnie liczyc|dobra,? (?:zrobie|pomoge|biore|wchodze|idziemy|ide))(?![a-z])/;
/** The player's own aim in their words: "muszę zdobyć kasę", "idę do doków", "chcę znaleźć Kwita". Asking about it ("pytam, ile im potrzeba") is not taking it on. */
const MEANS_TO = /(?<![a-z])(?:chce|chcemy|musze|musimy|zamierzam|zamierzamy|sprobuje|sprobujemy|planuje|zdobede|znajde|dostarcze|ide|pojde|idziemy|ruszam|ruszamy|szukam|szukamy)(?![a-z])/;

/** The player turns something down in these words ("nie będę z wami szedł", "odmawiam"). */
export function turnsDown(said: string): boolean {
  return TURNS_DOWN.test(fold(said));
}

/** A goal that is a favour to someone else ("Pomóc mężczyznom w przejęciu kontenera", "Pomóc Ines i Mayi zdobyć środki"): an offer, the heroes' only once the player says yes. */
export function favourGoal(goal: string): boolean {
  return /^(?:pomoc|pomoz|wesprz|wspom|wspier|ochroni|chronic|eskort|przysluz)/.test(fold(goal).trim()) || /(?<![a-z])dla (?!siebie|nas|mnie)[a-z]+/.test(fold(goal));
}

/** The narrator gives the heroes their next task in its own words ("Głównym zadaniem jest teraz zanieść kamień…", "musisz dotrzeć…"), unlike a person's need ("Potrzebujemy dwudziestu tysięcy"). */
export function heroTask(evidence: string): boolean {
  return /(?<![a-z])(?:twoim|twoje|twoja|waszym|wasze|wasza|musisz|musicie|glownym zadaniem|zadaniem jest|masz teraz|macie teraz)(?![a-z])/.test(fold(evidence));
}

/**
 * Whether the player took up a goal the story offered in this exchange: said yes to it, or said they mean to do it in words of the goal. The women's "potrzebujemy dwudziestu tysięcy" after the player only asked how much they need became the hero's main goal, and the men's job the player turned down stayed open (16.12.2026): a goal is the heroes' only when the player makes it theirs.
 */
export function takesUp(goal: string, said: string): boolean {
  const s = fold(said);
  if (TURNS_DOWN.test(s)) return false;
  return TAKES_ON.test(s) || (MEANS_TO.test(s) && sameAim(goal, said));
}

/** Verbs of a quick errand, done in the scene ("kupić", "zapytać", "zamówić"): a goal they open is the next step, not a matter to carry. */
const ERRAND = /^(?:kupi|zamow|zapyt|spyta|popros|zjes|wypi|napi|zaplac|otrzym|podac|poda)/;

/** "Kupić kawę dla Dess i dowiedzieć się, kto jeździł windą" while the player says "Kupuję dwie kawy, jedną dla Dess": a goal that opens with an errand verb and names what the player is doing right now is that very action, not a goal. */
export function errandOfNow(goal: string, said: string): boolean {
  const words = stemList(goal);
  if (!words.length || !ERRAND.test(words[0]!)) return false;
  const objects = words.slice(1).filter((w) => w.length >= 4 && !GOAL_STOP.has(w));
  const now = stemList(said).filter((w) => w.length >= 4);
  // Short words differ by their ending only ("kawę", "kawy"): they count by all letters but the last.
  const same = (a: string, b: string) => a.slice(0, Math.min(a.length, b.length) - 1) === b.slice(0, Math.min(a.length, b.length) - 1);
  return objects.length > 0 && objects.some((w) => now.some((x) => same(w, x)));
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
  { label: 'ktoś tylko stoi obok i obserwuje („stoi obok Kilona, obserwując”)', re: /obserwując|(?<!\p{L})(?:stoi|stoją)\s+(?:obok|blisko|z\s+boku)/iu },
  { label: 'lekki uśmiech', re: /lekki\p{L}*\s+uśmiech/iu },
];

/** Stock gestures and feelings the narration has used in at least `min` of these lines, the most used first, with how many lines had them. */
export function overusedTics(lines: readonly string[], min = 3): { label: string; lines: number }[] {
  return TICS.map((t) => ({ label: t.label, lines: lines.filter((l) => t.re.test(l)).length }))
    .filter((t) => t.lines >= min)
    .sort((a, b) => b.lines - a.lines);
}

/** A threat the narration words as a pose or a countdown: a weapon raised, "ostatnia szansa", "masz trzy sekundy", "albo wyjdziesz". */
const THREAT = /(?:unosi|podnosi|uniesion|wznosi|wymachuje|ściska|zaciska)\p{L}*[^.]{0,40}(?:młot|broń|pałk|nóż|noż|pistolet|kij|łom|pięś)|(?:młot|broń|pistolet)\p{L}*[^.]{0,30}(?:w gotowości|nad głow|uniesion)|ostatni\p{L}*\s+(?:szans|ostrzeż)|masz\s+(?:\p{L}+|\d+)\s+sekund|albo\s+(?:wyjdziesz|wynoś|spierdalaj|zniknij)|zanim\s+cię\s+(?:rozbij|zabij|złoż|wyrzuc)/iu;

/** Someone in the scene has threatened again and again and nothing came of it: the barman raised his hammer turn after turn for two hours of game time (16.12.2026). `lines` are the narration's latest lines, any order; true when at least `min` of them threaten. */
export function stalledThreat(lines: readonly string[], min = 3): boolean {
  return lines.filter((l) => THREAT.test(l)).length >= min;
}

/** Verbs a player uses to tell what their hero says ("mówię mu, że…", "pytam ich o imiona", "czytam ostatnią stronę na głos"), folded; the hero's own words spoken straight ("Ile za wodę?") or thoughts and looks ("zastanawiam się", "patrzę") have none. */
const SPEECH_VERB = /(?<!\p{L})(?:mowie|mowi|powiem|odpowiadam|odpowiada|odpowiem|pytam|pyta|zapytam|spytam|dopytuje|dziekuje|witam sie|pozdrawiam|zegnam sie|opowiadam|opowiem|tlumacze|wyjasniam|krzycze|wolam|zawolam|szepcze|przekonuje|proponuje|obiecuje|zagaduje|zwracam sie|przedstawiam sie|informuje|ostrzegam|namawiam|zapewniam|odzywam sie|czytam na glos|czytam glosno|odczytuje|recytuje|deklamuje|spiewam|zaspiewam|nucie|wyrecytuje|przeczytam na glos|przeczytam glosno|czytam (?:\p{L}+ ){0,4}na glos)(?!\p{L})/u;

/** Did the player tell what their hero says, rather than say it themselves? Only then the GM puts those words in the hero's mouth, read in the hero's voice: words the player spoke straight have been heard already, and a thought or a look is not said at all. */
export function reportsSpeech(said: string): boolean {
  return SPEECH_VERB.test(fold(said));
}

/** A hero's line that only says again what the player just said (most of its words are the player's): the table would hear the same thing twice. Only words that carry meaning count: "Pospiesz się z tym pobieraniem" puts the player's "mówię mu, żeby się pospieszył z tym pobieraniem" in the hero's mouth, and "się" and "z" say nothing of that. */
export function echoes(line: string, said: string): boolean {
  const words = (x: string) => fold(x).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && w !== 'sie');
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

/** Did the hero ask someone's name ("Jak masz na imię?", "Kim jesteś?", "pytam je o imiona", "Przedstaw się")? */
export function asksName(said: string): boolean {
  return /imi[eęo]|imion|nazywasz|nazywacie|kim\s+jeste|przedstaw|jak\s+(?:cię|was|ciebie)\s+(?:zwą|wołają)/iu.test(said);
}

/** Words the small model cuts short or misspells, as it writes them, with the right form: "kombinez" and "kombinezie" for a jumpsuit (kombinezon), "noż" for a knife. */
const CUT_WORDS: Record<string, string> = { kombinez: 'kombinezon', kombinezie: 'kombinezonie', kombinezu: 'kombinezonu', kombinezem: 'kombinezonem', noż: 'nóż' };

/** Slips of the small model's Polish that no reader wants to hear, mended before a line is shown and read: a plural order with its ending doubled ("bierzciecie", "skręcajciecie" for "bierzcie", "skręcajcie") and words cut short ("w brudnym kombinezie"). Only forms that are never right are touched. */
export function mendWords(text: string): string {
  return text
    .replace(/(?<!\p{L})(\p{L}{2,}cie)cie(?!\p{L})/gu, '$1')
    // "Na trzydziestym siódmymym piętrze": an ending said twice.
    .replace(/(?<!\p{L})(\p{L}{2,}ym)ym(?!\p{L})/gu, '$1')
    // "Trzy tysiąc osiemset" and "pięć tysiące": thousands agree with the count before them (2–4 tysiące, from 5 tysięcy), the same for millions.
    .replace(/(?<!\p{L})(dwa|trzy|cztery|dwadzieścia (?:dwa|trzy|cztery)|trzydzieści (?:dwa|trzy|cztery)) (tysiąc|tysiące|tysięcy|milion|miliony|milionów)(?!\p{L})/giu, (_, n: string, w: string) => `${n} ${/^tysi/i.test(w) ? 'tysiące' : 'miliony'}`)
    .replace(/(?<!\p{L})(pięć|sześć|siedem|osiem|dziewięć|dziesięć|kilka|\p{L}+naście|trzydzieści|czterdzieści|\p{L}+dziesiąt|sto|dwieście|trzysta|czterysta|\p{L}+set) (tysiąc|tysiące|tysięcy|milion|miliony|milionów)(?!\p{L})/giu, (_, n: string, w: string) => `${n} ${/^tysi/i.test(w) ? 'tysięcy' : 'milionów'}`)
    .replace(/(?<!\p{L})\p{L}+(?!\p{L})/gu, (w) => {
      const right = CUT_WORDS[w.toLowerCase()];
      return right ? (w[0] === w[0]!.toUpperCase() ? right[0]!.toUpperCase() + right.slice(1) : right) : w;
    });
}

/** The pack's bond question asks a new party what binds them ("Co was łączy i dlaczego…"). Heroes who come back together from the last story know that already: the question keeps only its why and names the story they share. */
export function sequelBondQuestion(question: string, legacy: readonly { title: string; heroes?: string[] }[], heroes: readonly string[]): string {
  const last = legacy.at(-1);
  if (!last || heroes.length < 2 || !heroes.every((h) => last.heroes?.includes(h))) return question;
  const rest = question.replace(/^\s*co (was|ich) (łączy|połączyło|sprowadza)[^?]*?,? i (?=\p{L})/iu, '');
  const why = rest === question ? question : rest.charAt(0).toLocaleUpperCase('pl') + rest.slice(1);
  return `Znacie się z przygody „${last.title}”. ${why}`;
}

/** Words that open a new clause after a comma: conjunctions, relative words and adverbial participles ("upewniając", "trzymając"). */
const CLAUSE_START = /^(?:a|ale|lecz|i|oraz|albo|lub|bo|więc|gdy|kiedy|jak|jakby|jakoby|że|żeby|aby|by|choć|chociaż|podczas|zanim|aż|ponieważ|gdzie|dokąd|skąd|co|czym|czego|kto|któr\p{L}*|dopóki|zaś|potem|wtedy|nim|(?:nie\s+)?\p{L}+ąc)(?!\p{L})/iu;

/** The first line of an answer is the one the table waits for: a clone voice takes about 1.3 s plus 25 ms a letter, so a long first sentence is voiced in two parts cut at a comma or a semicolon, and the first words come seconds sooner. The cut needs a clause of `head` letters before it and `tail` after it, and is never made inside a quote. */
export function voicedParts(text: string, opts: { min?: number; head?: number; tail?: number } = {}): string[] {
  const { min = 80, head = 30, tail = 30 } = opts;
  if (text.length < min) return [text];
  for (const m of text.matchAll(/[,;]\s+/g)) {
    const at = m.index! + 1;
    if (at < head) continue;
    if (text.length - at < tail) break;
    const before = text.slice(0, at);
    const opened = (before.match(/[„«]/g) ?? []).length - (before.match(/[”“»]/g) ?? []).length;
    if (opened > 0 || (before.match(/"/g) ?? []).length % 2) break;
    // A comma cuts where a new clause begins ("…, a jego palce", "…, upewniając się", "…, który"), never between words of one phrase ("w ciężkie, metalowe drzwi").
    if (m[0].startsWith(',') && !CLAUSE_START.test(text.slice(at).trimStart())) continue;
    return [before, text.slice(at).trimStart()];
  }
  return [text];
}

/** Lines as stored, in the order they were said, with a line voiced in two parts (see `voicedParts`) whole again: the part that ends at a comma or a semicolon and the next line of the same speaker in the same turn. */
export function joinVoiced<T extends { turnId: string; speaker: string; text: string }>(rows: readonly T[]): T[] {
  const out: T[] = [];
  for (const row of rows) {
    const last = out.at(-1);
    if (last && last.turnId === row.turnId && last.speaker === row.speaker && /[,;]$/.test(last.text)) out[out.length - 1] = { ...last, text: `${last.text} ${row.text}` };
    else out.push(row);
  }
  return out;
}
