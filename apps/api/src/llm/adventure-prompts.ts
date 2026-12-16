import { z } from 'zod';
import type { WorldGm } from '@mythkeeper/engine';
import type { ChatMessage } from './ollama.service';

/**
 * Prompts and answer schemas for writing a new adventure from the world wiki ("Nowa przygoda"). The model is small (Gemma 12B with an 8K context), so the pack is written in short steps, each a focused JSON answer fed the lore it needs and what the steps before decided.
 */

export const adventureConceptSchema = z.object({
  title: z.string().min(3).max(70),
  tagline: z.string().min(10).max(260),
  premise: z.string().min(80).max(2200),
  /** The hidden truth: what is really going on, for the GM only. */
  truth: z.string().min(40).max(1400),
  chapterGoals: z.array(z.string().min(10).max(400)).min(3).max(3),
  /** Wiki page ids the story draws on. */
  drawsOn: z.array(z.string()).max(8),
  month: z.string(),
  day: z.number().int().min(1).max(30),
});
export type AdventureConcept = z.infer<typeof adventureConceptSchema>;

export const adventureCastSchema = z.object({
  npcs: z
    .array(
      z.object({
        given: z.string().min(2).max(30),
        family: z.string().max(40),
        stranger: z.string().min(3).max(50),
        people: z.string(),
        gender: z.enum(['female', 'male']),
        role: z.string().min(3).max(160),
        /** What this person has to do with the hidden truth and the chapters. */
        part: z.string().min(10).max(500),
      }),
    )
    .min(4)
    .max(6),
});
export type AdventureCastMember = z.infer<typeof adventureCastSchema>['npcs'][number];

export const adventureNpcSchema = z.object({
  aliases: z.array(z.string().max(50)).max(5),
  appearance: z.string().min(20).max(700),
  personality: z.string().min(20).max(600),
  humor: z.string().min(10).max(600),
  knows: z.array(z.string().min(5).max(400)).min(1).max(3),
  secrets: z.array(z.string().min(5).max(500)).min(1).max(2),
  attitude: z.number().int().min(-3).max(3),
  register: z.enum(['low', 'mid', 'high']),
  portraitPrompt: z.string().min(20).max(700),
});
export type AdventureNpcDetail = z.infer<typeof adventureNpcSchema>;

export const adventureLocationsSchema = z.object({
  locations: z
    .array(
      z.object({
        key: z.string().min(2).max(40),
        name: z.string().min(3).max(70),
        description: z.string().min(40).max(900),
        mood: z.string().min(3).max(160),
        timeOfDay: z.string().max(40),
        weather: z.string().max(80),
        features: z.array(z.string().max(80)).min(2).max(6),
        exits: z.array(z.string()).max(5),
        threats: z.array(z.string()).max(3),
        ambience: z.string(),
        music: z.string(),
        safe: z.boolean(),
        hidden: z.boolean(),
        imagePrompt: z.string().min(20).max(700),
      }),
    )
    .min(3)
    .max(5),
  start: z.string(),
});
export type AdventureLocations = z.infer<typeof adventureLocationsSchema>;

export const adventureChaptersSchema = z.object({
  chapters: z
    .array(
      z.object({
        title: z.string().min(2).max(70),
        goal: z.string().min(20).max(500),
        objective: z.string().min(10).max(120),
        beats: z.array(z.string().min(10).max(500)).min(2).max(5),
        secrets: z.array(z.string().min(10).max(700)).min(1).max(3),
      }),
    )
    .min(3)
    .max(3),
});
export type AdventureChapters = z.infer<typeof adventureChaptersSchema>;

export const adventureFramingSchema = z.object({
  description: z.string().min(40).max(800),
  opening: z.string().min(80).max(2000),
  bondQuestion: z.string().min(10).max(300),
  gmSecrets: z.array(z.string().min(20).max(900)).min(3).max(6),
  startNpcs: z.array(z.string()).min(1).max(5),
  coverPrompt: z.string().min(20).max(700),
});
export type AdventureFraming = z.infer<typeof adventureFramingSchema>;

/** Lore handed to a step: a page's title, kind and summary, and as much of its text (GM secrets included) as the step can afford. */
export interface LoreSnippet {
  id: string;
  title: string;
  summary: string;
  text: string;
}

/** What every step knows about the world and the place. */
export interface AdventureSetting {
  worldName: string;
  worldSummary: string;
  place: { name: string; regionName: string; about: string };
  /** How the world's GM writes: tone, names, what truths and places look like (world.yaml `gm`). */
  gm: Pick<WorldGm, 'tone' | 'adventureNames' | 'truth' | 'places' | 'safePlaces'>;
}

export interface CastLine {
  id: string;
  name: string;
  stranger: string;
  role: string;
  part: string;
  secrets?: string[];
}

export interface LocationLine {
  id: string;
  name: string;
  description: string;
}

/** The marker FakeLlm and the logs recognise the steps by. */
export const ADVENTURE_MARKER = 'Piszesz nową przygodę';

function system(s: AdventureSetting, step: string): ChatMessage {
  return {
    role: 'system',
    content: `Jesteś Mistrzem Gry i autorem przygód do gry fabularnej w świecie ${s.worldName}. ${ADVENTURE_MARKER} na jeden wieczór dla jednego albo dwóch graczy, krok po kroku. Teraz robisz krok: ${step}. Zwracasz wyłącznie JSON zgodny ze schematem.
Świat: ${s.worldSummary}
Miejsce akcji: ${s.place.name} (${s.place.regionName}). ${s.place.about}
${s.gm.tone}
Zasady:
- Pisz po polsku (poza polami z opisem obrazu, te po angielsku). Krótkie zdania, konkret i drobne szczegóły zamiast patosu. Pokaż, co ludzie robią, zamiast nazywać ich uczucia. Bez długich myślników.
- Trzymaj się wiedzy o świecie podanej niżej: nazwy, miejsca, ludy, obyczaje i sekrety są faktami. Dopisuj szczegóły, nie zmieniaj faktów.
${s.gm.adventureNames}
- Nazw miejsc spoza opisu świata nie zapożyczaj.`,
  };
}

function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const part = text.slice(0, max);
  const end = Math.max(part.lastIndexOf('. '), part.lastIndexOf('.\n'));
  return `${end > max * 0.6 ? part.slice(0, end + 1) : part}…`;
}

function snippet(p: LoreSnippet, max: number): string {
  const body = max > 0 && p.text ? `\n${cut(p.text, max)}` : '';
  return `### ${p.title} [${p.id}]\n${p.summary}${body}`;
}

function section(title: string, pages: LoreSnippet[], max: number): string {
  return pages.length ? `## ${title}\n${pages.map((p) => snippet(p, max)).join('\n')}` : '';
}

function conceptBlock(c: AdventureConcept, withTruth = true): string {
  return `Tytuł: ${c.title}\nZarys: ${c.premise}${withTruth ? `\nUkryta prawda (tylko dla Mistrza Gry): ${c.truth}` : ''}\nCele rozdziałów: ${c.chapterGoals.map((g, i) => `${i + 1}) ${g}`).join(' ')}`;
}

function castBlock(cast: CastLine[], withSecrets = false): string {
  return cast.map((n) => `- ${n.id}: ${n.name} („${n.stranger}”), ${n.role}. ${n.part}${withSecrets && n.secrets?.length ? ` Sekrety: ${n.secrets.join(' ')}` : ''}`).join('\n');
}

export interface ConceptLore {
  place: LoreSnippet | null;
  region: LoreSnippet | null;
  peoples: LoreSnippet[];
  factions: LoreSnippet[];
  creatures: LoreSnippet[];
}

/** Step 1: what the story is about, its hidden truth and its season. */
export function adventureConceptMessages(s: AdventureSetting, lore: ConceptLore, idea: string | null, months: { name: string; season: string }[]): ChatMessage[] {
  const user = [
    idea ? `Pomysł graczy: „${idea}”. Zbuduj przygodę wokół niego.` : 'Gracze nie podali pomysłu: zaskocz ich czymś, co wyrasta z tego miejsca.',
    'Wiedza o świecie:',
    lore.place ? `## Miejsce\n${snippet(lore.place, 2600)}` : '',
    lore.region ? `## Kraina\n${snippet(lore.region, 1000)}` : '',
    section('Ludy, które tu żyją', lore.peoples, 0),
    section('Stronnictwa, które tu działają', lore.factions, 0),
    section('Istoty tej ziemi', lore.creatures, 0),
    `Krok 1, zarys przygody. Pola:
- title: tytuł, 2–5 słów, jak „Zamieć w …” albo „Stypa w …”. Nazwę miejsca bierz tylko z wiedzy o świecie wyżej.
- tagline: jedno albo dwa krótkie zdania zachęty dla graczy, z haczykiem i nutą czarnego humoru.
- premise: 5–8 zdań dla Mistrza Gry: co to za miejsce, co się tu dzieje, kto jest w to wplątany i dlaczego bohaterowie tu trafiają. Jeśli dostają płatne zlecenie, ustal tu warunki, kwotę i walutę.
- truth: ukryta prawda w 3–5 zdaniach: co naprawdę się dzieje, kto albo co za tym stoi i dlaczego (${s.gm.truth}). Gracze odkrywają ją dopiero w trakcie.
- chapterGoals: dokładnie 3 cele rozdziałów, po jednym zdaniu, każdy z wynikiem, który widać w grze: pierwszy trop odkryty, przełom, rozwiązanie z wyborem, który kosztuje.
- drawsOn: id stron wiki (w nawiasach kwadratowych wyżej), z których przygoda korzysta.
- month i day: kiedy zaczyna się historia, tak by pora roku pasowała do opowieści. month to jedna z nazw: ${months.map((m) => `${m.name} (${m.season})`).join(', ')}; day od 1 do 30.`,
  ];
  return [system(s, 'zarys przygody'), { role: 'user', content: user.filter(Boolean).join('\n\n') }];
}

/** Step 2: who is in the story (names, peoples, roles), before anyone is written in full. */
export function adventureCastMessages(s: AdventureSetting, concept: AdventureConcept, peoples: LoreSnippet[], factions: LoreSnippet[], note?: string): ChatMessage[] {
  const user = [
    conceptBlock(concept),
    section('Ludy, z których mogą pochodzić postacie (id w nawiasach)', peoples, 0),
    section('Stronnictwa', factions, 0),
    `Krok 2, obsada: 4–6 postaci niezależnych, które bohaterowie spotkają. Pola każdej postaci:
- given: imię, family: nazwisko albo przydomek (może być puste).
- stranger: jak bohaterowie nazywają tę osobę, zanim usłyszą imię: to, co widać na pierwszy rzut oka, bez imienia i sekretów, 1–4 słowa z wielkiej litery („Karczmarka”, „Poborca”, „Chłopak w kożuchu”).
- people: id ludu z listy wyżej (ludzie przeważają, ale niech pojawi się też ktoś z innego ludu, jeśli tu żyje).
- gender: female albo male.
- role: kim jest, krótko.
- part: 1–2 zdania: co ta osoba ma wspólnego z ukrytą prawdą i z rozdziałami, czego chce i co ukrywa.
Co najmniej jedna kobieta i jeden mężczyzna, imiona na różne litery. Ktoś jest kluczem do prawdy, ktoś przeszkadza, ktoś bawi. Jeśli przygoda zaczyna się w karczmie, zajeździe albo sklepie, w obsadzie jest osoba, która je prowadzi.${note ? `\n${note}` : ''}`,
  ];
  return [system(s, 'obsada'), { role: 'user', content: user.filter(Boolean).join('\n\n') }];
}

/** Step 3, once per person: everything the GM plays them with. */
export function adventureNpcMessages(s: AdventureSetting, concept: AdventureConcept, cast: CastLine[], who: CastLine & { gender: string }, people: LoreSnippet | null): ChatMessage[] {
  const user = [
    conceptBlock(concept),
    `Obsada:\n${castBlock(cast)}`,
    people ? `Lud tej postaci: ${people.title}. ${people.summary}` : '',
    `Krok 3: rozpisz postać ${who.name} („${who.stranger}”), ${who.role} (${who.gender === 'female' ? 'kobieta' : 'mężczyzna'}). ${who.part}
Wzór tonu (inna postać, z innej przygody): humor poborcy Ambrela: „Wszystko jest kwestią formularza. Śmierć nie zwalnia z podatku od duszy, proszę pana. Najwyżej zmienia płatnika.”
Pola:
- aliases: 2–4 słowa, którymi ludzie przy stole mogą ją nazwać (imię, nazwisko, przezwisko, funkcja małą literą).
- appearance: 2 zdania wyglądu z jednym charakterystycznym rekwizytem.
- personality: 1–2 zdania: czego chce i co robi pod presją (skąpiec w pożarze liczy straty), zamiast samych przymiotników.
- humor: czym ta postać bawi, z jednym przykładowym zdaniem w jej własnym stylu, w cudzysłowie „…”.
- knows: 1–3 rzeczy, które wie i może powiedzieć bohaterom, i skąd to wie (świadek słyszał huk, ale nie zna zaklęcia).
- secrets: 1–2 fakty związane z ukrytą prawdą, które zna, ale zataja.
- attitude: nastawienie do obcych od -3 (wroga) do 3 (życzliwa).
- register: głos: low (niski), mid albo high (wysoki).
- portraitPrompt: po angielsku, opis portretu: wiek, płeć, lud, twarz, włosy, ubiór, rekwizyt, wyraz twarzy, tło. Bez imion i bez stylu malarskiego.`,
  ];
  return [system(s, `postać ${who.name}`), { role: 'user', content: user.filter(Boolean).join('\n\n') }];
}

/** Step 4: the places of the story, joined by roads, with the creatures that may attack there. */
export function adventureLocationsMessages(
  s: AdventureSetting,
  concept: AdventureConcept,
  cast: CastLine[],
  place: LoreSnippet | null,
  bestiary: { id: string; name: string; about: string }[],
  ambience: string[],
  music: string[],
): ChatMessage[] {
  const user = [
    conceptBlock(concept),
    `Obsada:\n${castBlock(cast)}`,
    place ? `## Miejsce\n${snippet(place, 1400)}` : '',
    `## Bestiariusz (id: nazwa, opis)\n${bestiary.map((b) => `- ${b.id}: ${b.name}. ${b.about}`).join('\n')}`,
    `Krok 4: 3–5 miejsc przygody (${s.gm.places}), połączonych drogami. Pola każdego miejsca:
- key: krótki identyfikator małymi literami, bez polskich znaków i spacji (izba, stajnia, latarnia).
- name: nazwa miejsca.
- description: 2–3 zdania: co widać, słychać i czuć, i którędy prowadzi droga do sąsiedniego miejsca („Z izby schody prowadzą w dół do piwnicy”).
- mood: kilka słów nastroju. timeOfDay: pora dnia. weather: pogoda.
- features: 2–6 rzeczy, które można obejrzeć albo użyć.
- exits: klucze miejsc, do których stąd prowadzi droga bezpośrednio. Zwykłe przejścia wpisz w obu miejscach.
- threats: id istot z bestiariusza, które mogą tu zaatakować; tylko z listy, puste, gdy żadna nie pasuje.
- ambience: jedno z: ${ambience.join(', ')}. music: jedno z: ${music.join(', ')}.
- safe: true tam, gdzie można bezpiecznie odpocząć (${s.gm.safePlaces}). hidden: true dla sekretnego miejsca (najwyżej jedno, nigdy pierwsze).
- imagePrompt: po angielsku, opis obrazu miejsca: co widać, światło, pogoda. Bez imion i bez stylu malarskiego.
start: klucz miejsca, w którym zaczyna się opowieść.`,
  ];
  return [system(s, 'miejsca'), { role: 'user', content: user.filter(Boolean).join('\n\n') }];
}

/** Step 5: three chapters with what happens in them and what is hidden. */
export function adventureChaptersMessages(s: AdventureSetting, concept: AdventureConcept, cast: CastLine[], locations: LocationLine[], drawsOn: LoreSnippet[]): ChatMessage[] {
  const user = [
    conceptBlock(concept),
    `Obsada:\n${castBlock(cast, true)}`,
    `Miejsca:\n${locations.map((l) => `- ${l.name}: ${cut(l.description, 200)}`).join('\n')}`,
    section('Wiedza, z której korzysta przygoda', drawsOn, 500),
    `Krok 5: dokładnie 3 rozdziały, po jednym na każdy cel. Pola:
- title: krótki tytuł rozdziału (1–3 słowa, bez numeru).
- goal: cel rozdziału w 1–2 zdaniach, jako zdarzenie, po którym poznać sukces („Kupiec odebrał skrzynię”, nie „Pomóc kupcowi”). To notatka dla Mistrza Gry i może zawierać sekrety.
- objective: ten sam cel tak, jak widzą go gracze na ekranie: jedno krótkie zdanie w trybie rozkazującym, do drugiej osoby, z czasownikiem dokonanym, bo to rzecz do zrobienia, nie czynność („Odprowadź kupca do przeprawy i odbierz zapłatę”, „Przełam zabezpieczenia”, nie „Przełamuj”), tylko z tym, co bohaterowie wiedzą na początku rozdziału, bez sekretów i bez rozwiązania zagadki.
- beats: 3–5 scen albo zdarzeń, które Mistrz Gry może wprowadzić: kto, gdzie i co robi, z imionami postaci i nazwami miejsc. Przy zapłacie podaj kwotę i walutę; obietnica zapłaty to jeszcze nie wypłata.
- secrets: 1–3 sekrety tego rozdziału: co jest prawdą i jakim tropem bohaterowie mogą do tego dojść.
Nastrój: w pierwszym rozdziale dużo humoru, groza tylko w drobiazgach; w ostatnim wybór, który kosztuje.`,
  ];
  return [system(s, 'rozdziały'), { role: 'user', content: user.filter(Boolean).join('\n\n') }];
}

/** Step 6: how the evening opens and what only the GM knows. */
export function adventureFramingMessages(s: AdventureSetting, concept: AdventureConcept, cast: CastLine[], locations: LocationLine[], start: LocationLine, chapters: AdventureChapters, date: string): ChatMessage[] {
  const user = [
    conceptBlock(concept),
    `Obsada (id: imię):\n${castBlock(cast, true)}`,
    `Miejsca: ${locations.map((l) => l.name).join(', ')}. Opowieść zaczyna się w miejscu: ${start.name}. Data: ${date}.`,
    `Rozdziały:\n${chapters.chapters.map((c, i) => `${i + 1}. ${c.title}: ${c.goal}`).join('\n')}`,
    `Krok 6, rama opowieści. Pola:
- description: 2–3 zdania opisu przygody na kartę w bibliotece, dla graczy, bez zdradzania prawdy, jak „Jednostrzał na jeden wieczór. Karczma na przełęczy, poborca, milcząca zakonnica i gość, którego nikt nie pamięta.”
- opening: polecenie dla Mistrza Gry, jak otworzyć pierwszą scenę (5–8 zdań): pokaż miejsce przez konkretny szczegół; jeśli jest gospodarz, zacznij od tego, czym jest zajęty; wprowadzaj ludzi pojedynczo i do poznania imienia nazywaj ich określeniem z cudzysłowu w obsadzie; niech postać sama się odezwie, zamiast streszczać jej słowa; nie decyduj za bohaterów; zostaw jeden drobny trop bez komentarza. Zakończ zdaniem „Potem zapytaj bohaterów, co robią.”
- bondQuestion: pytanie do graczy, co łączy ich bohaterów i po co tu są, jak „Co was łączy i po co, na litość wszystkich Ech, przechodzicie przez Fenrhaug w środku zimy?”
- gmSecrets: 3–6 akapitów tylko dla Mistrza Gry: cała prawda z imionami i id postaci, motywy ludów i stronnictw, 2–3 możliwe rozwiązania i ich cena, najlepszy moment na wielką scenę.
- startNpcs: id postaci obecnych w pierwszej scenie (z obsady), razem z gospodarzem, jeśli jest na miejscu.
- coverPrompt: po angielsku, opis okładki przygody: miejsce i jedna wymowna scena, szeroki kadr, bez imion i bez stylu malarskiego.`,
  ];
  return [system(s, 'rama opowieści'), { role: 'user', content: user.filter(Boolean).join('\n\n') }];
}
