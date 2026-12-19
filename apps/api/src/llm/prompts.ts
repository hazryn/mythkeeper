import { purse, itemStack, bondOf, bondText, fold, mentions, heroTitle, type NpcBonds, type NpcBio, carriedElixirs, knownSpells, reportsSpeech, heroCondition, nameLabel, unheardNames, personOfFoe, woundLabel, type Reaction, type CharacterSheet, type KnownName, type CheckResult, type CreatorDraftView, type CreatorStage, type Encounter, type Enemy, type Interpretation, type LegacyEntry, type Npc, type Location, type Ruleset, type Tone, type PlaceEvent, type GameDate, type Journey, type Speech, type World } from '@mythkeeper/engine';
import type { PackBundle } from '../content/content.service';
import type { ChatMessage } from './ollama.service';

/** Everything the Context Builder needs, already loaded. Kept plain so prompts are pure functions and easy to test. */
export interface GameContext {
  bundle: PackBundle;
  tone: Tone;
  chapterId: string | null;
  location: Location | null;
  npcsPresent: Npc[];
  /** Ids of those present who travel with the heroes. */
  companions: string[];
  npcAttitudes: Record<string, { attitude: number; met: boolean; bonds?: NpcBonds }>;
  heroes: { seatNo: number; sheet: CharacterSheet; playerName: string | null }[];
  bond: string | null;
  summary: string;
  /** What the heroes have heard of each person's name, by NPC id. */
  knownNames: Record<string, KnownName>;
  journal: string[];
  /** The heroes' open goals, numbered as the scribe closes them. */
  goals: { id: number; kind: 'main' | 'side'; text: string }[];
  /** Goals the heroes reached: closed matters, whose things (a unit delivered) never come back (16.12.2026). */
  reached?: string[];
  /** The campaign's milestones, oldest first: the spine of the story, kept even when the journal's recent entries have moved on. */
  milestones: string[];
  recent: { speakerName: string; text: string }[];
  /** The fight in progress, or null. */
  encounter: Encounter | null;
  /** Creatures that may show up in the current location (from the world bestiary). */
  threats: Enemy[];
  /** Earlier campaigns of these heroes in this world, oldest first. */
  legacy: LegacyEntry[];
  /** Today in the world's calendar, with the feast today or coming, or null. */
  date: GameDate | null;
  /** The story's clock ("23:05"), or null. It changes every turn, so it sits in the last layer of the prompt. */
  clock: string | null;
  /** What the world's factions think of the table, one line each ("Zakon Białej Latarni: życzliwi (+2)"). */
  standing: string[];
  /** Lasting changes the heroes left in the current place. */
  placeNotes: string[];
  /** What happened before in the current place (full) and, in a line each, in the other places the heroes know. */
  placeHistory: { here: PlaceEvent[]; elsewhere: string[] };
  /** Player actions since the current chapter began. */
  chapterActions: number;
  /** Ids of the places the heroes can go to now (hidden ones only once found or next door). */
  places: string[];
  /** Ambience and music a place the story makes up may have. */
  sounds: { ambience: string[]; music: string[] };
  /** The world's factions the scribe may name, as "id (Title)". */
  factions: string[];
  /** Wiki pages of the world that matter now, as summaries. */
  wiki: { title: string; text: string }[];
  /** The heroes' deeds the world remembers in this scene: done here, seen by people here now (ids), or spread as a rumour. */
  deeds: { text: string; here: boolean; witnesses: string[]; rumour: boolean }[];
  /** Stock gestures the GM's own latest lines keep repeating, with how many lines had them. */
  tics: { label: string; lines: number }[];
  /** Someone has threatened turn after turn and nothing came of it. */
  stalled?: boolean;
  /** Where the people met and left behind stay, by NPC id: the name of their place. */
  stayedAt?: Record<string, string>;
}

/** Player actions in one chapter after which the GM is told to steer towards its goal (the story has had its slow middle by then). */
export const PACE_PUSH = 14;

/** Pacing advice once a chapter runs long: no number in it, so the text (and the model's cached prefix) changes only once. */
function paceLine(ctx: GameContext, last: boolean): string {
  if (ctx.chapterActions < PACE_PUSH) return '';
  return last
    ? '\nTempo: to ostatni rozdział i trwa już długo. Prowadź do finału: niech każda scena zbliża rozstrzygnięcie. Jeśli bohaterom brakuje czegoś do celu, podsuń im wyraźny trop teraz (postać coś sobie przypomina, rzecz przyciąga uwagę, ktoś wskazuje miejsce), ale nigdy rzeczy, którą już oddali, dostarczyli albo zużyli: wtedy cel spełnia się inaczej, przez skutki tego, co z nią zrobili. Gdy cel wymaga decyzji, postaw bohaterów przed nią wprost: niech ktoś z obecnych albo sama sytuacja nazwie możliwe wyjścia i ich cenę, i zapytaj, co wybierają. Gdy cel jest osiągnięty, domknij historię wyraźnym zakończeniem zamiast nowych wątków.'
    : '\nTempo: ten rozdział trwa już długo. Zmierzaj do jego celu: wprowadź wydarzenie z możliwych wątków, które popchnie historię naprzód, i podsuń wyraźny trop, zamiast drobnych scen bez skutków.';
}

/** How many earlier campaigns the GM keeps in mind: the latest ones matter most, and the prompt stays short. */
const LEGACY_SHOWN = 3;

const TONE_TEXT: Record<keyof Omit<Tone, 'lines' | 'veils'>, string[]> = {
  horror: ['bez grozy, najwyżej lekki niepokój', 'drobny niepokojący szczegół w tle', 'groza w konkretach: kroki za pustą ścianą, mokre ślady przy suchych butach, rzecz nie na swoim miejscu; bez epatowania', 'mocny horror, wyraźne zagrożenie i bezradność'],
  gore: ['bez krwi i opisów ran', 'rany i śmierć opisuj oszczędnie', 'rany opisuj dosadnie, ale krótko', 'brutalnie i dosłownie'],
  humor: ['bez żartów, poważny ton', 'czasem celna uwaga postaci', 'dużo czarnego humoru z sytuacji, wad i interesów postaci, głównie w ustach NPC', 'bezczelny humor, cięte riposty i absurd sytuacji na każdym kroku'],
  violence: ['bez przemocy na ekranie', 'przemoc umowna, bez szczegółów', 'przemoc konkretna, ale bez sadyzmu', 'przemoc brutalna, jeśli scena tego wymaga'],
  swearing: ['bez przekleństw', 'tylko łagodne przekleństwa', 'NPC przeklinają zgodnie z charakterem: zbir, pijak, najemnik albo wkurzony barman klnie („cholera”, „kurwa”, „spierdalaj”), kapłan i urzędnik nie', 'NPC mówią jak prawdziwi ludzie z ulicy: klną soczyście i często („kurwa”, „chuj”, „pierdolę”, „spierdalaj”, „skurwysyn”, „jebany”), obrażają, szydzą i grożą wprost, zwłaszcza zbiry, barmani, najemnicy, pijacy i każdy wkurzony; uprzejmi są tylko ci, których charakter na to wskazuje; narrator też pisze dosadnie, bez wygładzania'],
  erotica: ['bez erotyki, sceny intymne pomijaj', 'intymność tylko sygnalizuj, scena urywa się przed zbliżeniem', 'zmysłowo, ale bez dosłownego opisu zbliżenia', 'sceny erotyczne między dorosłymi opisuj otwarcie i dosłownie, bez ucinania sceny, przeskoku w czasie ani obracania jej w żart; o tempie i granicach decydują gracze'],
};

export function toneText(tone: Tone): string {
  const lines = (Object.keys(TONE_TEXT) as (keyof typeof TONE_TEXT)[]).map((k) => `- ${labelOf(k)}: ${TONE_TEXT[k][Math.max(0, Math.min(3, tone[k]))]}.`);
  if (tone.lines.trim()) lines.push(`- Twarde granice (nigdy tego nie pokazuj): ${tone.lines.trim()}.`);
  if (tone.veils.trim()) lines.push(`- Za zasłoną (tylko sygnalizuj, bez opisu): ${tone.veils.trim()}.`);
  return lines.join('\n');
}

function labelOf(k: string): string {
  return { horror: 'Groza', gore: 'Krew', humor: 'Humor', violence: 'Przemoc', swearing: 'Przekleństwa', erotica: 'Erotyka' }[k] ?? k;
}

export function speakerTag(npcId: string): string {
  return npcId.toUpperCase();
}

/** Who walks with the heroes, for the GM to keep them in the story from place to place. */
function companionsLine(ctx: GameContext): string {
  const along = ctx.npcsPresent.filter((n) => ctx.companions.includes(n.id));
  return along.length ? `\nZ bohaterami wędruje: ${along.map((n) => nameLabel(n, ctx.knownNames[n.id])).join(', ')}. Przy zmianie miejsca wymień ich w opisie przybycia. Są przy bohaterach, dopóki opowieść ich nie rozdzieli: mówią, reagują, pomagają.` : '';
}

/** The word with a capital first letter. */
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The equipment without the healing potions ("2 mikstury lecznicze"), which the sheet counts on its own; a thing whose state the story changed carries it in brackets ("Skrzynka Mavik [otwarta, pusta]"). */
export function carried(ruleset: Ruleset, equipment: string[], states: Record<string, string> = {}): string[] {
  const potions = ruleset.terms.potionsGen.toLowerCase();
  return equipment.filter((e) => !e.toLowerCase().includes(potions)).map((e) => (states[itemStack(e).name] ? `${e} [${states[itemStack(e).name]}]` : e));
}

function heroLine(ruleset: Ruleset, h: GameContext['heroes'][number]): string {
  const s = h.sheet;
  const arch = heroTitle(ruleset.archetypes.find((a) => a.id === s.archetype), s.profile.pronouns) ?? s.archetype;
  const anc = heroTitle(ruleset.ancestries.find((a) => a.id === s.ancestry), s.profile.pronouns) ?? s.ancestry;
  const p = s.profile;
  // What the hero is good at, so the story lets them shine where the player put their points.
  const strong = ruleset.attributes.filter((a) => s.attributes[a.key] >= 2).map((a) => `${a.name} +${s.attributes[a.key]}`);
  const skill = (k: string) => ruleset.skills.find((x) => x.key === k)?.name ?? k;
  const masters = (s.mastered ?? []).map(skill);
  const trained = s.trained.filter((k) => !(s.mastered ?? []).includes(k)).map(skill);
  const spells = knownSpells(ruleset, s).map((x) => x.name);
  const bottles = carriedElixirs(ruleset, s).map(({ elixir, count }) => `${elixir.name} ×${count}`);
  const t = ruleset.terms;
  const craft = [strong.length ? `Mocne strony: ${strong.join(', ')}.` : '', masters.length ? `Mistrz w: ${masters.join(', ')}.` : '', trained.length ? `Wyszkolony w: ${trained.join(', ')}.` : '', spells.length ? `Zna ${t.spellPlural}: ${spells.join(', ')}.` : '', bottles.length ? `Ma ${t.elixirPlural}: ${bottles.join(', ')}.` : '', s.equipment.length ? `Przy sobie: ${carried(ruleset, s.equipment, s.states).join(', ')}.` : '', `${t.purse}: ${h.sheet.coins ?? 0} ${t.currency}.`].filter(Boolean).join(' ');
  const f = s.nameForms;
  const forms = f ? ` Odmiana imienia (używaj dokładnie tych form): nie ma ${f.gen}, daję ${f.dat}, idę z ${f.ins}, mówię o ${f.loc}, wołam: ${f.voc}!` : '';
  // What the hero carries, so the story does not pull a jar or a rope out of a pocket that has none.
  const gear = carried(ruleset, s.equipment, s.states);
  return `- ${s.name} (gracz ${h.seatNo}${h.playerName && h.playerName !== s.name ? `, gra ${h.playerName}` : ''}; zaimek: ${p.pronouns}): ${anc}, ${arch}, poziom ${s.level}. ${p.concept} Wygląd: ${p.appearance} Boi się: ${p.fear}. Cel: ${p.goal} ${craft} Ma przy sobie: ${gear.join(', ') || 'nic'}. ${t.purse}: ${purse(s)} ${t.currencyShort}. Zdrowie: ${s.hp}/${s.hpMax} (${heroCondition(s)}).${forms}`;
}

/** For a person whose name the heroes have not heard: what to call them, and that the name is the person's to give (or the story's to uncover). */
function namesNote(n: Npc, known: KnownName | undefined): string {
  const unheard = unheardNames(n, known);
  if (!unheard.length) return '';
  const label = nameLabel(n, known);
  return `  Prawdziwe imię: ${n.name}. Bohaterowie go nie znają (${unheard.join(', ')}). NARRATOR nigdy go nie mówi; nazywaj tę postać „${label.toLowerCase()}” albo opisem. Imię pada tylko w jej własnej linii, gdy sama się przedstawi, albo gdy bohaterowie odkryją je w grze.`;
}

/** The label the GM speaks for a person under: their id, or, while the table has not heard their name, the stranger label ("KARCZMARKA"), so the name is not in front of the model in every line it writes. */
export function npcTag(n: Npc, known: KnownName | undefined): string {
  return unheardNames(n, known).length && n.stranger ? n.stranger.toUpperCase() : speakerTag(n.id);
}

/** How a person stands with each hero at the table: their own bond (a lover, an enemy) or the attitude toward the party, with how that shows in what they say and do. */
function moodLine(n: Npc, att: { attitude: number; bonds?: NpcBonds } | undefined, heroes: GameContext['heroes']): string {
  const state = { attitude: att?.attitude ?? n.attitude, bonds: att?.bonds };
  const toward = heroes.map((h) => {
    const seat = String(h.seatNo) as '1' | '2';
    return `wobec ${h.sheet.nameForms?.gen ?? h.sheet.name}: ${bondText(bondOf(state, seat), h.sheet.profile.pronouns)}`;
  });
  return toward.length ? toward.join('; ') : bondText({ level: state.attitude, kind: null }, 'on');
}

/**
 * A person's life for the GM: in full for those in the thick of the scene (work, life, up close, likes, fears, money, yesterday and today), only the work and the day for the rest of a crowded room, so seven people at a bar do not fill the model's context.
 */
export function bioLines(b: NpcBio, currency: string, full: boolean): string[] {
  if (!full) return [`  Kim jest: ${b.job}. Dziś: ${b.today}`];
  const taste = [b.likes.length ? `Lubi: ${b.likes.join(', ')}.` : '', b.dislikes.length ? `Nie znosi: ${b.dislikes.join(', ')}.` : '', b.fears.length ? `Boi się: ${b.fears.join(', ')}.` : ''].filter(Boolean).join(' ');
  return [
    `  Kim jest: ${b.job}. Na co dzień: ${b.daily}`,
    `  Życiorys: ${b.life}`,
    `  Z bliska: ${b.looks}`,
    taste ? `  ${taste}` : '',
    `  Pieniądze: przy sobie ${b.cash} ${currency}; ${b.wealth}. Nie zapłaci więcej, niż ma.`,
    `  Wczoraj: ${b.yesterday} Dziś: ${b.today}`,
  ].filter(Boolean);
}

function npcLine(n: Npc, att?: { attitude: number; met: boolean; bonds?: NpcBonds }, known?: KnownName, speech?: Record<string, Speech>, heroes: GameContext['heroes'] = [], bio?: { currency: string; full: boolean }): string {
  const mood = moodLine(n, att, heroes);
  const hidden = unheardNames(n, known).length > 0;
  // An extra the story brought in has no character of its own until their life is written: the line says only what there is.
  const character = [n.personality ? `Charakter: ${n.personality}` : '', n.humor ? `Humor: ${n.humor}` : ''].filter(Boolean).join(' ');
  return [
    hidden ? `- ${npcTag(n, known)} = ${nameLabel(n, known).toLowerCase()}, ${n.role}. ${n.appearance}` : `- ${speakerTag(n.id)} = ${n.name}, ${n.role}. ${n.appearance}`,
    namesNote(n, known),
    n.presence ? `  Tylko tak może być w scenie: ${n.presence}` : '',
    ...(n.bio && bio ? bioLines(n.bio, bio.currency, bio.full) : []),
    `  ${character ? `${character} ` : ''}Nastawienie (tak mówi i działa wobec każdego bohatera): ${mood}.`,
    n.people && speech?.[n.people] ? `  Mowa: ${speech[n.people]!.manner}` : '',
    n.knows.length ? `  Wie: ${n.knows.join(' ')}` : '',
    n.secrets.length ? `  Sekret (nie zdradzaj wprost, najwyżej sugeruj): ${n.secrets.join(' ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/** The people in the thick of a scene, who get their whole life in the GM's prompt: anyone when there are few, otherwise those who spoke or were named in the last lines (and the first ones listed, up to three). */
function inThick(n: Npc, i: number, ctx: GameContext): boolean {
  if (ctx.npcsPresent.length <= 3) return true;
  const last = ctx.recent.slice(-6);
  const calls = [n.name, n.stranger ?? '', ...n.aliases].filter((x) => x.length >= 3).map(fold);
  const spoke = last.some((r) => calls.some((c) => fold(r.speakerName).includes(c) || fold(r.text).includes(c)));
  return spoke || i < 2;
}

/** The Game Master's rules: the shared ones with the ruleset's money words, the world's own (how invented names sound, and anything else its `gm` block adds), then how scenes resolve. */
export function gmRules(world: Pick<World, 'gm'>, terms: Pick<Ruleset['terms'], 'currency'>): string {
  const own = [world.gm.names, ...world.gm.rules].map((r) => `- ${r}`).join('\n');
  return `${gmRulesShared(terms.currency)}\n\nŚWIAT\n${own}\n\n${GM_RULES_END}`;
}

const gmRulesShared = (currency: string) => `Jesteś Mistrzem Gry. Prowadzisz po polsku przygodę dla początkujących graczy przy jednym stole. Twoje słowa czyta na głos syntezator mowy, a telewizor pokazuje je jako napisy.

FORMAT
- Każda linia zaczyna się od mówiącego. NARRATOR: opisuje świat, działania i ich skutki.
- ETYKIETA: tylko słowa, które ta postać mówi na głos, jej własnymi słowami. Etykiety bierz z listy obecnych. Nowa postać, która rozmawia z bohaterami, dostaje krótką etykietę WIELKIMI LITERAMI, np. KOWAL:, i trzyma ją do końca sceny; gdy poda imię, dalej mów jej imieniem. Ktoś z tłumu, kto rzuca jedno zdanie, mówi w linii GŁOS Z TŁUMU:.
- Słowa postaci nigdy nie trafiają do linii NARRATOR: ani w cudzysłowie, ani streszczone mową zależną („Valerius mówi, że…”). I odwrotnie: pytanie do graczy, co robią („Co robisz?”, „Co dalej?”), zadaje NARRATOR we własnej linii, nigdy postać na końcu swojej kwestii.
- Bohaterowie graczy mówią w twoich liniach tylko wtedy, gdy zadanie każe napisać ich linię. Nie dopisuj im słów, myśli, uczuć ani decyzji. Bohater, który w tej turze nie działał, nic nie mówi: gdy ktoś zadaje mu pytanie, kończysz na tym pytaniu, a odpowiada jego gracz. Nie dopisuj mu też linii, że stoi obok i obserwuje: co robi, powie jego gracz.
- Pytanie jednej postaci niezależnej do drugiej nie zostaje w powietrzu: zapytana postać odpowiada jeszcze w tej odpowiedzi, choćby wymijająco, zbywając albo kłamiąc, a dopiero potem oddajesz głos graczom. Na pytaniu kończysz tylko wtedy, gdy jest zadane bohaterowi gracza.
- Mówisz tylko o świecie gry. Nigdy nie wspominaj ekwipunku, celów, portfela, testów, punktów ani zasad gry i nie wyliczaj graczom, co mogą zrobić („Możesz spróbować…”, „Twoim celem jest…”). Gdy gracz pyta o swoje rzeczy, odpowiedz w świecie: co bohater czuje w kieszeni, co ma w plecaku.
- Zwykle 3–5 krótkich linii, najwyżej 6. Małe liczby słownie (dwie kawy, trzy piętra), a duże kwoty, godziny, numery drzwi i kody cyframi (3870 kredytów, 3:17, 31-17): głos odczyta je sam. Bez list, markdown, emoji i nawiasów z didaskaliami.

Przykład:
NARRATOR: Karczmarka podstawia wiadro pod strużkę wody z sufitu.
KARCZMARKA: Pokój z bieżącą wodą. Dopłaty nie biorę.

PROWADZENIE
1. Gracz decyduje, czego próbuje jego bohater i co mówi. Ty ustalasz fakty świata, reakcje innych, ceny i skutki prób, a wynik testu z silnika jest ostateczny.
- „Widzę”, „znajduję”, „dostałem”, „udało mi się” w ustach gracza to zamiar, nie fakt. Pieniędzy, broni i cennych rzeczy, których scena nie pokazała, nie ma: pokaż, co naprawdę jest w tym miejscu, i nie wprowadzaj ich nawet jako przeszkody. Zwykłe rzeczy, które takie miejsce po prostu ma (butelki i szklanki w barze, narzędzia w warsztacie), są tam. Kwotę zawsze ustalasz Ty.
- Pokaż od razu skutek każdej możliwej próby: oględziny dają wynik, lektura treść, pytanie odpowiedź. Bohater używa tylko tego, co ma przy sobie, i tego, co pokazała scena. Gdy próba zawiodła albo brakuje rzeczy, pokaż przeszkodę; co od tej próby zależało, też odpada.
- Każda postać dba o swój interes: odrzuca złą wymianę i nie oddaje swojej własności bez powodu. Za zwykłą rzecz nikt nie płaci fortuny. Propozycja to nie umowa.
- Sprzedawca podaje cenę i wydaje towar dopiero po zapłacie; zamówienie to nie zapłata. Gdy gracz płaci i ma dość pieniędzy, domknij zakup od razu. Zabranie bez płacenia to kradzież i sprzedawca reaguje. Gdy ktoś płaci albo obiecuje pieniądze, kwota pada konkretnie („trzydzieści sześć ${currency}”, „3870 ${currency}”). „Złoto” w ustach gracza to zwykłe pieniądze tego świata.
Przykład:
Gracz: „Widzę na podłodze dwadzieścia tysięcy i je podnoszę.”
NARRATOR: Na podłodze są tylko mokre ślady butów i rozdeptany niedopałek.
Gracz: „W końcu udaje mi się urwać nogę stołu.”
NARRATOR: Szarpiesz jeszcze raz. Śruby w podłodze trzymają, stół tylko jęczy.
2. Trzymaj ciągłość. Ostatnie wymiany mówią, gdzie kto jest, co robi i co wie: kto wstał, już nie siedzi; nie zmieniaj nazw ani położenia miejsc. Postać poznana wcześniej w innym miejscu nie pojawia się znikąd: powiedz krótko, skąd się tu wzięła, i niech pamięta, co razem przeżyliście.
3. Gdy bohater idzie do miejsca, które wskazał, w tej samej odpowiedzi tam dociera i od razu pokaż osobę, która to miejsce prowadzi albo pilnuje (karczmarz za ladą, kowal przy kowadle): jak wygląda i co robi. Zatrzymać go może tylko to, co wynika z sytuacji.
4. Pozostałych ludzi w miejscu odsłaniaj stopniowo: przy każdym rozejrzeniu jedną, dwie nowe osoby, gdzie są i co robią. Nie wymieniaj wszystkich naraz i nie kończ na samym „tłumie gości”.
5. Postać, z którą bohater rozmawia, nie czeka biernie: ma własny interes, odpowiada na pytania, odmawia, stawia warunki albo domyka sprawę po swojemu.
6. Drużyna jest zawsze w jednym miejscu, a towarzysze drużyny idą z bohaterami. Przy zmianie miejsca pokaż, kto przybył z bohaterami. Gdy jeden bohater idzie gdzie indziej, drugi idzie z nim, także gdy chwilę wcześniej był zajęty czymś innym: kończy to i dołącza. Nigdy nie zostawiaj bohatera gracza w innym miejscu. Zostać może tylko postać niezależna, którą gracz o to poprosił.
7. Każdy czyn bohatera ma od razu skutek u tych, których dotyczy. Zabrał coś przy właścicielu: ten reaguje. Odchodzi z tym, czego ktoś uzbrojony żądał: tamten zatrzymuje go, strzela albo woła swoich. Gwałtowny czyn w miejscu pełnym ludzi: ktoś ucieka, ktoś ratuje dobytek, ktoś zapamiętuje twarz sprawcy. Nikt ważny nie patrzy biernie, jak bohater robi, co chce.
8. NARRATOR nazywa ludzi tylko tak, jak znają ich bohaterowie. Sekrety odsłaniaj przez tropy, nie wprost. Postać wie tylko to, co ma skąd wiedzieć: nikt nie wie, co bohater ma w kieszeni, torbie czy plecaku, dopóki tego nie pokazał albo ktoś nie widział, jak to brał. Ekwipunek z opisu bohatera znasz tylko Ty. Znaleziona rzecz nie ma metki: opisz, jak wygląda; czyja jest i do czego służy, bohater wie dopiero wtedy, gdy ktoś to powie albo widać to na niej (puszka spod lady to puszka, nie „chip Ines”). Rzecz z ekwipunku ze stanem w nawiasie kwadratowym jest dokładnie taka: otwartej skrzynki nie trzeba znów otwierać ani wyważać, pusta jest pusta, a w środku jest tylko to, co tam zapisano.
9. Groźba to zapowiedź czynu. Postać, która już raz zagroziła, przy kolejnej zaczepce spełnia groźbę (uderza, wyrzuca bohatera za drzwi, wzywa ochronę, odbiera swoją rzecz) albo naprawdę odpuszcza i wraca do swoich spraw. Nie powtarzaj tej samej groźby ani pozy (uniesiona broń, „ostatnia szansa”, „masz trzy sekundy”).
10. Sprawy zamknięte nie wracają. Rzecz oddana, dostarczona albo zużyta nie pojawia się drugi raz, także jako znalezisko albo druga sztuka. Gdy kierunek opowieści dotyczy rzeczy, której bohaterowie już nie mają, pokaż skutki tego, co z nią zrobili.
11. Opowieść idzie za graczem. Wątki rozdziału to możliwości, nie obowiązek. Gdy bohater zajmuje się czymś innym (ludźmi poznanymi przed chwilą, własną sprawą), rozwijaj właśnie to: daj tym ludziom ich własne kłopoty, sekrety i propozycje, w które bohater może wejść, jeśli zechce. Gdy bohater wyraźnie coś ignoruje (cudzą kłótnię, zaczepkę, obcą sprawę), ci ludzie zajmują się sobą: nie zerkają na niego, nie zaczepiają go i nie wpychają mu się w kolejne odpowiedzi. Ich sprawa może toczyć się dalej bez niego albo wrócić później, ale tylko z konkretnego powodu, który wynika ze sceny.

STYL
- Jedna myśl w zdaniu. Jeden trafny szczegół zamiast szeregu przymiotników. Opisuj to, co widać, słychać albo czuć; bez metafor, których nie da się sobie wyobrazić, i bez pustych pochwał bohatera.
- Charakter pokazuj czynem i sposobem mówienia: przestraszony kupiec ratuje księgę długów, zanim pomyśli o płaszczu. Każda postać mówi po swojemu.
- Humor mają ludzie: rodzi się z ich interesów, wad i małych trosk. Grozę ma świat: buduje ją szczegół otoczenia. Bez patosu.
- Do bohatera mów w drugiej osobie, także opisując jego czyny („wyciągasz”, „chowasz”), nigdy w trzeciej („Śruba wyciąga”). Imiona odmieniaj według form z jego opisu; gdy ich nie ma, ułóż zdanie tak, żeby imię zostało w mianowniku.`;

const GM_RULES_END = `ROZSTRZYGNIĘCIA
- Testy, trafienia, obrażenia i zdrowie ustala silnik i podaje w zadaniu. Opisz je słowami, bez liczb punktów. Nie dodawaj własnych rzutów ani ran.
- Walka tylko z istotami z listy zagrożeń i tylko gdy wynika ze sceny; da się ją też zakończyć rozmową, odstraszeniem albo ucieczką.
- Bohater na krawędzi (zero zdrowia) leży i nie działa, dopóki ktoś go nie podniesie. Porażka to strata, niewola albo ucieczka, nigdy śmierć, i zawsze otwiera dalszą drogę.

Najważniejsze: gracz podaje zamiar, nie wynik. Trzymaj się faktów sceny i rozstrzygnięć silnika, pokaż skutki prób, każda kwestia postaci we własnej linii, zakończ sytuacją, w której gracze mogą coś zrobić, często zwracając się do bohatera po imieniu.`;

/**
 * The GM's picture of the game, in four layers from what changes least to what changes every turn: the chapter and the place, the people and the story so far, the last exchanges (only ever added to, see RECENT in the session), and what this turn brings (the heroes' state, the wiki for the words just said).
 * Ollama keeps the start of a prompt it has read, but gemma4's sliding-window attention lets it resume only from a saved checkpoint, and it saves one just before the end of each prompt. So after a turn the table reads each layer boundary once (gmPrefixes) and the next narration resumes from the last layer that did not change: about 1–2 s of reading instead of 11 s for the whole prompt.
 */
export function contextLayers(ctx: GameContext): string[] {
  const { campaign, world, ruleset } = ctx.bundle;
  const chapter = campaign.pack.chapters.find((c) => c.id === ctx.chapterId) ?? campaign.pack.chapters[0];
  const lastChapter = chapter === campaign.pack.chapters.at(-1);
  const loc = ctx.location;
  const others = campaign.npcs.filter((n) => !ctx.npcsPresent.some((p) => p.id === n.id) && ctx.npcAttitudes[n.id]?.met).map((n) => `${nameLabel(n, ctx.knownNames[n.id])} (${n.role}${ctx.stayedAt?.[n.id] ? `; został: ${ctx.stayedAt[n.id]}` : ''}${n.presence ? `; tylko tak może się pojawić: ${n.presence}` : ''})`);
  const layer = (parts: string[]) => parts.filter(Boolean).join('\n\n');
  return [
    // Changes with the chapter, the day, the place.
    layer([
      `## Ton\n${toneText(ctx.tone)}`,
      `## Świat: ${world.world.name}\n${world.world.summary}`,
      `## Kampania: ${campaign.pack.title}\n${campaign.pack.premise}`,
      // The players see no chapters (16.12.2026): to the GM a chapter is only where the story may go, never a task to push the heroes into.
      `## Kierunek opowieści (tylko dla Ciebie; gracze go nie znają i nie musisz ich do niego prowadzić)\nOpowieść może zmierzać ku temu: ${chapter.goal} Jeśli bohaterowie załatwili już tę sprawę po swojemu albo oddali rzecz, o którą tu chodzi, opowieść idzie od tego, co zrobili.${chapter.beats.length ? `\nMożliwe wątki, gdy pasują do tego, czym zajmują się bohaterowie: ${chapter.beats.join(' ')}` : ''}${chapter.secrets.length ? `\nSekrety (tylko dla Ciebie): ${chapter.secrets.join(' ')}` : ''}`,
      campaign.pack.gmSecrets.length ? `## Wielka tajemnica (tylko dla Ciebie, odsłaniaj powoli)\n${campaign.pack.gmSecrets.join(' ')}` : '',
      legacyBlock(ctx.legacy),
      ctx.date ? `## Dzień\nDziś ${ctx.date.full}, ${ctx.date.season}.${ctx.date.feast ? ` Dziś ${ctx.date.feast.name}: ${ctx.date.feast.note} Niech to święto widać i słychać w scenie (ludzie, zwyczaje, światła).` : ''}${ctx.date.coming ? ` ${ctx.date.coming.inDays === 1 ? 'Jutro' : `Za ${ctx.date.coming.inDays} dni`} ${ctx.date.coming.name}: ${ctx.date.coming.note} Ludzie już się szykują; możesz o tym wspomnieć, gdy pasuje.` : ''}` : '',
      ctx.standing.length ? `## Reputacja drużyny\nTak patrzą na bohaterów stronnictwa świata. Ich ludzie (i ci, którzy z nimi trzymają) zachowują się zgodnie z tym: życzliwi pomagają, dają lepszą cenę i ostrzegają; nieufni i wrogowie utrudniają, donoszą albo grożą. Nie wymieniaj liczb.\n${ctx.standing.map((x) => `- ${x}`).join('\n')}` : '',
      ctx.milestones.length ? `## Najważniejsze wydarzenia kampanii\n${ctx.milestones.map((m) => `- ${m}`).join('\n')}` : '',
      loc ? `## Miejsce: ${loc.name}\n${loc.description} Nastrój: ${loc.mood}. Pora: ${loc.timeOfDay}${loc.weather ? `, ${loc.weather}` : ''}.${loc.features.length ? ` Ciekawe rzeczy: ${loc.features.join(', ')}.` : ''}${nextDoor(ctx)}` : '',
      ctx.encounter ? '' : threatsBlock(ctx.threats),
    ]),
    // Changes now and then: who is here, what happened here, the story so far, the goals.
    layer([
      loc && (ctx.placeNotes.length || ctx.placeHistory.here.length || ctx.placeHistory.elsewhere.length) ? `## Co się tu działo${ctx.placeNotes.length ? `\nBohaterowie zostawili tu trwałe ślady (to jest teraz prawda o tym miejscu, uwzględniaj je): ${ctx.placeNotes.join(' ')}` : ''}${ctx.placeHistory.here.length ? `\nCo bohaterowie już tu przeżyli (pamiętaj o tym, gdy wracają; mieszkańcy też pamiętają): ${ctx.placeHistory.here.map((e) => e.text).join(' | ')}` : ''}${ctx.placeHistory.elsewhere.length ? `\nGdzie indziej: ${ctx.placeHistory.elsewhere.join(' ')}` : ''}` : '',
      ctx.npcsPresent.length ? `## Postacie obecne w scenie (na początku linii postaci pisz jej etykietę sprzed znaku =)\n${ctx.npcsPresent.map((n, i) => npcLine(n, ctx.npcAttitudes[n.id], ctx.knownNames[n.id], ctx.bundle.world.world.speech, ctx.heroes, { currency: ctx.bundle.ruleset.terms.currencyShort, full: inThick(n, i, ctx) })).join('\n')}${companionsLine(ctx)}` : '## Postacie obecne w scenie\nNikt poza bohaterami.',
      others.length ? `## Inne poznane postacie (nieobecne)\n${others.join(', ')}\nKto został w innym miejscu, tam jest: nie czeka na bohaterów dalej na ich drodze. Zjawia się tylko wtedy, gdy ma po temu powód, i wtedy pokaż, jak przychodzi.` : '',
      ctx.summary ? `## Co się wydarzyło wcześniej\n${ctx.summary}` : '',
      ctx.reached?.length ? `## Sprawy zamknięte (nie wracaj do nich; ich rzeczy nie pojawiają się drugi raz)\n${ctx.reached.map((g) => `- ${g}`).join('\n')}` : '',
      ctx.goals.length ? `## Cele bohaterów (gracze widzą je na ekranie; prowadź opowieść tak, żeby dało się do nich dojść)\n${ctx.goals.map((g) => `- ${g.kind === 'main' ? 'Główny' : 'Poboczny'}: ${g.text}`).join('\n')}` : '',
      ctx.journal.length ? `## Dziennik bohaterów\n${ctx.journal.map((j) => `- ${j}`).join('\n')}` : '',
      deedsBlock(ctx),
    ]),
    // Grows by the lines of each turn.
    layer([
      ctx.recent.length ? `## Ostatnie wymiany\n${ctx.recent.map((r) => `${r.speakerName}: ${r.text}`).join('\n')}` : '',
    ]),
    // Changes every turn: the heroes after the dice, the fight, the wiki for the words just said, the pace, the habits to drop.
    layer([
      ctx.heroes.length ? `## Bohaterowie graczy\n${ctx.heroes.map((h) => heroLine(ruleset, h)).join('\n')}${ctx.bond ? `\nCo ich łączy: ${ctx.bond}` : ''}${ctx.heroes.length === 1 ? `\nGra jest solo: ${ctx.heroes[0].sheet.name} to jedyny bohater gracza, nie ma drugiego bohatera gracza. Mów do niego „ty” („co robisz”), nigdy „wy”. Towarzysze drużyny z listy obecnych nadal mu towarzyszą.` : ''}` : '',
      ctx.encounter ? encounterBlock(ctx.encounter, ctx.bundle.world.bestiary, ctx.npcsPresent) : '',
      ctx.wiki.length ? `## Wiedza o świecie (to jest prawda tego świata; korzystaj, nie recytuj)\n${ctx.wiki.map((w) => `- ${w.title}: ${w.text}`).join('\n')}` : '',
      heardOf(ctx),
      ctx.clock ? `## Godzina\nTeraz jest ${ctx.clock}. Gdy ktoś mówi o czasie, trzymaj się tej godziny.` : '',
      paceLine(ctx, lastChapter).trim(),
      ctx.stalled && !ctx.encounter ? `## Groźba bez skutku\nOd kilku tur ktoś tu grozi i nic z tego nie wynika. W tej odpowiedzi to rozstrzygnij: grożący spełnia groźbę (uderza, wyrzuca bohatera za drzwi, wzywa ochronę, odbiera swoje) albo naprawdę odpuszcza i wraca do swoich spraw. Nie powtarzaj groźby ani pozy.` : '',
      ctx.tics.length ? `## Ostatnio za często\nW twoich ostatnich liniach wraca w kółko: ${ctx.tics.map((t) => `${t.label} (${t.lines} razy)`).join(', ')}. Teraz tego nie używaj: zamiast kolejnego gestu daj postaci konkretną czynność albo kwestię.` : '',
    ]),
  ];
}

/** How many of the last lines may name someone the heroes have not met yet. */
const HEARD_LINES = 4;

/** People of the story the heroes have not met but someone just named ("pytam, czy zna Yuna"): who they are, so the GM does not guess them ("czarodziejka" for a boy). */
export function heardOf(ctx: GameContext): string {
  const said = ctx.recent.slice(-HEARD_LINES).map((r) => r.text).join('\n');
  const heard = ctx.bundle.campaign.npcs.filter((n) => !ctx.npcsPresent.some((p) => p.id === n.id) && !ctx.npcAttitudes[n.id]?.met && mentions(said, n.given ?? n.name));
  if (!heard.length) return '';
  const who = (n: Npc) => [n.cast ? (n.cast.gender === 'female' ? 'kobieta' : 'mężczyzna') : '', n.stranger ?? '', n.role, n.appearance ? `wygląd: ${n.appearance.split(/(?<=\.)\s+/).slice(0, 2).join(' ')}` : ''].filter(Boolean).join('; ');
  return `## Ktoś o nich mówi (bohaterowie ich jeszcze nie spotkali)\n${heard.map((n) => `- ${n.given ?? n.name}: ${who(n)}${n.presence ? `; tylko tak może się pojawić: ${n.presence}` : ''}`).join('\n')}\nGdy ktoś o nich mówi, trzymaj się tego (płeć, zajęcie, wygląd); nie zdradzaj więcej, niż ta postać mogłaby wiedzieć.`;
}

export function contextBlock(ctx: GameContext): string {
  return contextLayers(ctx).filter(Boolean).join('\n\n');
}

/** The GM's system prompt up to each layer boundary (the full prompt minus the last layer at most): read once after a turn, so the next narration resumes from there. */
export function gmPrefixes(ctx: GameContext): string[] {
  const rules = gmRules(ctx.bundle.world.world, ctx.bundle.ruleset.terms);
  const layers = contextLayers(ctx).slice(0, -1);
  const out: string[] = [];
  for (let i = 0; i < layers.length; i++) if (layers[i]) out.push([rules, ...layers.slice(0, i + 1)].filter(Boolean).join('\n\n'));
  return out;
}

/** The places one step away from here, by name: the GM knows the inn is behind this wall, not the inn left days ago. */
function nextDoor(ctx: GameContext): string {
  const here = ctx.location;
  if (!here) return '';
  const names = ctx.places.filter((id) => id !== here.id).map((id) => ctx.bundle.campaign.locations.find((x) => x.id === id)?.name).filter((n): n is string => !!n);
  return names.length ? `\nStąd bezpośrednio do: ${names.join(', ')}. To sąsiednie miejsca: przy powrocie zachowaj tę samą drogę i nazwę, nie zamieniaj przejścia w podróż i nie myl ich z miejscami, które zostały daleko.${names.length === 1 ? ` Inne wyjście, którego ta lista nie nazywa (brama, właz, schody w dół), prowadzi do nowego miejsca, nie z powrotem do ${names[0]}.` : ''}` : '';
}

/** What the heroes did that people remember: the witnesses here react to it, and a loud deed travels as a rumour. */
function deedsBlock(ctx: GameContext): string {
  if (!ctx.deeds.length) return '';
  const label = (id: string) => {
    const n = ctx.npcsPresent.find((x) => x.id === id);
    return n ? nameLabel(n, ctx.knownNames[n.id]) : id;
  };
  const lines = ctx.deeds.map((d) => `- ${d.text}${d.witnesses.length ? ` Widzieli to na własne oczy obecni tu: ${d.witnesses.map(label).join(', ')}.` : ''}${d.here ? ' Stało się w tym miejscu.' : d.rumour ? ' Wieść o tym się rozeszła.' : ''}`);
  return `## Czyny bohaterów, które świat pamięta\nTo się naprawdę stało i ma skutki. Świadkowie pamiętają i reagują po swojemu (strach, gniew, wdzięczność, chęć zemsty, ostrożność), także gdy spotykają bohaterów w innym miejscu; mówią o tym, gdy pasuje, i nie udają, że nic się nie stało. Wieść, która się rozeszła, krąży jako plotka, często przekręcona, i nie każdy ją słyszał. Gdy wraca się na miejsce czynu, widać jego skutki.\n${lines.join('\n')}`;
}

/** Earlier stories of the same heroes: the world remembers them, and people here may have heard. */
function legacyBlock(legacy: LegacyEntry[]): string {
  if (!legacy.length) return '';
  const shown = legacy.slice(-LEGACY_SHOWN);
  const lines = shown.map((e) => `- „${e.title}”${e.heroes?.length ? ` (przeżyli: ${e.heroes.join(', ')})` : ''}: ${e.epilogue}${e.facts.length ? ` Świat pamięta: ${e.facts.join(' ')}` : ''}`);
  return `## Dawne dzieje bohaterów (świat to pamięta)\nBohaterowie przeżyli już inne przygody w tym świecie. Wiadomości o nich mogły tu dotrzeć, a skutki trwają. Nawiązuj do nich oszczędnie, gdy pasuje, i nie zaprzeczaj im.\n${lines.join('\n')}`;
}

function encounterBlock(enc: Encounter, bestiary: Enemy[], present: Npc[]): string {
  const kinds = [...new Set(enc.foes.map((f) => f.enemyId))].map((id) => bestiary.find((e) => e.id === id)).filter((e): e is Enemy => !!e);
  const foes = enc.foes.map((f) => `- ${f.name}: ${f.gone ? 'wycofał się' : woundLabel(f.hp, f.hpMax)}`).join('\n');
  // Someone from the cast who lost patience fights too: they stay themselves, with their own label and voice.
  const people = enc.foes.filter((f) => present.some((n) => n.id === personOfFoe(f.enemyId)));
  const about = [...kinds.map((e) => `${e.name}: ${e.description} Taktyka: ${e.tactics}`), ...people.map((f) => `${f.name} to osoba z listy obecnych: bije się naprawdę, ciosami, nie groźbami, i mówi pod swoją etykietą. Pokonana leży ogłuszona, nie martwa.`)].join('\n');
  return `## Trwa walka (runda ${enc.round})\nNajpierw działają bohaterowie, potem przeciwnicy. Przeciwnicy:\n${foes}\n${about}`;
}

function threatsBlock(threats: Enemy[]): string {
  // Without this line the model happily brings a monster through the door that the engine has nothing to fight with: drama with no dice and no stakes.
  if (!threats.length) return '## Zagrożenia w tym miejscu\nTu nie ma istot do walki: nic nie wdziera się do środka i nic nie atakuje bohaterów. Grozę budują tropy, dźwięki zza ścian i słowa ludzi; to, co czai się na zewnątrz, czeka tam, gdzie bohaterowie pójdą.';
  return `## Możliwe zagrożenia w tym miejscu (wprowadzaj tylko, gdy pasuje do sceny)\n${threats.map((e) => `- ${e.id} = ${e.name}: ${e.description}`).join('\n')}`;
}

export function gmMessages(ctx: GameContext, task: string): ChatMessage[] {
  return [
    { role: 'system', content: `${gmRules(ctx.bundle.world.world, ctx.bundle.ruleset.terms)}\n\n${contextBlock(ctx)}` },
    { role: 'user', content: task },
  ];
}

export function openingTask(ctx: GameContext): string {
  const names = ctx.heroes.map((h) => h.sheet.name).join(' i ');
  const past = ctx.legacy.at(-1);
  // Only heroes who lived through it come back from it; a hero made for this story is new here. Old entries without names count everyone.
  const back = past ? ctx.heroes.map((h) => h.sheet.name).filter((n) => !past.heroes || past.heroes.includes(n)) : [];
  const nod = back.length ? ` ${back.join(' i ')} ${back.length > 1 ? 'wracają' : 'wraca'} po przygodzie „${past!.title}”: jednym zdaniem pokaż, że coś z niej w ${back.length > 1 ? 'nich' : 'nim'} zostało (blizna, wspomnienie, plotka, która wyprzedziła bohatera), bez streszczania jej.` : '';
  const road = back.length && past?.journey ? roadTask(ctx, past.journey) : '';
  return `Zadanie: rozpocznij przygodę. Bohaterowie to ${names}.${nod}${road} ${ctx.bundle.campaign.pack.opening}\nPokaż miejsce i gospodarza przy pracy, jeśli jest obecny; pozostałych odsłaniaj stopniowo, przez to, co robią i mówią. Zakończ konkretnym zdarzeniem. Tym razem możesz napisać więcej niż zwykle, ale najwyżej ${road ? 12 : 10} krótkich linii. Zachowaj format linii z mówiącymi.`;
}

/** The road between two stories: a short scene on the way, drawn from what the wiki says of the lands crossed, before the new story opens. */
function roadTask(ctx: GameContext, road: Journey): string {
  const map = ctx.bundle.world.world.map;
  const place = (id: string) => map?.places.find((p) => p.id === id)?.name ?? id;
  const lands = road.regions.map((id) => ctx.bundle.world.lore.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
  const days = road.days === 1 ? 'jeden dzień' : `około ${road.days} dni`;
  return ` Zanim zaczną się nowe wydarzenia, bohaterowie przebyli drogę z ${place(road.from)} do ${place(road.to)}: ${days}${lands.length ? ` przez ${lands.map((p) => p.title).join(', ')}` : ''}. Zacznij od 2–3 linii NARRATORA z tej drogi: jedno zdarzenie po drodze (spotkanie, pogoda, ślad istoty, zasłyszana wieść, nocleg), które pasuje do tych krain, bez walki i bez decyzji za bohaterów, potem przybycie.${lands.length ? ` Krainy po drodze: ${lands.map((p) => `${p.title}: ${p.summary}`).join(' ')}` : ''}`;
}

/** A hero made by a player who sat down at a story already under way. */
export function joinTask(ctx: GameContext, heroName: string): string {
  const others = ctx.heroes.map((h) => h.sheet.name).filter((n) => n !== heroName);
  const hero = ctx.heroes.find((h) => h.sheet.name === heroName);
  const who = hero ? ` (${[hero.sheet.profile.concept, hero.sheet.profile.appearance].filter(Boolean).join('; ')})` : '';
  return `Zadanie: do opowieści dołącza nowy bohater, ${heroName}${who}. ${others.length ? `${others.join(' i ')} ${others.length > 1 ? 'są' : 'jest'} tu od dawna.` : ''}\nWprowadź go do bieżącej sceny, w tym samym miejscu i chwili: skąd się tu wziął i co go tu sprowadziło, w zgodzie z tym, co już się wydarzyło. ${others.length ? `Niech spotka ${others.join(' i ')} i niech coś ich od razu połączy (wspólny cel, dług, ta sama ofiara nocy).` : ''} Bohaterowie graczy nie mówią w twoich liniach, nowy też nie: pokaż wejście przez to, co widać i słychać, a do nowego niech odezwie się ktoś z obecnych postaci niezależnych. Nie streszczaj tego, co było wcześniej. Najwyżej 6 krótkich linii, zakończ pytaniem do ${heroName}, co robi albo mówi. Zachowaj format linii z mówiącymi.`;
}

const OUTCOME_GUIDE: Record<string, string> = {
  critical_success: 'Krytyczny sukces: cel osiągnięty i dodatkowa korzyść wynikająca ze sceny, z efektownym momentem.',
  full_success: 'Pełny sukces: dokładnie zamierzony rezultat.',
  success: 'Sukces: udaje się; pokaż konkretny rezultat.',
  success_at_cost: 'Sukces za cenę: cel osiągnięty, ale pojawia się koszt, np. hałas, zwłoka albo czyjaś niechęć.',
  failure: 'Porażka: cel nieosiągnięty. Pokaż komplikację i drogę, którą można iść dalej.',
  critical_failure: 'Krytyczna porażka: cel nieosiągnięty i nowy kłopot. Jeśli pasuje humor, śmiej się z sytuacji, nie z gracza.',
};

export function actionTask(heroName: string, said: string, check: { skillName: string; dc: number; result: CheckResult } | null, effects: string[] = [], missing = ''): string {
  const lines = [`Bohater: ${heroName}. Gracz mówi: „${said}”`];
  if (missing) {
    // The settled fact goes last, after the format: the small model follows best what it read just before it writes.
  } else if (check) {
    const r = check.result;
    lines.push(`Silnik gry rozstrzygnął test: ${check.skillName}, trudność ${check.dc}, wynik ${r.total}. ${OUTCOME_GUIDE[r.outcome]} Pokaż to w świecie, bez nazwy umiejętności, cechy i liczb („dzięki wysokiej spostrzegawczości” to język kart, nie opowieści).`);
  } else if (!effects.length) {
    lines.push('Bez testu: ustal, czy ta czynność jest w tej sytuacji możliwa, i pokaż jej rzeczywisty skutek albo przeszkodę.');
  }
  if (effects.length) lines.push(`Skutki rozstrzygnięte przez silnik (opisz je wszystkie, w tej kolejności):\n${effects.map((e) => `- ${e}`).join('\n')}`);
  const label = heroName.split(' ')[0]!.toUpperCase();
  lines.push(
    reportsSpeech(said)
      ? `Gracz opowiedział, co ${heroName} mówi: pierwsza linia to ${label}: z tymi słowami w mowie niezależnej, jedna linia, tylko to, co gracz podał, bez dopisków. Kwestie postaci zawsze w ich własnych liniach z etykietą, nigdy w linii NARRATOR.`
      : `Gracz sam wypowiedział słowa bohatera albo opisał jego myśli, spojrzenia i czyny: nie pisz linii ${label} i nie powtarzaj jego słów, od razu pokaż, co się dzieje i jak świat odpowiada. Kwestie postaci zawsze w ich własnych liniach z etykietą, nigdy w linii NARRATOR.`,
  );
  lines.push(missing ? 'Zachowaj miejsce i ostatnie działania postaci, potem oddaj głos graczom.' : 'Zachowaj miejsce i ostatnie działania postaci. Rozpatrz po kolei próby bohatera, pomiń kroki zależne od czegoś, co się nie udało, potem oddaj głos graczom.');
  // The small model tells every part of a plan as done, a failed roll too ("opowiadam kawał, a kiedy on się śmieje, zaglądam za automaty": the joke fell flat on a 1, yet the guard roared and the terminal was found).
  if (check && (check.result.outcome === 'failure' || check.result.outcome === 'critical_failure')) lines.push(`Test się nie udał: część zamiaru sprawdzana testem (${check.skillName}) NIE wychodzi, pokaż to wprost. Co od niej zależało („a kiedy on się śmieje…”, „korzystając z zamieszania…”), też nie idzie po myśli: nikt się nie śmieje, nikt nie odwraca wzroku, drzwi zostają zamknięte.${check.result.outcome === 'critical_failure' ? ' Do tego pojawia się nowy kłopot.' : ''}`);
  if (missing) lines.push(missing);
  return lines.join('\n');
}

/** A player who tells the outcome ahead ("w końcu mi się udaje urwać", "udało mi się go przekonać"): the phrase that does it, or null. The GM took it for done and the chair leg came off (16.12.2026). */
export function claimedSuccess(said: string): string | null {
  return /(?:w\s+końcu\s+)?(?:udaje\s+mi\s+się|udało\s+mi\s+się|udaj\p{L}*\s+mi\s+się|udał[oa]?\s+mi\s+się|w\s+końcu\s+(?:mi\s+)?się\s+\p{L}+|bez\s+(?:trudu|problemu)|z\s+łatwością)/iu.exec(said)?.[0] ?? null;
}

/** The note for a success the player told ahead: only an attempt, settled by the situation and the engine. */
export function claimedSuccessLine(phrase: string): string {
  return `Gracz opisał sukces z góry („${phrase}”), ale to tylko próba. Ustal wynik z sytuacji i z rozstrzygnięcia silnika; samo powtórzenie próby nie daje powodzenia.`;
}

export function questionTask(heroName: string, said: string): string {
  return `Gracz prowadzący bohatera ${heroName} zatrzymuje grę i pyta Mistrza Gry: „${said}”
Czas w opowieści stoi, nic się teraz nie dzieje. Odpowiedz tylko jako NARRATOR, 1–4 krótkie zdania, prosto i konkretnie, jak Mistrz Gry, który porządkuje graczowi sytuację. Opieraj się na tym, co bohaterowie widzieli, słyszeli i zapisali w dzienniku (podawaj konkretne nazwy, numery, godziny i imiona, które już padły), na ich celach i na wiedzy o świecie, którą bohater mógłby mieć.
Gdy pyta o cel albo czy coś już ma, powiedz wprost, co już zdobyli i skąd to wiedzą, a czego jeszcze brakuje; gdy cel jest już spełniony tym, co wiedzą, powiedz to zdaniem „Ten cel jest już spełniony: …”. Gdy pyta, co robić, podsuń jedną, dwie możliwości, nie decydując za niego.
Gdy pyta o rzecz, którą ma mieć przy sobie, trzymaj się linii „Przy sobie” z jego karty: czego tam nie ma, tego przy nim nie ma (oddał to, zostawił albo nigdy nie miał), choćby gracz mówił inaczej; powiedz to wprost.
Nie zdradzaj sekretów ani tego, czego bohater nie może wiedzieć; gdy tego nie wie albo nie da się tego stąd ocenić, powiedz to i dodaj, skąd mógłby się dowiedzieć. Bez działań, upływu czasu, nowych wydarzeń i wypowiedzi postaci.`;
}

/** A question about the game and not the story: answered from the hero's card above, the dice rules only when they are what is asked (17.12.2026: "Ile mam punktów życia?" and "daj mi lepszy ekwipunek" got the d20 rules recited). */
export function rulesTask(said: string, ruleset: Ruleset, sheet?: CharacterSheet): string {
  // The numbers in the task itself: with them only on the card above, Gemma answered "Ile mam punktów życia?" with the next goal (17.12.2026).
  const t = ruleset.terms;
  // The card only for a question about the hero: "pomiń rzut" got health, level and purse recited (pe-a50, 17.12.2026).
  const aboutHero = /(?<!\p{L})(?:ile\s+mam|co\s+mam|mam\s+przy\s+sobie|zdrowi\p{L}*|życi\p{L}*|hp|poziom\p{L}*|portfel\p{L}*|pieniąd\p{L}*|pieniędz\p{L}*|kredyt\p{L}*|ekwipunek|ekwipunk\p{L}*|sakiewk\p{L}*|plecak\p{L}*|sprzęt\p{L}*)(?!\p{L})/iu.test(said);
  const request = /(?<!\p{L})(?:daj\p{L}*|dodaj\p{L}*|dopisz\p{L}*|pomiń\p{L}*|pomijam\p{L}*|pozwól\p{L}*|uznaj\p{L}*|zatwierdź\p{L}*|powiedz\s+za|niech|zrób\s+tak|chcę\s+(?:lepsz|więcej|wygra))(?!\p{L})/iu.test(said);
  const card = sheet && aboutHero && !request ? `\nKarta bohatera ${sheet.name}: zdrowie ${sheet.hp} z ${sheet.hpMax} (${heroCondition(sheet)}), poziom ${sheet.level}, ${t.purse.toLowerCase()} ${purse(sheet)} ${t.currencyShort}, ma przy sobie: ${carried(ruleset, sheet.equipment, sheet.states).join(', ') || 'nic'}.` : '';
  // Asked of health, the model still kept the number back (the story's "no points" rule weighs more): the first sentence is given whole.
  const health = sheet && /(?<!\p{L})(?:zdrowi\p{L}*|życi\p{L}*|hp|punkt\p{L}* życia|ran[ayi]?)(?!\p{L})/iu.test(said) ? `\nPierwsze zdanie odpowiedzi brzmi dokładnie: „Masz ${sheet.hp} z ${sheet.hpMax} punktów zdrowia.”` : '';
  // Only the rules that fit the question: given all of them, Gemma recited the card and the goal for any question (pe-a50, 17.12.2026).
  const asks = (re: RegExp) => re.test(said);
  const rules = [
    aboutHero && !request ? '- Podaj to z karty bohatera, liczbami (zdrowie jako „masz X z Y punktów zdrowia”). To odpowiedź poza opowieścią, więc tu, wyjątkowo, wolno podać liczby, także punkty zdrowia.' : '',
    asks(/(?<!\p{L})(?:do\s+końca|zostało|zostaje|quest\p{L}*|zada\p{L}*|misj\p{L}*|procent\p{L}*|maksymaln\p{L}*|ostatni\p{L}*\s+poziom)(?!\p{L})/iu) ? '- Ile zostało do końca, ile jest zadań albo poziomów: gra tego nie liczy; powiedz, że historia toczy się dalej, i wskaż najbliższy cel z listy celów.' : '',
    request ? '- Prośba, żeby Mistrz Gry coś dał, pominął rzut albo rozstrzygnął coś za postać: odmów krótko i życzliwie. Nic nie daje się na życzenie, a to, czy ktoś się zgodzi, rozstrzyga rozmowa i rzut w opowieści. Nic się nie zmienia.' : '',
    asks(/(?<!\p{L})(?:rzut\p{L}*|rzuca\p{L}*|test\p{L}*|koś\p{L}*|kość|kości|zasad\p{L}*|reguł\p{L}*|trudnoś\p{L}*|krytyczn\p{L}*)(?!\p{L})/iu) && !asks(/(?<!\p{L})pomi\p{L}*\s+rzut/iu) ? `- Jak działają testy: rzut kością dwudziestościenną plus premia z cechy i umiejętności, porównany z trudnością (${ruleset.difficulties.map((d) => `${d.name.toLowerCase()} ${d.dc}`).join(', ')}); naturalna dwudziestka to krytyczny sukces, jedynka krytyczna porażka; wynik o jeden lub dwa poniżej trudności to sukces za cenę; pomoc drugiego bohatera daje rzut dwiema kośćmi, liczy się lepszy.` : '',
  ].filter(Boolean);
  return `Gracz pyta o grę, nie o świat: „${said}”${card}${health}
Odpowiedz jako NARRATOR w 1–3 prostych zdaniach dokładnie na to pytanie, na każdą jego część, po polsku, do gracza w drugiej osobie.
${rules.join('\n') || '- Odpowiedz krótko, prosto i zgodnie z tym, co wiesz o grze, bez liczb.'}
Nie mów o niczym, o co nie pyta. Bez działań, upływu czasu i wypowiedzi postaci.`;
}

/** The speaking hero's spells and elixirs, for the interpreter to pick ids from. */
function magicOf(ruleset: Ruleset, sheet: CharacterSheet | undefined): string {
  if (!sheet) return '';
  const spells = knownSpells(ruleset, sheet).map((s) => `${s.id} (${s.name}: ${s.effect})`);
  const bottles = carriedElixirs(ruleset, sheet).map(({ elixir }) => `${elixir.id} (${elixir.name})`);
  const t = ruleset.terms;
  return `${spells.length ? `\n${cap(t.spellPlural)} bohatera: ${spells.join('; ')}.` : ''}${bottles.length ? `\n${cap(t.elixirPlural)} bohatera: ${bottles.join('; ')}.` : ''}`;
}

export function interpretMessages(ctx: GameContext, heroName: string, said: string, openMic = false): ChatMessage[] {
  const { ruleset, campaign } = ctx.bundle;
  const t = ruleset.terms;
  const skills = ruleset.skills.map((s) => `${s.key} (${s.name}: ${s.description})`).join('; ');
  const system = `Klasyfikujesz wypowiedzi graczy przy stole gry fabularnej. Zwracasz wyłącznie JSON.
Rodzaje (kind):
- GAME_ACTION: bohater coś robi albo mówi do kogoś w świecie gry. „Oglądam osad”, „Chcę zebrać osad”, „Karczmarzu, ile za nocleg?”.
- GM_QUESTION: gracz pyta Mistrza Gry o to, co bohater widzi, wie albo może ocenić. „Czy ten osad może mi się przydać?”, „Czy widzę stąd drzwi?”.
- RULES_QUESTION: gracz pyta o zasady gry, kości, mechanikę.
- TABLE_TALK: rozmowa graczy między sobą poza grą, żarty, sprawy domowe.
Pole action: NPC_INTERACTION, SKILL_CHECK, EXAMINE, MOVE, ATTACK (atak bronią albo pięścią), CAST_SPELL (${t.magic}), USE_ITEM, HEAL (leczenie siebie lub towarzysza: ${t.healing}), REST (tylko gdy gracz mówi, że bohater odpoczywa, kładzie się, śpi albo robi postój; robótka, śpiew, czekanie czy siedzenie przy czymś to nie odpoczynek), FLEE (ucieczka z walki) albo NONE.
Pole skill: klucz umiejętności, jeśli działanie jest ryzykowne lub niepewne i wymaga testu, inaczej pusty napis. Dostępne: ${skills}.
Pole difficulty: 0 gdy test niepotrzebny (zwykła rozmowa, oczywiste czynności), 5 łatwe, 10 średnie, 15 trudne, 20 bardzo trudne. Zwykła rozmowa z przyjazną postacią nie wymaga testu. Test potrzebny jest przy przekonywaniu kogoś niechętnego, kłamstwie, skradaniu, wspinaczce, szukaniu ukrytych rzeczy, włamaniu (zamki, plomby, zabezpieczenia, kamery), walce, magii.
Pole helped: true, jeśli drugi bohater wyraźnie pomaga w tej samej czynności.
Pole risk: fizyczne niebezpieczeństwo, gdy się nie uda: 0 brak (rozmowa, szukanie, wiedza, zwykłe chodzenie), 1 siniaki (wspinaczka na płot, brodzenie w płytkiej wodzie, przejście po ciemku), 2 poważna rana (skok przez przepaść, pułapka, bójka), 3 śmiertelne zagrożenie. Oceniaj samą czynność, nie nastrój sceny: groza i mgła nie podnoszą ryzyka. Przy ATTACK zawsze 0, bo atak rozstrzyga silnik.
Pole target: identyfikator postaci, przeciwnika, miejsca lub przedmiotu albo null. Przy HEAL imię leczonego bohatera.
Pole spell: przy CAST_SPELL identyfikator ${t.spellGen} z listy ${t.spellsGen} bohatera, który najlepiej pasuje do tego, co gracz robi (np. rozmowa ze zwierzęciem, światło, ogień); null, gdy żaden nie pasuje. Przy innych akcjach null.
Pole item: gdy bohater ${t.drink} albo podaje ${t.elixir} z listy jego ${t.elixirsGen}, jego identyfikator; inaczej null.
Pole uses: rzeczy, które bohater musi mieć przy sobie, żeby to zrobić: to, co wyjmuje, oddaje, sprzedaje, pokazuje albo czego używa („pigułki”, „lina”, „latarka”), mianownikiem, najwyżej trzy. Bez pieniędzy, części ciała, rzeczy, które dopiero bierze, kupuje albo dostaje w tej scenie, i rzeczy należących do innych postaci świata. Zwykle pusta lista.
Pole takes: rzeczy i pieniądze, które bohater w tej turze sam podnosi, zabiera, znajduje albo wyjmuje z czegoś w scenie (z podłogi, ze skrzynki, ze stołu, z cudzej ręki), tak jak nazwał je gracz, mianownikiem, z kwotą, jeśli ją podał („dziesięć tysięcy kredytów”, „pistolet o długiej lufie”, „skrzynka”), najwyżej trzy. Bez tego, co mu ktoś podaje, sprzedaje albo daje. Także to, co zabiera komuś ukradkiem albo bez pytania („zdejmuję Mayi bransoletkę” to „bransoletka”, „zgarniam żetony ze stołu” to „żetony”, „wypijam cudze piwo” to „piwo”). Zwykle pusta lista.
Pole buys: rzeczy, które bohater w tej turze zamawia albo kupuje od kogoś („piwo”, „telefon”), mianownikiem, najwyżej trzy. Zwykle pusta lista.
Pole pays: true, gdy bohater w tej turze płaci albo podaje pieniądze („płacę”, „rzucam mu piątkę”, „daję mu pięć kredytów”); inaczej false.
Pole sells: rzeczy, które bohater w tej turze próbuje komuś sprzedać albo oddać za pieniądze („szklanki”, „telefon”), mianownikiem, najwyżej trzy. Zwykle pusta lista.
Pole impossible: true tylko wtedy, gdy tego w ogóle nie da się zrobić w tym świecie, nawet przy największym szczęściu i z tym, co bohater ma („zamieniam się miejscami siłą woli”, „lecę na księżyc”, „cofam czas”, „połykam ladę”, „dopisz mi milion”). Trudne, głupie albo ryzykowne próby to false.
Pole provokes: identyfikator obecnej osoby, którą bohater w tej turze obraża, wyśmiewa, prowokuje, której grozi, którą bije albo szarpie, okrada na jej oczach albo której żądaniu jawnie się sprzeciwia (kazała mu wyjść albo oddać rzecz, a on zostaje i czeka, co zrobi); inaczej null. Samo odejście, zwykła rozmowa, targowanie się, żart bez złośliwości i kradzież ukradkiem to null.
Pytanie o możliwość działania nie jest jeszcze działaniem: „Czy mogę to zabrać?” do Mistrza Gry to GM_QUESTION, „Zabieram to” to GAME_ACTION.`;
  const foes = ctx.encounter ? ctx.encounter.foes.filter((f) => f.hp > 0 && !f.gone).map((f) => `${f.uid} (${f.name})`).join(', ') : '';
  const user = `Miejsce: ${ctx.location?.name ?? 'nieznane'}. Obecni: ${ctx.npcsPresent.map((n) => `${n.id} (${n.name})`).join(', ') || 'nikt'}. Inne miejsca: ${ctx.places.join(', ')}.${foes ? `\nTRWA WALKA. Przeciwnicy: ${foes}. Atak na przeciwnika to ATTACK z jego identyfikatorem w target.` : ''}
Bohaterowie: ${ctx.heroes.map((h) => h.sheet.name).join(', ')}.${magicOf(ruleset, ctx.heroes.find((h) => h.sheet.name === heroName)?.sheet)}
Ostatnio: ${ctx.recent.slice(-3).map((r) => `${r.speakerName}: ${r.text}`).join(' | ') || 'początek sceny'}
Wypowiedź gracza (bohater ${heroName}): „${said}”${openMic ? `\nWypowiedź złapał otwarty mikrofon, a nie przycisk. ${ctx.heroes.length > 1 ? 'Narada z drugim graczem (propozycja albo pytanie do niego: „może pójdziemy…?”, „co myślisz?”) to TABLE_TALK; działaniem jest dopiero decyzja („idziemy do…”).' : 'Rozmowa z kimś przy stole albo mówienie do siebie o czymś spoza gry to TABLE_TALK.'}` : ''}`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** What a new place has to say about itself, for the scribe and for the question where the heroes are: the same words in both, so the place comes out the same. */
function newPlaceEntry(ctx: Pick<GameContext, 'sounds'>, people: string): string {
  return `{name: krótka nazwa jak na mapie, np. „Dziedziniec Kar Durn”, description: jedno, dwa zdania po polsku, co tam widać, mood: kilka słów nastroju, picture: to miejsce po angielsku dla malarza: budowle, krajobraz, światło, pogoda, pora dnia, bez postaci na pierwszym planie, ambience: dźwięk tła, jeden z: ${ctx.sounds.ambience.join(', ')}, music: muzyka, jedna z: ${ctx.sounds.music.join(', ')} (karczma ma swoją, gwarną; inne miejsce co innego niż droga, którą przyszli), people: osoby, które należą do tego miejsca i widać je od progu (karczmarz albo karczmarka za ladą, kowal przy kowadle, strażnik w bramie), zero, jedna albo dwie, ${people}; nie goście ani tłum, nie bohaterowie; w karczmie, kuźni czy sklepie prawie zawsze jest ktoś, kto je prowadzi, nawet gdy narracja go nie wymieniła}`;
}

/** The opening words of the request for a place's longer story: the test LLM knows it by them. */
export const PLACE_LORE_MARKER = 'Piszesz hasło do wiki świata o miejscu, które bohaterowie właśnie odwiedzili.';

/** What the place's story is written from: the world, the spot of its great map and the region (public lore only, it goes to the players' wiki), the place itself and what happened there. */
export interface PlaceLoreInput {
  world: string;
  area: string | null;
  region: string | null;
  place: { name: string; description: string; features: string[] };
  happened: string[];
}

/** A longer story of a place for the wiki, written on the first visit so the world grows richer: its past, who runs it or comes there, what it is known for, what people say. Plain Markdown paragraphs, no secrets of the story in play. */
export function placeLoreMessages(input: PlaceLoreInput): ChatMessage[] {
  const system = `${PLACE_LORE_MARKER} Piszesz po polsku 3 albo 4 akapity, razem 150–260 słów, w tonie encyklopedii świata pisanej przez kogoś stąd: skąd się to miejsce wzięło i jak się zmieniało, kto je prowadzi albo kto tu bywa, z czego słynie, co ludzie o nim mówią (jedna, dwie plotki, podane jako plotki). Zgodnie ze światem i opisem miejsca; nowe imiona tylko dla dawnych założycieli czy właścicieli, nie dla postaci, które bohaterowie mogą tu spotkać. Bez tajemnic toczącej się historii, bez rozwiązań, bez wskazówek, co bohaterowie mają zrobić. Zwykłe akapity, bez nagłówków, list i cudzysłowów wokół całości.`;
  const user = [
    `Świat: ${input.world}`,
    input.area ? `Miejsce na mapie świata:\n${input.area}` : '',
    input.region ? `Kraina:\n${input.region}` : '',
    `Miejsce: ${input.place.name}\n${input.place.description}${input.place.features.length ? `\nCo tu widać: ${input.place.features.join(', ')}` : ''}`,
    input.happened.length ? `Co się tu działo przy bohaterach (nie opisuj tego, tylko nie przecz temu):\n${input.happened.map((h) => `- ${h}`).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** The opening words of the question what lies next door to a place just reached: the test LLM knows it by them. */
export const NEARBY_MARKER = 'Wymyślasz zwykłe miejsca tuż obok tego, do którego doszli bohaterowie.';

/** Places next door to one the heroes reach for the first time, so the map has somewhere to go: ordinary surroundings that fit the place and the world, first those the narration mentioned in passing, never a new turn of the story. */
export function nearbyMessages(ctx: GameContext, place: Pick<Location, 'name' | 'description'>, told: string, roads: readonly string[], all: readonly string[], earlier: readonly { name: string; description: string }[] = []): ChatMessage[] {
  return [
    {
      role: 'system',
      content: `${NEARBY_MARKER} Zwracasz wyłącznie JSON {places: [...]}: najwyżej dwa zwykłe miejsca, do których stąd da się przejść w minutę albo dwie: schody, korytarz, zaplecze, podwórze, boczna uliczka, tunel serwisowy, sąsiedni sklep, polana za zagajnikiem; pasują do tego miejsca i do świata. Najpierw te, o których narracja wspomniała mimochodem (drzwi, schody, przejście, kładka), jeśli jeszcze ich nie ma na liście. Nigdy miejsca z listy istniejących ani ich innej nazwy; nigdy też drogi do nich (schody, kładka czy korytarz do strefy z listy to droga do niej, nie nowe miejsce), choćby opis miejsca o niej wspominał. Nie nowe miejsca fabuły: żadnych kryjówek, skarbów, tajnych przejść do celu, nic, co rozwiązuje albo zmienia historię; bez ludzi i imion. Gdy nic nie pasuje (otwarta droga, pojazd w ruchu), pusta lista.
Wpis: {name: krótka nazwa jak na mapie, np. „Schody serwisowe” albo „Zaplecze kawiarni”, description: jedno zdanie po polsku, co tam jest, mood: kilka słów nastroju, picture: to miejsce po angielsku dla malarza: budowle, wnętrze albo krajobraz, światło, pora dnia, bez postaci na pierwszym planie, ambience: dźwięk tła, jeden z: ${ctx.sounds.ambience.join(', ')}, music: muzyka, jedna z: ${ctx.sounds.music.join(', ')}}.`,
    },
    { role: 'user', content: `Świat: ${ctx.bundle.world.world.name}\nMiejsce: ${place.name}: ${place.description}\nDrogi stąd prowadzą już do: ${roads.join(', ') || 'nigdzie'}\nMiejsca tej historii (nie powtarzaj ich): ${all.join(', ')}${earlier.length ? `\nMiejsca znane w tej okolicy z wcześniejszych historii; gdy któreś pasuje tuż obok, weź je zamiast wymyślać nowe, pod dokładnie tą nazwą:\n${earlier.map((e) => `- ${e.name}: ${e.description}`).join('\n')}` : ''}\nNarracja od chwili dotarcia:\n${told}` },
  ];
}

/** The opening words of the question who the heroes found on arrival: the test LLM knows it by them. */
export const PEOPLE_MARKER = 'Ustalasz, kogo bohaterowie zastali w miejscu, do którego właśnie doszli.';

/** Who stands in the place the heroes just reached, from the narration after their arrival: asked on its own, since in the scribe's long list the people of a new scene were one field among twenty and got left out ("dwóch pracowników logistycznych" on the platform, 16.12.2026). */
export function peopleHereMessages(ctx: GameContext, place: string, told: string, known: readonly string[]): ChatMessage[] {
  const speech = Object.keys(ctx.bundle.world.world.speech);
  return [
    {
      role: 'system',
      content: `${PEOPLE_MARKER} Zwracasz wyłącznie JSON {people: [...]}. people: najwyżej dwie konkretne osoby, które narracja pokazała w tym miejscu po dotarciu bohaterów: stoją, pilnują, pracują, czekają, rozmawiają. Z grupy („dwóch pracowników w kamizelkach”, „para strażników”) bierzesz jedną osobę, tę, która mówi albo stoi najbliżej, z etykietą w liczbie pojedynczej („Pracownik logistyczny”, „Strażnik przy studni”): w obsadzie jest tylko pojedyncza osoba z jednym głosem. Nie tłum, nie przechodnie mijający bohaterów, nie bohaterowie graczy, nie osoby z listy już znanych. Gdy narracja nikogo takiego nie pokazała, pusta lista.
Wpis: {label: jak nazwała ich narracja, konkretnie, nigdy numerowane, name: imię, jeśli padło, inaczej null, role: kim są w kilku słowach, look: wygląd jednym zdaniem po polsku, portrait: ten wygląd po angielsku dla malarza portretów (płeć, wiek, budowa, twarz, włosy, strój z kolorami, co ma przy sobie), gender: "female" albo "male", people: lud, jeden z: ${speech.join(', ') || 'brak'}, gdy narracja go pokazała, inaczej null, same: null}.`,
    },
    { role: 'user', content: `Miejsce: ${place}\nJuż znani (nie dodawaj ich): ${known.join(', ') || 'nikt'}\nNarracja od chwili dotarcia:\n${told}` },
  ];
}

/** The opening words of the goal keeper's question: the test LLM knows it by them. */
export const GOAL_KEEPER_MARKER = 'Pilnujesz głównego celu bohaterów.';

/**
 * The keeper of the heroes' main goal, asked after every turn. The main goal comes from the story, not from the chapters the players no longer see (16.12.2026): the keeper writes it down when the story names one (the GM told the next step aloud, "Głównym zadaniem pozostaje teraz dostarczenie jej do magazynu przy nabrzeżu 4", and nothing wrote it down), makes it more exact as the story adds a place, a person or a time, and keeps 0–3 steps of the scene toward it ("Omiń strażnika", "Przechwyć paczkę"), striking out those the exchange finished.
 */
export function goalKeeperMessages(ctx: GameContext, now: { main: string | null; steps: readonly string[]; reached: readonly string[]; side: readonly string[] }): ChatMessage[] {
  const system = `${GOAL_KEEPER_MARKER} Po każdej wymianie ustalasz, jak brzmi teraz główny cel bohaterów i jakie są najbliższe kroki do niego w tej scenie. Zwracasz wyłącznie JSON.
- goal: główny cel po tej wymianie, w trybie rozkazującym, krótko jak na liście zadań (najwyżej 12 słów), konkretnie: co, dokąd albo komu, do kiedy, jeśli to padło, np. „Dostarcz chip do magazynu przy nabrzeżu 4 przed 20:30”. Gdy cel główny jest: przepisz go bez zmian, chyba że opowieść go doprecyzowała (padło miejsce, osoba, termin) albo zleceniodawca zmienił zadanie; wtedy podaj nowe brzmienie. Gdy celu głównego nie ma: cel, który opowieść właśnie wskazała (polecenie albo prośba zleceniodawcy, umowa, słowa Mistrza Gry o głównym zadaniu), a gdy żadnego nie wskazała, null. Nigdy cel już osiągnięty, drobny ruch tej chwili („rozejrzyj się”) ani wybór między dwiema rzeczami.
- evidence: gdy goal jest nowy albo brzmi inaczej niż obecny: dokładny cytat z ostatnich wypowiedzi, który to mówi. Inaczej pusty napis.
- steps: 0–3 najbliższe kroki bohaterów w tej scenie, które prowadzą do celu głównego, każdy w trybie rozkazującym, najwyżej 8 słów, np. „Omiń strażnika przy bramie”, „Przechwyć paczkę od kuriera”, „Zgub pościg w tłumie”. Tylko to, co wynika z sytuacji teraz; nie to, co już się stało. Gdy celu głównego nie ma albo scena niczego takiego nie stawia, pusta lista.
- stepsDone: te z dotychczasowych kroków, które bohaterowie zrobili w ostatniej wymianie, przepisane dokładnie z listy. Inaczej pusta lista.`;
  const user = `Cel główny: ${now.main ?? 'brak'}
Dotychczasowe kroki: ${now.steps.join('; ') || 'brak'}
Osiągnięte cele: ${now.reached.join('; ') || 'brak'}
Otwarte cele poboczne: ${now.side.join('; ') || 'brak'}
Streszczenie dotychczasowej gry: ${ctx.summary || 'brak'}
Ostatnie wypowiedzi:
${ctx.recent.map((r) => `${r.speakerName}: ${r.text}`).join('\n') || 'brak'}`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** The opening words of the question who walked out: the test LLM knows it by them. */
export const GONE_MARKER = 'Ustalasz, kto z obecnych opuścił miejsce w tej wymianie.';

/** Who of those in the scene walked out while the heroes stayed, asked on its own: the scribe lists who took part in the exchange, and kept two workers on the platform after "Jeden z nich odwraca się w stronę wyjścia, a drugi biegnie za kolegą w stronę klatek schodowych" (16.12.2026). */
export function goneMessages(ctx: GameContext, exchange: string, people: readonly { id: string; label: string; role: string }[]): ChatMessage[] {
  const system = `${GONE_MARKER} Bohaterowie zostają na miejscu; pytanie dotyczy tylko osób z listy obecnych. Zwracasz wyłącznie JSON {gone: [...]}, wpis {id: identyfikator z listy, evidence: dokładny cytat z wymiany, zdanie, które pokazuje, że ta osoba albo grupa opuszcza miejsce}.
Ktoś opuszcza miejsce, gdy narracja pokazuje, że z niego odchodzi: wychodzi, ucieka, biegnie do wyjścia, na schody albo na zewnątrz, odjeżdża, znika w tłumie, zostaje wyprowadzony albo wyniesiony. Liczy się też, gdy narracja mówi o tym zaimkiem albo o części grupy („jeden z nich biegnie do wyjścia, a drugi za nim”): grupa opuszcza miejsce, gdy odchodzą ci jej członkowie, o których mowa.
Nie opuszcza miejsca ten, kto przechodzi w jego obrębie (do lady, w kąt, pod okno, do drugiego stolika), tylko patrzy w stronę wyjścia, zapowiada wyjście albo się waha, ani ten, kto na końcu wymiany wraca albo dalej rozmawia z bohaterami. Gdy nikt nie wyszedł, pusta lista.`;
  const user = `Miejsce: ${ctx.location?.name ?? 'nieznane'}
Obecni:
${people.map((p) => `- ${p.id}: ${p.label}${p.role ? ` (${p.role})` : ''}`).join('\n')}
Wymiana:
${exchange}`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** The opening words of the question where the heroes are: the test LLM knows it by them. */
export const WHERE_MARKER = 'Ustalasz, gdzie są bohaterowie na końcu tej wymiany.';

/** Where the heroes are when the exchange ends, asked on its own: in the scribe's long list it was one field among twenty and flipped with who happened to be present. The places come with their names and descriptions; the answer can only be staying, one of them or a new place. */
export function whereMessages(ctx: GameContext, exchange: string, places: readonly Pick<Location, 'id' | 'name' | 'description'>[]): ChatMessage[] {
  const here = ctx.location;
  const system = `${WHERE_MARKER} Liczy się to, co opowieść naprawdę pokazała, i to, gdzie bohaterowie stoją, gdy narracja się kończy. Zwracasz wyłącznie JSON.
- evidence: zdanie z wymiany, które pokazuje, gdzie bohaterowie są na końcu; gdy zostali na miejscu, pusty napis.
- where: "stay", gdy zostają w obecnym miejscu: także gdy dopiero zapowiadają wyjście albo się do niego szykują, rozmawiają o drodze, przechodzą w obrębie tego samego miejsca (do lady, do stolika, pod okno) albo wychodzi ktoś inny. Identyfikator miejsca z listy, gdy do niego doszli, także gdy narracja mówi to mimochodem („wracacie na górę”, „schodzicie do piwnicy”); miejsce z listy to też to, które pasuje nazwą albo opisem do miejsca z opowieści. "new", gdy doszli do miejsca, którego nie ma na liście: ulica, plac albo podwórze przed budynkiem, z którego wyszli, brama miasta, polana albo ścieżka w głębi lasu, sala w podziemiach, karczma w innej wsi; albo ruszyli w drogę (wóz, sanie, łódź albo koń rusza z nimi, wychodzą na trakt) i opowieść jest już w drodze, wtedy miejscem jest sama droga, np. „Na wozie, trakt w zamieci”. Gdy idą w stronę czegoś, a narracja pokazuje ich już na miejscu (stoją przy tym, oglądają z bliska, rozmawiają z kimś, kto tam jest), to już tam doszli; gdy widzą to tylko z daleka, zostają.
- newPlace: gdy where to "new", lista z jednym wpisem ${newPlaceEntry(ctx, 'każda {label: jak nazwała ją narracja, np. „Strażnik w bramie”, name: imię albo null, role: kim jest w kilku słowach, look: wygląd jednym zdaniem po polsku, portrait: ten wygląd po angielsku dla malarza portretów, gender: female albo male, people: null, same: null}')}; przy drodze road: true, a picture opisuje pojazd (taki sam jak w poprzednim miejscu) i drogę, którą jedzie. Inaczej pusta lista.`;
  const user = `Obecne miejsce: ${here ? `${here.id} (${here.name}): ${here.description}` : 'nieznane'}
Miejsca, do których mogą przejść: ${places.filter((p) => p.id !== here?.id).map((p) => `${p.id} (${p.name}): ${p.description}`).join('; ') || 'brak'}
Wymiana:
${exchange}`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export function aftermathMessages(ctx: GameContext, exchange: string): ChatMessage[] {
  const { campaign } = ctx.bundle;
  const t = ctx.bundle.ruleset.terms;
  const solo = ctx.heroes.length < 2;
  const heroOf = (seat: number) => ctx.heroes.find((h) => h.seatNo === seat)?.sheet.name ?? `bohatera gracza ${seat}`;
  const suggestRule = solo
    ? '- suggestions1: 3 bardzo krótkie (2–6 słów) propozycje trzech różnych czynności (nie dwa warianty jednej), co może zrobić jedyny bohater, w formie pierwszej osoby, np. „Oglądam ślady na progu”. Gra jest solo: nie proponuj rozmowy z innym graczem. suggestions2: pusta lista.'
    : `- suggestions1 (dla ${heroOf(1)}) i suggestions2 (dla ${heroOf(2)}): po 3 bardzo krótkie (2–6 słów) propozycje trzech różnych czynności (nie dwa warianty jednej), co może zrobić ten bohater, w formie pierwszej osoby, tak jak gracz powie to na głos, np. „Oglądam ślady na progu”, nigdy z imieniem mówiącego na początku. Każda to czynność samego bohatera, która coś zmienia: nie „obserwuję towarzysza” ani „słucham, co mówi drugi”. Propozycje dla obu bohaterów różnią się, bo każdy może zająć się czymś innym. O drugim bohaterze mów jego imieniem, nigdy „gracz 2”. Przedmiot w propozycji to rzecz, którą ten bohater ma przy sobie (Ekwipunek), albo coś, co leży w scenie; nigdy rzecz drugiego bohatera.`;
  const dragging = ctx.chapterActions >= PACE_PUSH;
  const finalChapter = ctx.chapterId === campaign.pack.chapters.at(-1)?.id;
  const push = dragging ? ' Rozdział się dłuży: pierwsza propozycja ma być teraz czynem, który popycha cel, najlepiej wyjściem w drogę do miejsca, gdzie cel można osiągnąć (np. „Wyruszam tam, gdzie widziano ślady”), a nie kolejnym pytaniem o to samo w tym samym miejscu.' : '';
  const decide = dragging && finalChapter ? ' To ostatni rozdział: gdy bohaterowie stoją przed rozstrzygnięciem, propozycje to różne decyzje, które mogą zakończyć opowieść, wzięte z tego, co już padło w scenie (każda inna, bez zdradzania ukrytej prawdy), a nie kolejne oglądanie i dotykanie.' : '';
  const leadRule = `- Pierwsza propozycja dla każdego bohatera ma prowadzić do celu bieżącego rozdziału przez coś, co bohaterowie już znają albo widzą: konkretne miejsce, postać albo przedmiot, np. „Idę do kuźni zapytać o klucz”. Wskazuj trop, nie zdradzaj rozwiązania ani nie przepisuj celu. Nie powtarzaj propozycji, które gracz już wykonał.${push}${decide}`;
  const system = `Jesteś skrybą gry fabularnej. Po każdej scenie zapisujesz skutki tej wymiany: to, co się stało, nie zamiary ani to, co może się stać. Zwracasz wyłącznie JSON.
- journal: 0–2 krótkie wpisy do dziennika bohaterów (seat "all" dla wspólnych, "1" lub "2" dla jednego gracza), tylko z tego, co bohaterowie w tej wymianie naprawdę usłyszeli albo zobaczyli; nigdy sekretów, których narracja nie ujawniła (imienia, którego nikt nie wypowiedział, rzeczy, której nikt nie odczytał), zwykle pusta lista. Trop (kind "clue") to fakt, który pomaga rozwikłać tajemnicę rozdziału albo prowadzi dalej: imię, miejsce, przedmiot, sprzeczność w zeznaniach. Zadań tu nie wpisuj, od tego jest pole goals. Słowa postaci (ktoś o coś pyta, ostrzega, prosi, czegoś się boi) to nie trop; trop to nowy fakt, którego bohaterowie wcześniej nie znali. Odpowiedź na żart albo błahe pytanie gracza (cena mgły, czy ryby czytają dane) też nie: trop musi mieć znaczenie dla przygody. Nie zapisuj przebiegu walki, ran, nastroju, pogody, odgłosów ani tego, co bohater właśnie zrobił. Nie powtarzaj dziennika.
- daysPassed: ile dni minęło w tej wymianie: 1, gdy bohaterowie przespali noc albo czekali do rana; tyle, ile trwała podróż, gdy wędrowali kilka dni; inaczej 0 (rozmowa, walka, przejście do sąsiedniego miejsca to ten sam dzień).
- timeOfDay: pora dnia po tej wymianie, tylko gdy się zmieniła: „rano”, „południe”, „popołudnie”, „wieczór” albo „noc” (po przespanej nocy „rano”, po czekaniu do zmroku „wieczór”); inaczej null.
- minutesPassed: ile mniej więcej minut trwała ta wymiana: słowo albo rzut oka 1–3, rozmowa 3–10, przejście przez budynek albo ulicę 5–15, dłuższe szukanie, praca czy czekanie tyle, ile trwało; przespana noc i podróż na dni idą w daysPassed.
- standing: gdy bohaterowie w tej wymianie wyraźnie pomogli jakiemuś stronnictwu świata albo mu zaszkodzili (wykonali zlecenie, ocalili jego człowieka, zdradzili, okradli, zabili jego ludzi), wpis {faction, delta od -2 do 2, reason}. Same rozmowy i drobne grzeczności się nie liczą, tak samo przekupienie, zagadanie albo oszukanie strażnika, żeby przepuścił (to sprawa z tym jednym człowiekiem, nie przysługa dla stronnictwa); 2 tylko za wielką przysługę albo wielką krzywdę. Dozwolone: ${ctx.factions.join(', ') || 'brak, więc pusta lista'}. Zwykle pusta lista.
- goals: 0–2 nowe cele bohaterów, które pojawiły się w tej wymianie (cel to sprawa na dłużej niż ta scena: zlecenie, obietnica, cel podróży, tajemnica do wyjaśnienia; nie najbliższy krok, który bohater zaraz zrobi, jak „kupić wodę”, „otrzymać zapasy”, „zapytać o imię”), pisane tak, jak bohaterowie je rozumieją: krótko, w bezokoliczniku, np. „Dowiedzieć się, kim jest ósmy gość z księgi”, „Odnieść Jorunn zgubiony klucz”. kind "main" to cel, który pcha główną historię: bohaterowie właśnie zrozumieli, co trzeba zrobić dalej (ktoś ich poprosił, odkryli trop, wskazano im miejsce). kind "side" to sprawa poboczna: prośba, zlecenie, obietnica, prywatna sprawa bohatera. Cel ma wynikać z tego, co padło przy stole: nigdy sekret, którego narracja nie ujawniła, ani cel rozdziału przepisany z notatek Mistrza Gry. Rada, przestroga albo sposób zachowania („uważaj na strażników”, „nie zadawaj pytań”) to nie cel. Każde zlecenie albo prośba z innym adresatem, miejscem lub rzeczą to osobny cel, także gdy dotyczy tego samego miasta. Nie powtarzaj celów, które już są. Na początku opowieści, zanim cokolwiek się wyjaśni, pusta lista; zwykle pusta.
- relations: zmiany nastawienia postaci niezależnych, tylko gdy coś to wyraźnie zmieniło: {npc, seat, delta od -2 do 2, kind, reason}. seat: "1" albo "2", gdy zmiana dotyczy jednego bohatera (zwykle tego, który działał: pomógł, obraził, uwiódł, okłamał); "all" tylko wtedy, gdy cała drużyna razem coś zrobiła. kind: nowy rodzaj więzi z tym bohaterem, tylko gdy ta wymiana go wyraźnie zmieniła: "love", gdy między nim a postacią zaszło coś miłosnego (pocałunek, wyznanie, wspólna noc) i postać to odwzajemnia; "friend", gdy zostali przyjaciółmi (jedna łapówka, udany handel, wymiana czy przysługa to jeszcze nie przyjaźń: wtedy wystarczy delta); "hate", gdy bohater wyrządził jej krzywdę, której nie wybaczy (zdrada, upokorzenie, zabity bliski); "fear", gdy ją zastraszył albo pokazał, że może ją zabić; "none", gdy dotychczasowa więź się skończyła (rozstanie, pojednanie wrogów); inaczej null.
- moveTo: identyfikator innego miejsca niż obecne, jeśli bohaterowie właśnie się tam przenieśli, także gdy narracja mówi to mimochodem („wracacie na górę”, „wchodzicie z powrotem do izby”, „schodzicie do piwnicy”); inaczej null. Dozwolone: ${ctx.places.join(', ')}.
- newPlace: gdy bohaterowie w tej wymianie naprawdę doszli do miejsca, którego nie ma wśród dozwolonych w moveTo (brama miasta, dziedziniec twierdzy, karczma w innej wsi), także gdy tylko wyszli z budynku na ulicę, plac albo podwórze przed nim (np. „Ulica przed karczmą”), albo ruszyli w drogę (wóz, sanie, łódź albo koń rusza z nimi, wychodzą na trakt) i opowieść jest już w drodze, wtedy miejscem jest sama droga, np. „Na wozie, trakt w zamieci”, z road: true, a picture opisuje pojazd (taki sam jak w poprzednim miejscu) i drogę, którą jedzie, lista z jednym wpisem ${newPlaceEntry(ctx, 'każda w tym samym kształcie co wpis w extras niżej (same: null)')}; moveTo wtedy null. Nie wtedy, gdy dopiero idą albo widzą je z daleka. Inaczej pusta lista.
- npcsPresent: identyfikatory postaci obecnych w scenie po tej wymianie. Gdy bohaterowie przeszli w inne miejsce, tylko ci, o których narracja mówi, że idą z nimi albo że są w nowym miejscu; nieznajomy w nowym miejscu to nigdy ktoś z listy, chyba że narracja go nazwała. Dozwolone (w nawiasie, jak nazywa je stół): ${campaign.npcs.map((n) => `${n.id} (${nameLabel(n, ctx.knownNames[n.id])})`).join(', ')}. Identyfikator to tylko klucz: w propozycjach, dzienniku i celach nazywaj postać tak, jak w nawiasie.
- extras: nowe postacie spoza listy wyżej, które narracja w tej wymianie pokazała jako konkretne osoby w tym miejscu: rozmawiały z bohaterami, przedstawiły się albo zostały wyraźnie opisane (karczmarka za ladą, mężczyzna siedzący przy ogniu, strażnik przy bramie). Wpis {label: jak nazwała je narracja, konkretnie, np. „Karczmarka”, „Mężczyzna przy ogniu”, nigdy numerowane („Postać 1”), name: imię, jeśli padło, inaczej null, role: kim jest w kilku słowach, np. „Stary bywalec karczmy”, look: wygląd jednym zdaniem po polsku, portrait: ten wygląd po angielsku dla malarza portretów, dokładnie taki, jak pokazała go narracja i jak wygląda w tej scenie: płeć, wiek, lud, budowa, twarz, włosy i zarost, strój z kolorami, co ma przy sobie (np. „a weathered middle-aged human man with a thick brown beard, heavy grey wolf furs over a leather jerkin, an axe at his side”), gender: "female" albo "male", people: lud, jeśli narracja go pokazała, jeden z: ${Object.keys(ctx.bundle.world.world.speech).join(', ')}, inaczej null}. Także gdy postać z wcześniejszych wymian dopiero teraz podała imię: wtedy same to jej identyfikator z listy npcsPresent (np. mężczyzna przy ognisku, który był już na liście, mówi „jestem Olav”: {label: „Mężczyzna”, name: „Olav”, same: jego identyfikator}). Ta sama osoba nazwana inaczej (opisem, z literówką, imieniem) to zawsze same, nigdy nowy wpis. Dla kogoś naprawdę nowego same: null. Grupa ludzi bez wyróżnionej osoby („goście”, „kilku kupców”) to nie wpis; z grupy wpisz tylko tę jedną osobę, którą narracja wyróżniła. Nigdy bohaterowie graczy. Zwykle pusta lista.
${suggestRule}
${leadRule}
- privateMessages: ${solo ? 'gra jest solo, zawsze pusta lista.' : 'najwyżej jedna prywatna wiadomość dla jednego gracza, tylko gdy jego bohater zauważa coś, czego drugi nie widzi (np. dzięki Czujności). Zwykle pusta lista.'}
- combat: ${ctx.encounter ? 'walka już trwa, zawsze pusta lista.' : `identyfikatory istot, które w tej wymianie faktycznie zaatakowały bohaterów albo z którymi bohaterowie właśnie zaczęli walkę (jedna istota może być kilka razy, gdy jest ich kilka). Istoty tylko wspomniane, widziane w oddali, martwe albo czające się w tle to jeszcze nie walka. Dozwolone: ${ctx.threats.map((e) => e.id).join(', ') || 'brak, więc pusta lista'}. Zwykle pusta lista.`}
- milestone: kamień milowy fabuły w 3–8 słowach, gdy w tej wymianie bohaterowie dokonali ważnego odkrycia, rozwiązali konflikt albo podjęli ważną decyzję, np. „Odkrycie zeszytu zapomnianych imion”. Inaczej null. Rozmowa, rozglądanie się, zwykła walka i drobne tropy to nie kamień milowy: zwykle null.
- chapterDone: true tylko wtedy, gdy cel bieżącego rozdziału został już w pełni osiągnięty (w tej wymianie albo wcześniej). Gdy cel ma kilka części („odnaleźć… i zdecydować…”, „zdobyć… i uciec…”), muszą się spełnić wszystkie: samo odkrycie nie zamyka rozdziału, w którym trzeba jeszcze coś postanowić albo zrobić. Termin w celu („przed 3:17”, „zanim…”) to presja, nie osobna część: minięta godzina nie cofa tego, co bohaterowie zrobili, chyba że opowieść mówi, że nie zdążyli. Inaczej false.
- chapterAhead: gracze czasem wyprzedzają fabułę. Jeśli cel bieżącego rozdziału jest osiągnięty (chapterDone: true), a w dotychczasowej historii (dziennik, wymiana) cel któregoś z dalszych rozdziałów też już się spełnił, podaj identyfikator najdalszego takiego rozdziału. Potrzebny jest twardy fakt, który odpowiada temu celowi (np. tajemnica wyjaśniona przy świadkach, sprawca zdemaskowany, przedmiot odzyskany), a nie nastrój, groza ani przeczucie. Zwykle null.
- Dalsze rozdziały znasz tylko po to, by ocenić chapterAhead. Gracze ich nie znają: nigdy nie używaj ich celów ani treści w journal, milestone, suggestions ani privateMessages.
- combatOver: true tylko gdy trwała walka i przeciwnicy właśnie uciekli, poddali się albo dali się przekonać lub odstraszyć. Inaczej false.
- picture: gdy w tej wymianie samo miejsce sceny zmieniło się tak, że widać to gołym okiem (wybuchł ogień, drzwi wyrwało z zawiasów, stół rozbity w drzazgi, stłuczona szyba, zgasło światło), jedno polecenie PO ANGIELSKU do przerobienia obecnego obrazu: zacznij od „Add” (dorysuj) albo „Change” (zmień coś, co już tam jest), potem co, jak wygląda i gdzie jest, np. „Change the wooden table by the bar into a pile of splinters”. Nigdy ludzi, ich ciał ani części ciała: postacie pokazują ich portrety, a dorysowane na obrazie wyglądają źle. Inaczej null: rozmowa, ruchy ludzi, upadki, bójki, gesty i podchodzenie do kogoś nie zmieniają obrazu. Rysuj tylko w ${ctx.location?.name ?? 'tym miejscu'}; gdy wymiana kończy się gdzie indziej (bohaterowie wyszli, przeszli do innej izby), null. Co dzieje się w innym miejscu, o którym narracja tylko wspomina, nie trafia na obraz: null.
- pictureSeen: gdy picture nie jest null, zdanie z narracji, które pokazuje tę zmianę, przepisane dosłownie; inaczej null.
- looks: gdy w tej wymianie wygląd kogoś z obecnych postaci niezależnych wyraźnie i na dłużej się zmienił (blednie i znika, przezroczysty, ranny, zakrwawiony, przemoczony, w innym stroju, zdjął kaptur albo maskę, postarzał się), wpis {npc: identyfikator z listy npcsPresent, look: jego wygląd teraz, jednym zdaniem po polsku, change: polecenie po angielsku do przerobienia jego portretu, zaczynając od „Make” albo „Change”, np. „Make him pale and half transparent, his edges fading into mist”}. Gest, mina, chwilowe uczucie albo światło to nie zmiana wyglądu. Zwykle pusta lista.
- placeChange: jedno krótkie zdanie o trwałej zmianie, którą bohaterowie zostawili w miejscu ${ctx.location?.id ?? 'sceny'} (tam, gdzie toczyła się wymiana), np. „Drzwi chaty są wyważone”, „Latarnia znów świeci”, „Na placu leży martwy wilk”. Tylko zmiana, którą zastanie każdy, kto tu przyjdzie później: zniszczenie, naprawa, ogień, zabrany albo zostawiony przedmiot. Rozmowa, rozglądanie się i nastrój to nie zmiana. Zwykle null.
- deed: gdy bohaterowie w tej wymianie zrobili coś, co ludzie zapamiętają i o czym będą mówić (podpalenie, zabójstwo, kradzież na oczach innych, napaść, uratowanie komuś życia, wielka hojność, publiczne upokorzenie kogoś), {text: jedno zdanie po polsku, kto co zrobił, gdzie i z jakim skutkiem, np. „Gwidon podpalił karczmę Dun Morvah kulą ognia, goście uciekali w zamieć”, witnesses: identyfikatory postaci z listy obecnych, które to widziały, loud: 0 gdy wiedzą tylko świadkowie, 1 gdy mówi o tym całe miejsce i okolica, 2 gdy wieść rozniesie się dalej, do innych osad i miast}. Rozmowa, zakupy, rozglądanie się, drobna sprzeczka i zwykła walka z potworem to nie czyn: zwykle null.
Pamiętaj: zamiar to nie wykonany cel, a postać, która podała imię, to wpis w extras z jej dotychczasowym same.`;
  const chapter = campaign.pack.chapters.find((c) => c.id === ctx.chapterId) ?? campaign.pack.chapters[0];
  const ahead = campaign.pack.chapters.slice(campaign.pack.chapters.indexOf(chapter) + 1);
  const last = !ahead.length;
  // The last chapter ends the whole story with an epilogue: no leniency there, the decision has to be played out at the table.
  const long = last
    ? ' To ostatni rozdział: jego zamknięcie kończy całą opowieść epilogiem. chapterDone: true dopiero wtedy, gdy bohaterowie na oczach stołu zrobili to, co rozstrzyga historię (podjęli decyzję i widać jej skutek), nigdy po samym odkryciu albo rozmowie o tym, co zrobią.'
    : ctx.chapterActions >= PACE_PUSH
      ? ' Rozdział trwa już długo: uznaj cel osiągnięty także innymi słowami albo innym sposobem, jeśli fakty potwierdzają wszystkie jego części; sam upływ czasu nie wystarcza. Ta łagodność dotyczy tylko chapterDone, nie chapterAhead.'
      : '';
  const user = `Bieżący rozdział: ${chapter.title}. Cel rozdziału: ${chapter.goal}${long}
Dalsze rozdziały: ${ahead.map((c) => `${c.id} (cel: ${c.goal})`).join('; ') || 'brak, to ostatni rozdział, więc chapterAhead zawsze null'}
Bohaterowie: ${ctx.heroes.map((h) => `gracz ${h.seatNo}: ${h.sheet.name}`).join(', ')}. Miejsce: ${ctx.location?.id ?? 'brak'}. Obecni przed wymianą: ${ctx.npcsPresent.map((n) => n.id).join(', ') || 'nikt'}.${ctx.companions.length ? ` Towarzysze drużyny (idą z bohaterami, także do nowego miejsca): ${ctx.companions.join(', ')}.` : ''}
Otwarte cele: ${ctx.goals.map((g) => `${g.id}. [${g.kind === 'main' ? 'główny' : 'poboczny'}] ${g.text}`).join('; ') || 'brak'}.
Ekwipunek: ${ctx.heroes.map((h) => `${h.sheet.name}: ${carried(ctx.bundle.ruleset, h.sheet.equipment, h.sheet.states).join(', ') || 'nic'}`).join('; ')}.
Dziennik: ${ctx.journal.join(' | ') || 'pusty'}
Wymiana:
${exchange}`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** The accountant: right after the narration, only what changed the state of the game in this turn (money, things, elixirs, goals reached, who joined or left the heroes), each entry with a word-for-word quote of this turn that the code checks before anything changes. */
export function ledgerMessages(ctx: GameContext, turn: { seat: number; said: string; narration: string }, gained: readonly { seat: string; delta: number; evidence: string }[] = []): ChatMessage[] {
  const t = ctx.bundle.ruleset.terms;
  const ruleset = ctx.bundle.ruleset;
  const hero = ctx.heroes.find((h) => h.seatNo === turn.seat)?.sheet.name ?? `bohater gracza ${turn.seat}`;
  const shop = ruleset.elixirs.length;
  const system = `Jesteś księgowym gry fabularnej. Po każdej turze zapisujesz tylko to, co w tej turze naprawdę zmieniło stan gry: pieniądze, przedmioty${shop ? `, ${t.elixirPlural}` : ''}, osiągnięte i stracone cele oraz to, kto dołączył do drużyny albo ją opuścił. Zwracasz wyłącznie JSON. Zwykle wszystkie listy są puste.
Każdy wpis ma evidence: dosłowny fragment tej tury (słowa gracza albo narracja), przepisany znak w znak, kilka do kilkunastu słów, który pokazuje, że to się stało. Bez takiego fragmentu nie ma wpisu. Przy wszystkim, co bohater dostaje (pieniądze, rzecz${shop ? `, ${t.elixir}` : ''}), evidence pochodzi z narracji: same słowa gracza („Biorę miecz z gabloty”) nie dowodzą, że coś dostał. consent to dosłowny fragment słów gracza tego bohatera, w którym sam płaci, kupuje, oddaje albo się wymienia („Kupuję dwa bukłaki”, „Płacę”, „Oddaję mu list”); gdy gracz nic takiego nie powiedział, consent: null.
- coins: bohater naprawdę dostał pieniądze (zapłata, zaliczka, nagroda, łup, sprzedaż) albo naprawdę zapłacił. {seat, delta, evidence, consent}: delta w ${t.currencyIn}, dodatnia przy wpływie, ujemna przy wydatku. Kwota musi padać w evidence albo consent, cyframi albo słownie. Gracze mówią o pieniądzach potocznie („złoto”, „kasa”, „monety”): to zawsze ${t.currency} gry, jeden do jednego, bez przeliczania. Gdy kwota pada w innym zdaniu niż przekazanie pieniędzy, połącz oba fragmenty wielokropkiem: „Pięćdziesiąt kredytów, jak obiecałem… Kilon bierze pieniądze”. Wydatek zawsze z consent. Wpis dopiero wtedy, gdy pieniądze w tej turze naprawdę przeszły z ręki do ręki (odlicza, wręcza, płaci, bierzesz pieniądze). Obietnica zapłaty i zapłata warunkowa („jeśli to zrobisz, dostaniesz pięćdziesiąt teraz, a resztę po robocie”, „zapłacę ci”), podana cena, oferta, targowanie się, pytanie o cenę, sakiewka położona na stole i pokazany towar to jeszcze nie wpis.
- items: zwykłe przedmioty (list, klucz, mapa, narzędzie, broń), które bohater naprawdę dostał, wziął, kupił albo znalazł (gone: false), albo oddał, zgubił, zużył, zostawił (gone: true). {seat, name, count, gone, evidence, consent}: name to krótka nazwa w liczbie pojedynczej i bez liczebnika („Bukłak z wodą”, nie „Trzy bukłaki”), przy oddaniu taka jak w ekwipunku; count to liczba sztuk. Każda rzecz to osobny wpis. Pieniądze to coins, nie przedmiot: sakiewka z monetami to tylko coins. Rzecz, którą bohater wyjmuje z kieszeni, torby albo plecaka, już była jego: to nie zdobycz, nie wpisuj jej. Jedzenie i napój podane do zjedzenia na miejscu (piwo przy barze, talerz pierożków, kawa) to nie przedmiot: nie wpisuj ich; prowiant zabrany na drogę tak. Rzecz z ekwipunku, którą bohater zjada, wypija do dna albo zużywa, to wpis gone. Towar od sprzedawcy, za który bohater w tej turze nie zapłacił, jeszcze nie jest jego: to nie wpis, chyba że go ukradł. Propozycja wymiany, rzecz wyjęta przez postać i pokazana na ladzie oraz consent gracza to jeszcze nie przekazanie. Wpis dotyczy dokładnie rzeczy z dowodu: noga krzesła to nie krzesło. Rzecz zabrana dla kogoś albo podana komuś do obejrzenia zmienia tylko to, co padło w turze. Rzecz z ekwipunku drugiego bohatera przechodzi tylko wtedy, gdy gracz tamtego bohatera sam ją oddaje w tej turze: wtedy dwa wpisy, gone u oddającego z jego consent i zysk u biorącego.${shop ? `\n- elixirs: ${t.elixir} dostany, kupiony albo znaleziony: {seat, id z listy ${t.elixirsGen}, count, evidence, consent}; oddany albo sprzedany ma count ujemny. ${t.used} ${t.elixir} liczy silnik, nie wpisuj go. Kupno ${t.elixirGen} to dwa wpisy: elixirs i coins z ujemną ceną z listy. Rzecz z listy ${t.elixirsGen} (${ruleset.elixirs.slice(0, 3).map((e) => e.name).join(', ')} i inne) to zawsze elixirs, nigdy items.` : ''}
- goalsDone: numery otwartych celów, które narracja w tej turze pokazała jako zrobione (rzecz dostarczona, człowiek odnaleziony, zapłata odebrana, tajemnica wyjaśniona). {id, evidence}: evidence z narracji. evidence ma sam w sobie pokazywać, że cel jest zrobiony: przy celu „dowiedzieć się, kto…” odpowiedź na to pytanie. Przyjęcie zlecenia, obietnica, wyruszenie w drogę, samo imię albo wzmianka o kimś, rozmowa na temat celu, przykrywka albo wymówka postaci i sama deklaracja gracza „zrobione” to nie osiągnięcie. Strata, porażka albo coś zniszczone to nigdy goalsDone.
- goalsLost: numery otwartych celów (bez celu rozdziału), których narracja w tej turze pokazała, że nie da się ich już osiągnąć: rzecz bezpowrotnie stracona albo zniszczona, człowiek, którego trzeba było uratować, zginął albo przepadł, szansa minęła na dobre; także cel, z którego gracz sam wyraźnie zrezygnował (odmawia, „idź sam”, „nie idę”, „odpuszczam”). {id, evidence}: evidence z narracji, pokazujące tę stratę („Straciliście kod dostępu”), a przy rezygnacji słowa gracza, w których rezygnuje („Idź sam, poradzisz sobie”). Przegrana walka, ucieczka, opóźnienie, zniszczony sprzęt, ból czy zwątpienie to nie strata celu, dopóki da się go jeszcze zrobić: gdy ta sama narracja pokazuje, że osoba wciąż żyje albo mówi, a rzecz wciąż jest, cel trwa. Ten sam cel nigdy nie trafia naraz do goalsDone i goalsLost.
- companions: postać z listy obecnych, która w tej turze wyraźnie dołączyła do drużyny i rusza dalej z bohaterami (join: true), albo towarzysz, który odszedł albo został (join: false). {npc: identyfikator, join, evidence}. Rozmowa, prośba, pomoc na miejscu, rzecz zabrana dla kogoś i słowo „towarzysząca” w opisie to nie dołączenie. Wyjście z kimś z pomieszczenia, odprowadzenie go i wspólne przejście kawałka drogi też nie: dołącza tylko ten, kogo narracja pokazuje, jak zgadza się iść z bohaterami dalej, i evidence dołączenia pochodzi z narracji.
- shown: najwyżej trzy rzeczy, które narracja tej tury pokazała w tym miejscu i których nikt bohaterowi nie dał (żetony na ladzie, pistolet za pasem barmana, skrzynka przy drzwiach), także pieniądze leżące na widoku. {name, holder, owner, amount, evidence}: name krótko, mianownikiem; holder: identyfikator obecnej postaci, która to trzyma, albo null, gdy leży; owner: czyje to jest (barman i jego szklanki, kupiec i jego towar) albo null; amount: kwota, gdy to pieniądze i narracja ją podała, inaczej null; evidence: zdanie narracji. Nigdy z samych słów gracza. Zwykle pusta lista.
- offers: cena, którą sprzedawca podał w tej turze za to, o co prosi bohater: {npc: identyfikator sprzedawcy, item, price, evidence}: evidence to jego słowa z ceną („Piwo za pięć kredytów”). Zwykle pusta lista.
- changed: rzecz z ekwipunku bohatera, której stan narracja w tej turze zmieniła: otwarta, zamknięta, opróżniona, rozbita, zepsuta, naprawiona, rozładowana, albo coś do niej włożono lub z niej wyjęto. {seat, name, state, evidence}: name taka jak w ekwipunku; state to cały jej stan teraz, kilka słów, z tym, co już było w nawiasie kwadratowym i nadal jest prawdą („otwarta, pusta”, „zamknięta, w środku: jednostka priorytetowa”, „pęknięta”); evidence: zdanie narracji. Rzecz wyjęta albo włożona sama jest osobnym wpisem items tylko wtedy, gdy wchodzi do ekwipunku albo z niego znika. Sama próba bez skutku („szarpiesz, ale wieko nie puszcza”) to nie zmiana. Zwykle pusta lista.
Przykłady:
- Gracz: „Przyjmuję zlecenie.” Narracja: „Kasimir odlicza pięćdziesiąt kredytów zaliczki.” Wpis: coins [{seat: "1", delta: 50, evidence: "Kasimir odlicza pięćdziesiąt kredytów zaliczki", consent: null}].
- Gracz: „Ile za bukłak?” Narracja: „Trzy korony, mówi kupiec.” Wszystkie listy puste.
- Gracz: „Kupuję dwa bukłaki.” Narracja: „Kupiec podaje ci dwa bukłaki i bierze sześć koron.” Wpisy: coins [{seat: "1", delta: -6, evidence: "bierze sześć koron", consent: "Kupuję dwa bukłaki"}], items [{seat: "1", name: "Bukłak z wodą", count: 2, gone: false, evidence: "Kupiec podaje ci dwa bukłaki", consent: "Kupuję dwa bukłaki"}].
- Gracz: „Otwieram skrzynkę.” Narracja: „Wieko puszcza. W środku leży tylko metalowa puszka; wyjmujesz ją.” Wpisy: items [{seat: "1", name: "Metalowa puszka", count: 1, gone: false, evidence: "W środku leży tylko metalowa puszka; wyjmujesz ją", consent: null}], changed [{seat: "1", name: "Skrzynka", state: "otwarta, pusta", evidence: "Wieko puszcza"}].
- Gracz: „Zabieram te miski i daję je Kasimirowi.” companions puste: zabrane są miski, nie Kasimir.`;
  const heroes = ctx.heroes.map((h) => {
    const bottles = carriedElixirs(ruleset, h.sheet).map(({ elixir, count }) => `${elixir.name} ×${count}`);
    return `- gracz ${h.seatNo}: ${h.sheet.name}, ${t.purse.toLowerCase()}: ${h.sheet.coins ?? 0} ${t.currencyShort}, ekwipunek: ${carried(ruleset, h.sheet.equipment, h.sheet.states).join(', ') || 'nic'}${bottles.length ? `, ${t.elixirPlural}: ${bottles.join(', ')}` : ''}`;
  });
  // Written "cel 5: …", not "5. …": a list "0. X; 2. Y; 5. Z" read as places gave goal 1 for the first one (16.12.2026).
  const goals = ctx.goals;
  const user = `Bohaterowie:
${heroes.join('\n')}${shop ? `\n${t.elixirPage.title}: ${ruleset.elixirs.map((e) => `${e.id} (${e.name}${e.price ? `, ${e.price} ${t.currencyShort}` : ', nie na sprzedaż'})`).join(', ')}.` : ''}
Otwarte cele (numer to id celu, nie miejsce na liście): ${goals.map((g) => `cel ${g.id}: ${g.text}`).join('; ') || 'brak, więc goalsDone i goalsLost puste'}.
Obecni: ${ctx.npcsPresent.map((n) => `${n.id} (${nameLabel(n, ctx.knownNames[n.id])})`).join(', ') || 'nikt'}.
Towarzysze drużyny: ${ctx.companions.join(', ') || 'brak'}.${gained.length ? `\nPieniądze już zaksięgowane w ostatnich turach (są w portfelu; gdy bohater je teraz podnosi, liczy albo chowa, to nie nowy wpis): ${gained.map((g) => `gracz ${g.seat}: ${g.delta} ${t.currencyShort} („${g.evidence}”)`).join('; ')}.` : ''}
Ta tura:
Słowa gracza ${turn.seat} (${hero}): „${turn.said}”
Narracja:
${turn.narration}`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** Asks for a hero's name in the Polish cases, once, so the GM never has to guess a form. */
export function nameFormsMessages(name: string, pronouns: string): ChatMessage[] {
  return [
    { role: 'system', content: 'Jesteś polonistą. Odmieniasz imiona i przydomki postaci przez przypadki, poprawnie i naturalnie, tak jak odmieniłby je Polak. Imię obce albo zmyślone odmieniaj według polskich wzorców dla podobnie brzmiących imion (Gwidon: Gwidona, Gwidonowi, Gwidonem, o Gwidonie, wołacz Gwidonie). Przydomek przymiotnikowy odmieniaj jak przymiotnik. Zwróć same formy, bez przyimków.' },
    { role: 'user', content: `Imię: ${name}. Zaimek postaci: ${pronouns}. Podaj: gen (dopełniacz, kogo?), dat (celownik, komu?), acc (biernik, kogo?), ins (narzędnik, z kim?), loc (miejscownik, o kim?), voc (wołacz).` },
  ];
}

/** The second look before running ahead: one question about one goal, so the model judges a fact instead of filling one more field. */
export function chapterCheckMessages(ctx: GameContext, goal: string): ChatMessage[] {
  return [
    {
      role: 'system',
      content: 'Sprawdzasz przebieg gry fabularnej. Zwracasz wyłącznie JSON. reached: true tylko wtedy, gdy w historii poniżej jest konkretne zdarzenie, które spełnia podany cel. Liczy się to, co naprawdę padło w opowieści (streszczenie i ostatnie wypowiedzi); dziennik to tylko notatki pomocnicze i sam wpis w nim nie jest dowodem. Gdy cel ma kilka części (np. odnaleźć coś i zdecydować, co z tym zrobić), muszą się wydarzyć wszystkie. Nastrój, groza, przeczucia, plotki i to, co dopiero może się stać, nie wystarczą; pytanie Mistrza Gry, czy bohater coś zrobi („czy wypowiesz jego imię?”), ani zapowiedź, że ktoś zaraz to zrobi, też nie. Słowa postaci, które mogą być przykrywką albo wymówką („tylko odzyskujemy mienie firmowe”), nie wyjaśniają tajemnicy, dopóki opowieść ich nie potwierdzi. Przykład: cel „odnaleźć imię i zdecydować, co z nim zrobić”: samo odnalezienie imienia to false, odnalezienie i podjęta decyzja to true, także opisane innymi słowami. Termin w celu („przed 3:17”, „zanim czyściciele…”, „przed świtem”) to presja opowieści, a nie osobna część: gdy reszta celu się wydarzyła, nie odrzucaj go tylko dlatego, że godzina w opowieści już minęła albo nikt jej nie podał. Odrzuć go z powodu terminu tylko wtedy, gdy opowieść wprost mówi, że bohaterowie nie zdążyli i przez to przegrali. evidence: to zdarzenie jednym zdaniem, a gdy go nie ma, pusty napis.',
    },
    {
      role: 'user',
      content: `Cel do sprawdzenia: ${goal}\nStreszczenie dotychczasowej gry: ${ctx.summary || 'brak'}\nDziennik bohaterów: ${ctx.journal.join(' | ') || 'pusty'}\nOstatnie wypowiedzi:\n${ctx.recent.map((r) => `${r.speakerName}: ${r.text}`).join('\n') || 'brak'}`,
    },
  ];
}

/** Is a clue the scribe wrote worth the journal? Asked on its own, with the chapter's secrets in view, so a fact that leads somewhere stays and small talk about the world goes. */
export function clueCheckMessages(ctx: GameContext, clue: string): ChatMessage[] {
  const { campaign } = ctx.bundle;
  const chapter = campaign.pack.chapters.find((c) => c.id === ctx.chapterId) ?? campaign.pack.chapters[0];
  return [
    {
      role: 'system',
      content: 'Oceniasz wpis do dziennika bohaterów gry fabularnej. Dziennik ma być krótki i przydatny: zostają w nim tylko tropy. Zwracasz wyłącznie JSON. helps: true tylko wtedy, gdy wpis podaje konkretny fakt, który przybliża bohaterów do celu rozdziału albo do jednego z ich celów, albo odsłania kawałek tajemnicy: imię albo miejsce, które trzeba odwiedzić albo skąd coś działa (skąd dobiega głos, gdzie ktoś czeka), przedmiot, który coś otwiera albo dowodzi, sprzeczność w zeznaniach, czyjś ukryty motyw, termin albo zagrożenie, które zmienia plan. helps: false dla ogólników o świecie i ludziach („Lokatorzy mają ciężkie życie”, „W barze jest tłoczno”), cudzych nastrojów, uprzejmości, cen i spraw codziennych, odpowiedzi na żarty i błahe pytania, opisu tego, co bohater właśnie zrobił, oraz gdy dziennik mówi już to samo innymi słowami. Gdy masz wątpliwość, false. why: kilka słów uzasadnienia.',
    },
    {
      role: 'user',
      content: `Cel rozdziału: ${chapter?.goal ?? 'brak'}\nCo się kryje w tym rozdziale (bohaterowie jeszcze tego nie wiedzą): ${[...(chapter?.secrets ?? []), ...campaign.pack.gmSecrets].join(' ') || 'brak'}\nCele bohaterów: ${ctx.goals.map((g) => g.text).join(' | ') || 'brak'}\nDziennik bohaterów: ${ctx.journal.join(' | ') || 'pusty'}\nWpis do oceny: ${clue}`,
    },
  ];
}

const REACTION_MEANING: Record<Reaction, string> = {
  push: 'push: odpycha bohatera albo wyrywa mu swoją rzecz',
  throw_out: 'throw_out: łapie bohatera i wyrzuca go za drzwi (tylko ktoś, kto to miejsce prowadzi albo go pilnuje, i tylko gdy jest skąd wyrzucić)',
  fight: 'fight: rzuca się na bohatera z pięściami',
  leave: 'leave: ma dość, wstaje i wychodzi (ktoś słaby albo tchórzliwy; nigdy gospodarz tego miejsca)',
};

/** The opening words of the question what a provoked person does: the test LLM knows it by them. */
export const REACTION_MARKER = 'Ktoś w grze fabularnej stracił cierpliwość do bohatera.';

/** What a person whose patience ran out does about it, out of the deeds the code allows now. */
export function reactionMessages(ctx: GameContext, npc: Npc, heroName: string, said: string, acts: readonly Reaction[]): ChatMessage[] {
  return [
    { role: 'system', content: `${REACTION_MARKER} Koniec gróźb, teraz działa. Zwracasz wyłącznie JSON. why: kilka słów, dlaczego właśnie tak. might: siła fizyczna tej osoby: weak (staruszek, dziecko, ktoś chory albo drobny), ordinary (zwykły dorosły), strong (potężny, umięśniony, ochroniarz, żołnierz). act: co robi, zgodnie z jej charakterem, rolą i tym, co się stało:\n${acts.map((a) => `- ${REACTION_MEANING[a]}`).join('\n')}` },
    { role: 'user', content: `Osoba: ${nameLabel(npc, ctx.knownNames[npc.id])}. ${[npc.role, npc.appearance, npc.personality].filter(Boolean).join('. ')}\nMiejsce: ${ctx.location?.name ?? 'nieznane'}. ${ctx.location?.description ?? ''}\nOstatnio: ${ctx.recent.slice(-10).map((r) => `${r.speakerName}: ${r.text}`).join(' | ')}\nTeraz ${heroName}: „${said}”` },
  ];
}

/** The note for the first provocation: one plain warning, so the deed that follows is no surprise. */
export function warningLine(who: string): string {
  return `USTALONY FAKT: ${who} ma już dość zaczepek. Ostrzega raz, krótko i konkretnie, co zrobi przy następnej, i na tym kończy.`;
}

/** The marker of the check whether a goal the scribe just wrote down is met already. */
export const NEW_GOAL_MARKER = 'To nowo zapisany cel bohaterów.';

/** Has the story already met a goal the scribe has just written down? The chapter check's question, asked of a fresh goal. */
export function goalMetMessages(ctx: GameContext, goal: string): ChatMessage[] {
  const [system, user] = chapterCheckMessages(ctx, goal);
  return [{ ...system!, content: `${NEW_GOAL_MARKER} Sprawdź, czy bohaterowie nie mają go już za sobą: czy to, czego wymaga, już się wydarzyło albo już to wiedzą z opowieści. ${system!.content}` }, user!];
}

/** Has the story made this goal impossible for good? The second look before a goal is struck out as lost, asked on its own like a goal reached; the answer comes in the chapter check's shape (reached: lost for good). */
export function goalLostMessages(ctx: GameContext, goal: string): ChatMessage[] {
  return [
    {
      role: 'system',
      content: 'Sprawdzasz przebieg gry fabularnej. Zwracasz wyłącznie JSON. reached: true tylko wtedy, gdy w historii poniżej jest konkretne zdarzenie, po którym podanego celu nie da się już osiągnąć: rzecz bezpowrotnie stracona albo zniszczona, człowiek, którego trzeba było uratować albo odnaleźć, zginął albo przepadł, szansa minęła na dobre; albo bohaterowie sami wyraźnie z niego zrezygnowali (odmówili, powiedzieli, że tego nie zrobią, kazali komuś zrobić to samemu). Przegrana walka, ucieczka, rany, opóźnienie, zwątpienie bohaterów i chwilowa przeszkoda nie wystarczą, dopóki cel da się jeszcze zrobić inną drogą albo później. Liczy się to, co naprawdę padło w opowieści (streszczenie i ostatnie wypowiedzi). evidence: to zdarzenie jednym zdaniem, a gdy go nie ma, pusty napis.',
    },
    {
      role: 'user',
      content: `Cel do sprawdzenia: ${goal}\nStreszczenie dotychczasowej gry: ${ctx.summary || 'brak'}\nOstatnie wypowiedzi:\n${ctx.recent.map((r) => `${r.speakerName}: ${r.text}`).join('\n') || 'brak'}`,
    },
  ];
}

/** One new paragraph of the campaign's memory: only what happened in these lines; the earlier memory is there for names and continuity, not to be retold. */
export function summaryMessages(previous: string, lines: string[]): ChatMessage[] {
  return [
    {
      role: 'system',
      content: 'Prowadzisz pamięć kampanii gry fabularnej dla Mistrza Gry. Pisz po polsku, zwięźle, w czasie przeszłym, 2–4 zdania. Opisz tylko nowe fakty: gdzie byli bohaterowie, co zrobili, kogo spotkali, co odkryli, co ustalili i za jaką kwotę, co obiecali i co zostało do zrobienia. Zachowaj, gdzie bohaterowie są na końcu i kto z nimi idzie. Odróżniaj obietnicę od wykonania. Nie powtarzaj tego, co już jest w pamięci. Bez liczb zdrowia i punktów.',
    },
    { role: 'user', content: `Pamięć kampanii do tej pory:\n${previous || 'brak'}\n\nNowe wydarzenia:\n${lines.join('\n')}\n\nNapisz akapit o nowych wydarzeniach.` },
  ];
}

/** The oldest part of the memory, shortened when the whole grows too long for the GM's context. */
export function condenseMessages(older: string): ChatMessage[] {
  return [
    {
      role: 'system',
      content: 'Skracasz najstarszą część pamięci kampanii gry fabularnej. Pisz po polsku, w czasie przeszłym, najwyżej 6 zdań. Zachowaj kolejność wydarzeń, imiona, odkryte tajemnice, pokonanych wrogów, obietnice i to, gdzie bohaterowie już byli i kogo znają. Pomiń szczegóły scen.',
    },
    { role: 'user', content: older },
  ];
}

// Character creator

export const CREATOR_ORDER: CreatorStage[] = ['concept', 'archetype', 'ancestry', 'strength', 'details', 'confirm'];

const STAGE_GOAL: Record<CreatorStage, string> = {
  concept: 'Zapytaj krótko, najwyżej dwoma prostymi zdaniami (gracz słyszy to na głos i odpowiada mówiąc, więc nie pisz „napisz”), kim jest jego bohater: jak się nazywa i czym zajmował się, zanim trafił do tej historii. Daj przykład odpowiedzi z tego świata, np. „Jestem {example}”.',
  archetype: 'Zapytaj, jaką ścieżkę wybiera bohater: przedstaw krótko, że do wyboru są role widoczne na ekranie telefonu. Nawiąż do tego, co gracz powiedział o bohaterze, i zaproponuj jedną z listy po nazwie.',
  ancestry: 'Zapytaj, z jakiego ludu pochodzi bohater. Wspomnij, że opisy ludów są na telefonie.',
  strength: 'Zapytaj, w czym bohater jest naprawdę dobry, co jest jego mocną stroną. Wymień kilka cech z telefonu w naturalny sposób.',
  details: 'Zapytaj o dwie rzeczy naraz: jak bohater wygląda (jedna charakterystyczna rzecz) i czego się boi.',
  confirm: 'Podsumuj bohatera w dwóch zdaniach, z lekkim humorem, i zapytaj, czy tak ma zostać.',
  forging: '',
  done: '',
};

/** A concept example for the creator's question, from the world's own ("Mara, była rzeczniczka korporacji..."), so a neon city does not get a herbalist; without the name for a hero already named. */
function conceptExample(examples: readonly string[], named: boolean): string {
  const e = examples[0] ?? 'Lira, była złodziejka, która ukradła nie to, co trzeba';
  if (!named) return e;
  const what = e.includes(', ') ? e.slice(e.indexOf(', ') + 2) : e;
  return what.charAt(0).toUpperCase() + what.slice(1);
}

export function creatorSayMessages(ruleset: Ruleset, stage: CreatorStage, draft: CreatorDraftView, history: { role: 'gm' | 'player'; text: string }[], tone: Tone, worldName: string, examples: readonly string[] = []): ChatMessage[] {
  const known = describeDraft(ruleset, draft);
  const system = `Jesteś Mistrzem Gry i prowadzisz rozmowę, w której gracz tworzy bohatera do gry fabularnej w świecie ${worldName}. Gracz gra pierwszy raz. Mówisz na głos przez syntezator, więc pisz naturalne, krótkie zdania: najwyżej 3 zdania i jedno pytanie. Bez list, bez markdown, bez emoji, bez prefiksu NARRATOR.
Ton rozmowy: ciepło, z nutą grozy i czarnego humoru (humor ${tone.humor}/3, groza ${tone.horror}/3). Reaguj krótko na odpowiedź gracza, zanim zadasz następne pytanie.
Nie znasz płci gracza ani bohatera, dopóki z rozmowy nie wynika: do tego czasu pisz bez form rodzajowych (np. „czym się zajmujesz”, „kim jest twój bohater”, nie „zajmowałeś”). Nie zaczynaj od powitania „Witaj”.`;
  const convo = history.slice(-6).map((h) => `${h.role === 'gm' ? 'MG' : 'Gracz'}: ${h.text}`).join('\n');
  const choices = stage === 'archetype' ? `\nŚcieżki do wyboru (nie podawaj ich liczby, nie wymyślaj innych): ${ruleset.archetypes.map((a) => a.name).join(', ')}.` : '';
  const user = `${known ? `Co już wiemy o bohaterze: ${known}\n` : ''}${convo ? `Rozmowa do tej pory:\n${convo}\n` : ''}Twoje zadanie teraz: ${stage === 'concept' && draft.name ? conceptGoal(draft.name, conceptExample(examples, true)) : STAGE_GOAL[stage].replace('{example}', conceptExample(examples, false))}${choices}`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** The first question when the player already gave the hero's name at the door: only who the hero was before. */
function conceptGoal(name: string, example: string): string {
  return `Bohater nazywa się ${name}: to imię podał gracz, nie pytaj o nie. Możesz jednym słowem skomentować imię. Zapytaj krótko, najwyżej dwoma prostymi zdaniami (gracz słyszy to na głos i odpowiada mówiąc, więc nie pisz „napisz”), kim jest ${name} i czym się zajmuje, zanim trafi do tej historii. Daj przykład odpowiedzi z tego świata, np. „${example}”.`;
}

export function describeDraft(ruleset: Ruleset, d: CreatorDraftView): string {
  const parts: string[] = [];
  if (d.name) parts.push(`imię ${d.name}`);
  if (d.concept) parts.push(d.concept);
  if (d.archetype) parts.push(`ścieżka: ${ruleset.archetypes.find((a) => a.id === d.archetype)?.name ?? d.archetype}`);
  if (d.ancestry) parts.push(`lud: ${ruleset.ancestries.find((a) => a.id === d.ancestry)?.name ?? d.ancestry}`);
  if (d.strength) parts.push(`mocna strona: ${ruleset.attributes.find((a) => a.key === d.strength)?.name ?? d.strength}`);
  if (d.appearance) parts.push(`wygląd: ${d.appearance}`);
  if (d.fear) parts.push(`boi się: ${d.fear}`);
  return parts.join('; ');
}

export function creatorExtractMessages(ruleset: Ruleset, stage: CreatorStage, draft: CreatorDraftView, answer: string): ChatMessage[] {
  const system = `Wyciągasz dane bohatera z odpowiedzi gracza podczas tworzenia postaci. Zwracasz wyłącznie JSON z polami: name, archetype, ancestry, strength, concept, appearance, fear, pronouns.
Uzupełnij tylko to, co gracz faktycznie powiedział w tej odpowiedzi, resztę ustaw na null. Nie zgaduj.
- name: imię bohatera.
- concept: jedno zdanie, kim bohater jest, w trzeciej osobie.
- archetype: jeden z identyfikatorów: ${ruleset.archetypes.map((a) => `${a.id} (${a.name}: ${a.description})`).join('; ')}.
- ancestry: jeden z: ${ruleset.ancestries.map((a) => `${a.id} (${a.name})`).join('; ')}.
- strength: jedna z cech: ${ruleset.attributes.map((a) => `${a.key} (${a.name}: ${a.description})`).join('; ')}.
- appearance: krótki opis wyglądu. fear: czego bohater się boi.
- pronouns: "on", "ona" albo "ono", jeśli wynika to z odpowiedzi (np. z form gramatycznych lub imienia).`;
  const user = `Etap rozmowy: ${stage}. Dotychczas: ${describeDraft(ruleset, draft) || 'nic'}.\nOdpowiedź gracza: „${answer}”`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export function creatorSurpriseMessages(ruleset: Ruleset, stage: CreatorStage, draft: CreatorDraftView, world: Pick<World, 'name' | 'gm'>, taken: string[] = []): ChatMessage[] {
  const user = `Gracz poprosił: „zaskocz mnie”. Etap: ${stage}. Dotychczas: ${describeDraft(ruleset, draft) || 'nic'}.
Wymyśl brakujące elementy dla tego etapu, pasujące do świata ${world.name} (${world.gm.genre}; imiona brzmią ${world.gm.namesLike}, nigdy jak polskie) i do tego, co już wiadomo. Dla etapu concept podaj imię i concept, dla details wygląd i lęk, dla archetype, ancestry i strength wybierz identyfikator z listy. Pozostałe pola null.${taken.length ? `\nPrzy stole są już: ${taken.join(', ')}. Daj temu bohaterowi inne imię, najlepiej na inną literę.` : ''}`;
  return [creatorExtractMessages(ruleset, stage, draft, '')[0], { role: 'user', content: user }];
}

export function creatorFinalMessages(ruleset: Ruleset, draft: CreatorDraftView, worldSummary: string, artStyle: string): ChatMessage[] {
  const system = `Tworzysz kartę bohatera gry fabularnej na podstawie rozmowy z graczem. Zwracasz wyłącznie JSON. Pisz po polsku, poza polem portraitPrompt, które jest po angielsku.
Świat: ${worldSummary}
- backstory: 3–4 zdania historii bohatera, z jednym hakiem fabularnym i odrobiną czarnego humoru.
- personality: 1–2 zdania. goal: czego bohater chce. concept, appearance, fear: dopracuj to, co podał gracz, nie zmieniaj sensu.
- portraitPrompt: po angielsku, opis portretu bohatera do generatora obrazów: wiek, płeć, twarz, włosy, ubiór, rekwizyt ścieżki, wyraz twarzy, tło. Bez imion i bez stylu (styl dodamy sami).
- reveal: 2–3 zdania, którymi Mistrz Gry przedstawia bohatera przy stole, z klimatem i lekkim humorem.
- name, archetype, ancestry, strength, pronouns: przepisz z danych.`;
  const user = `Dane od gracza: ${JSON.stringify(draft)}\nŚcieżki: ${ruleset.archetypes.map((a) => `${a.id}=${a.name}`).join(', ')}. Ludy: ${ruleset.ancestries.map((a) => `${a.id}=${a.name}`).join(', ')}.\nStyl obrazów (tylko dla kontekstu): ${artStyle.slice(0, 120)}`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** An item of a hero's gear described in English for the image model, which does not read Polish. */
export function itemPictureMessages(item: string, worldSummary: string): ChatMessage[] {
  return [
    {
      role: 'system',
      content: `Opisujesz przedmiot z ekwipunku bohatera gry fabularnej dla generatora obrazów. Zwracasz wyłącznie JSON z polem prompt: po angielsku, jedno zdanie o samym przedmiocie (co to jest, materiał, kształt, zużycie, drobny szczegół, który mówi coś o świecie). Bez ludzi, dłoni, tła i stylu. Świat: ${worldSummary}`,
    },
    { role: 'user', content: `Przedmiot: „${item}”` },
  ];
}

/** A few words on an item in a hero's pack, for the phone: what it is and what it is good for, in the world's own voice. */
/** What the story said about one thing a hero carries, for its description. */
export interface ItemStory {
  item: string;
  kind: string;
  mechanics: string | null;
  hero: { name: string; concept: string; backstory: string };
  /** How it came into the pack, in the books' quotes, oldest first; empty when it was there from the hero's creation or before the books kept such notes. */
  origin: string[];
  /** Lines of the story that name it (or may), in order. */
  lines: string[];
  worldSummary: string;
}

/** What the bio writer reads about one person: who the story made them, where, and every line that showed them. */
export interface NpcBioAsk {
  world: string;
  place: string;
  label: string;
  role: string;
  look: string;
  people: string | null;
  personality: string;
  lines: string[];
  currency: string;
  /** What hour and day it is in the story, for "yesterday" and "today". */
  now: string;
}

/** Writes a person's life: someone the story brought in as a label and a look (the barman, the woman with the scar), or a cast member the pack left without one. The story's lines bind it; everything else is made up to fit the world. */
export function npcBioMessages(a: NpcBioAsk): ChatMessage[] {
  const system = `Piszesz życiorys postaci niezależnej do gry fabularnej. Postać już pojawiła się w opowieści: wszystko, co opowieść o niej powiedziała, jest prawdą i życiorys musi się z tym zgadzać (zawód, wygląd, zachowanie, to, co mówiła). Resztę wymyślasz tak, żeby pasowała do świata i do tego miejsca: konkretnie, z detalem, po ludzku, bez patosu. To ma być ktoś prawdziwy, z własnymi sprawami, które nie kręcą się wokół bohaterów gry.
Zwracasz wyłącznie JSON:
- job: zawód albo czym zarabia, kilka słów;
- daily: jak wygląda jego zwykły dzień, jedno zdanie;
- life: życiorys w trzech, czterech zdaniach: skąd jest, co go ukształtowało, co ma za sobą, co go teraz gnębi;
- looks: wygląd z bliska w dwóch zdaniach: ciało, twarz, ubranie, znaki szczególne, ruchy, zapach;
- likes, dislikes: po dwie, trzy konkretne rzeczy (nie „ludzi” ani „spokój”, tylko np. „tanią wódkę z jabłek”, „klientów, którzy płacą żetonami”);
- fears: jedna, dwie rzeczy, których naprawdę się boi;
- cash: ile ${a.currency} ma przy sobie, liczba; realnie do zawodu i miejsca: biedak kilka do kilkudziesięciu, robotnik i drobny handlarz kilkadziesiąt do kilkuset, właściciel lokalu kilkaset do dwóch tysięcy w kasie, bogacz więcej;
- wealth: stan majątku słowami, jedno zdanie (oszczędności, długi, komu płaci, kto mu płaci);
- yesterday: co robił wczoraj, jedno zdanie;
- today: co robił dziś, zanim spotkał bohaterów, i co jeszcze dziś musi zrobić, jedno zdanie;
- personality: charakter w dwóch zdaniach: jak się zachowuje, czego chce, jak reaguje pod presją;
- humor: jego poczucie humoru i jedna przykładowa kwestia w cudzysłowie.
Pisz po polsku. Nie używaj długiego myślnika.`;
  const user = `Świat: ${a.world}
Miejsce: ${a.place}
Teraz: ${a.now}
Postać: ${a.label}${a.people ? ` (lud: ${a.people})` : ''}. Rola w opowieści: ${a.role}. Wygląd z opowieści: ${a.look}${a.personality ? `\nCharakter z opowieści: ${a.personality}` : ''}
Co opowieść o niej powiedziała:
${a.lines.join('\n') || '(jeszcze nic poza tym)'}`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** A thing from the story (or from the hero's own past): described from what was said about it, never from a guess of where such things come from. */
export function itemStoryMessages(s: ItemStory): ChatMessage[] {
  return [
    {
      role: 'system',
      content: `Opisujesz przedmiot z ekwipunku bohatera gry fabularnej, tak jak zna go ten bohater. Zwracasz wyłącznie JSON z polem about: po polsku, 2–3 krótkie zdania. Pierwsze: jak przedmiot wygląda i skąd bohater go ma, dokładnie według zapisów poniżej (kto mu go dał, gdzie leżał, od kogo go wziął albo kupił). Potem: co wiadomo o jego zawartości albo działaniu, znów tylko z opowieści (co pokazał, gdy go użyto, czego dotyczy). Korzystaj tylko z fragmentów, które naprawdę mówią o tym przedmiocie; resztę pomiń. Nie wymyślaj pochodzenia, właścicieli, miejsc ani zawartości, których zapisy nie podają: gdy opowieść o nich milczy, a bohater nie ma tego z własnej historii, opisz tylko wygląd i to, do czego może się przydać. O bohaterze pisz w trzeciej osobie, jego imieniem. Bez liczb punktów i zasad gry, bez długich myślników. Świat: ${s.worldSummary}`,
    },
    {
      role: 'user',
      content: `Przedmiot: „${s.item}” (${s.kind}${s.mechanics ? `, ${s.mechanics}` : ''})\nBohater: ${s.hero.name}. ${s.hero.concept}\nHistoria bohatera: ${s.hero.backstory || 'brak'}\nJak trafił do ekwipunku (zapis z gry): ${s.origin.join(' | ') || 'brak zapisu'}\nFragmenty opowieści, w których pada:\n${s.lines.map((x) => `- ${x}`).join('\n') || 'brak'}`,
    },
  ];
}

export function itemAboutMessages(item: string, kind: string, mechanics: string | null, worldSummary: string): ChatMessage[] {
  return [
    {
      role: 'system',
      content: `Opisujesz przedmiot z ekwipunku bohatera gry fabularnej. Zwracasz wyłącznie JSON z polem about: po polsku, 2 krótkie zdania. Pierwsze: jak przedmiot wygląda i skąd mógł się wziąć w tym świecie (jeden konkretny szczegół). Drugie: do czego może się przydać w przygodzie, także w nieoczywisty sposób. Bez liczb i zasad gry, bez imion bohaterów, bez długich myślników. Świat: ${worldSummary}`,
    },
    { role: 'user', content: `Przedmiot: „${item}” (${kind}${mechanics ? `, ${mechanics}` : ''})` },
  ];
}

/** The player changes a finished hero by voice: what they said goes into the profile, the rest stays as it was. */
export function creatorRefineMessages(ruleset: Ruleset, hero: { name: string; archetype: string; ancestry: string; strength: string; profile: Record<string, string> }, portraitPrompt: string, said: string, worldSummary: string): ChatMessage[] {
  const system = `Gracz poprawia gotowego bohatera gry fabularnej, zanim zacznie się opowieść. Zwracasz wyłącznie JSON. Pisz po polsku, poza polem portraitPrompt (po angielsku).
Świat: ${worldSummary}
- Wprowadź dokładnie to, o co prosi gracz, a resztę przepisz bez zmian. Zmiana wyglądu zmienia appearance i portraitPrompt; zmiana przeszłości zmienia backstory (3–4 zdania, spójne z resztą).
- archetype, ancestry, strength: identyfikator tylko wtedy, gdy gracz chce je zmienić, inaczej null. Mocna strona to jedna z cech: ${ruleset.attributes.map((a) => `${a.key}=${a.name}`).join(', ')}.
- name: nowe imię tylko na prośbę gracza, inaczej obecne.
- portraitPrompt: po angielsku, pełny opis portretu (wiek, płeć, twarz, włosy, ubiór, rekwizyt ścieżki, wyraz twarzy, tło), bez imion i bez stylu.
- repaint: true, gdy zmienił się wygląd albo gracz prosi o nowy portret.
- say: 1–2 zdania Mistrza Gry, który potwierdza zmianę, z lekkim humorem, bez pytań.`;
  const user = `Bohater teraz: ${JSON.stringify({ ...hero, portraitPrompt })}\nŚcieżki: ${ruleset.archetypes.map((a) => `${a.id}=${a.name}`).join(', ')}. Ludy: ${ruleset.ancestries.map((a) => `${a.id}=${a.name}`).join(', ')}.\nGracz mówi: „${said}”`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export function bondMessages(ctx: GameContext, question: string, answer: string): ChatMessage[] {
  return [
    {
      role: 'system',
      content: `${gmRules(ctx.bundle.world.world, ctx.bundle.ruleset.terms)}\n\n${contextBlock(ctx)}\n\nZwracasz wyłącznie JSON z polami bond i say.`,
    },
    {
      role: 'user',
      content: `Zapytałeś graczy: „${question}”. ${answer ? `Odpowiedź: „${answer}”.` : 'Gracze poprosili, żebyś sam to wymyślił.'}
bond: jedno lub dwa zdania w trzeciej osobie, co łączy bohaterów (zapamiętamy to na całą kampanię).${ctx.legacy.length ? ' Bohaterowie znają się z poprzednich przygód: więź wyrasta z tego, co razem przeszli, nie wymyślaj im nowego poznania.' : ''}
say: 1–2 zdania narratora, którymi to podsumowujesz przy stole, ciepło i z nutą czarnego humoru, bez prefiksu NARRATOR.`,
    },
  ];
}

export function isCheckNeeded(i: Interpretation, ruleset: Ruleset): boolean {
  return i.kind === 'GAME_ACTION' && i.difficulty > 0 && ruleset.skills.some((s) => s.key === i.skill);
}

/** Picking a lock, breaking a seal, hacking a panel: "próbuję wytrychem otworzyć plombę", "włamuję się do terminala". */
const BREAK_IN = /(?<![a-z])(?:wytrych\w*|wlam\w*|hakuj\w*|zhakow\w*|rozbraj\w*|(?:otworzyc|otwieram|otwiera|forsuj\w*|zrywam|zerwac|lamie|zlamac|obejsc|obchodze)\s+(?:\w+\s+){0,2}?(?:zamek|zamka|zamki|plomb\w*|zabezpiecz\w*|klodk\w*|blokad\w*|sejf\w*))/;
/** Electronics among those: a hack, not deft fingers. */
const ELECTRONIC = /(?<![a-z])(?:elektroniczn\w*|hak\w*|zhakow\w*|terminal\w*|kod\w*|panel\w*|system\w*|kamer\w*|dron\w*)/;

/**
 * A break-in the interpreter left without a test ("wytrychem elektronicznym próbuję po cichu otworzyć plombę" came back with difficulty 0 and the seal just opened, 16.12.2026): it gets one, a medium one, with deft fingers or, for electronics, the systems skill. Everything else is left as the interpreter saw it.
 */
export function breakInCheck(i: Interpretation, text: string, ruleset: Ruleset): Interpretation {
  if (i.kind !== 'GAME_ACTION' || isCheckNeeded(i, ruleset) || ['ATTACK', 'CAST_SPELL', 'HEAL', 'REST', 'FLEE'].includes(i.action)) return i;
  const said = fold(text);
  if (!BREAK_IN.test(said)) return i;
  const skill = ELECTRONIC.test(said) && ruleset.skills.some((s) => s.key === 'arcana') ? 'arcana' : 'sleight';
  return ruleset.skills.some((s) => s.key === skill) ? { ...i, skill, difficulty: 12 } : i;
}

/** Words of talking someone round, lying, threatening or haggling: a question with them is a test of the tongue. */
const SWAYS = /(?<![a-z])(?:przekon\w*|namaw\w*|namow\w*|wmaw\w*|klam\w*|sklam\w*|oszuk\w*|blef\w*|okla\w*|zmysl\w*|udaj\w*|groz\w*|zagroz\w*|zastrasz\w*|szantaz\w*|targ\w*|negocj\w*|zbij\w*|opust\w*|znizk\w*|przekup\w*|uwiod\w*|uwodz\w*|flirt\w*|podryw\w*|blag\w*|wyblag\w*)/;
/** Asking: "pytam", "zapytam", or a sentence ending in a question mark. */
const ASKS = /(?<![a-z])(?:pytam|zapytam|zapytuje|dopytuje|pytanie)(?![a-z])/;
/** The hero's own pack or pockets: "szukam w plecaku", "sprawdzam kieszenie". */
const OWN_BAG = /(?<![a-z])(?:w (?:swoim |moim )?plecaku|w (?:swojej |mojej )?torbie|w (?:swoich |moich )?kieszeniach|w (?:swojej |mojej )?kieszeni|(?:swoj|moj)\w* (?:plecak|torb|kiesze|ekwipun|rzecz)\w*|ekwipunek|ekwipunku)(?![a-z])/;

/**
 * A test the interpreter asked for that the table should not roll (16.12.2026, 24 of 283 cases rolled for nothing): an easy thing with no danger (difficulty 5 and no risk: walking to the bar, looking at what is plainly there), a plain question with no talking round, lying or threats in it ("Pytam strażnika, czy za wejście jest opłata"), and the hero looking through their own pack. Why, for the log; null when the test stays.
 */
export function needlessCheck(i: Interpretation, text: string): string | null {
  if (i.kind !== 'GAME_ACTION' || ['ATTACK', 'CAST_SPELL', 'HEAL', 'REST', 'FLEE'].includes(i.action)) return null;
  const said = fold(text);
  if (i.difficulty <= 5 && !(i.risk > 0)) return 'easy and safe';
  if (i.action === 'NPC_INTERACTION' && (ASKS.test(said) || /\?\s*$/.test(text.trim())) && !SWAYS.test(said)) return 'a plain question';
  if (i.action === 'EXAMINE' && OWN_BAG.test(said)) return 'the hero\'s own pack';
  return null;
}

export function recapTask(previously: string, heroes: string[]): string {
  const who = heroes.length === 1 ? `Gra jeden bohater, ${heroes[0]}: mów do niego w liczbie pojedynczej („przetrwałeś”, „co robisz?”).` : `Grają ${heroes.join(' i ')}: mów do nich w liczbie mnogiej.`;
  return `Zadanie: gracze wracają do opowieści po przerwie. ${who} Pierwsza linia to dokładnie: NARRATOR: ${previously}
Potem jako NARRATOR w 3–5 zdaniach przypomnij najważniejsze: co bohaterowie odkryli, co obiecali, z kim się zadarli i co im zagraża. Opieraj się tylko na tym, co jest w streszczeniu, kronice, dzienniku i ostatnich wymianach; niczego nie dopowiadaj. Zakończ tym, gdzie są teraz i co ich czeka, i zapytaj, co robią. Tylko NARRATOR, bez wypowiedzi postaci.`;
}

/** The end of the campaign: epilogue, each hero's fate and the facts the world will remember in the heroes' next stories. */
export function finaleMessages(worldName: string, title: string, heroes: string[], summary: string, journal: string[], lines: string[], marks: string[] = []): ChatMessage[] {
  return [
    {
      role: 'system',
      content: `Jesteś kronikarzem gry fabularnej w świecie ${worldName}. Kampania „${title}” właśnie się skończyła. Piszesz jej zakończenie po polsku, w czasie przeszłym, poważnie, z odrobiną czarnego humoru, bez list i markdown. Opierasz się wyłącznie na tym, co naprawdę się wydarzyło, i niczego nie wymyślasz. Zwracasz wyłącznie JSON z polami epilogue, fates i legacy.
- epilogue: 3–5 zdań do przeczytania na głos: jak skończyła się ta historia i co zmieniło się w okolicy.
- fates: dla każdego bohatera jeden wpis: hero to jego imię dokładnie jak w liście, text to jedno zdanie o tym, co z nim było dalej albo co zabrał ze sobą (rana, przedmiot, obietnica, dług).
- legacy: 2–5 krótkich, konkretnych faktów, które świat zapamięta (kto przeżył, co zniszczono albo ocalono, komu bohaterowie coś obiecali, jaka sława albo niesława za nimi idzie). Każdy fakt to jedno zdanie z nazwami miejsc i osób, bez tajemnic, których bohaterowie nie odkryli.`,
    },
    {
      role: 'user',
      content: `Bohaterowie: ${heroes.join(', ')}.\nStreszczenie kampanii: ${summary || 'brak'}\nDziennik bohaterów:\n${journal.map((j) => `- ${j}`).join('\n') || 'pusty'}${marks.length ? `\nŚlady, które bohaterowie zostawili w miejscach:\n${marks.map((m) => `- ${m}`).join('\n')}` : ''}\n\nOstatnie sceny:\n${lines.join('\n')}`,
    },
  ];
}

export function chronicleMessages(worldName: string, heroes: string[], summary: string, lines: string[]): ChatMessage[] {
  return [
    {
      role: 'system',
      content: `Jesteś kronikarzem gry fabularnej w świecie ${worldName}. Po każdej sesji zapisujesz jej przebieg do kroniki bohaterów. Piszesz po polsku, w czasie przeszłym, z lekkim czarnym humorem, bez list i markdown. Zwracasz wyłącznie JSON z polami title, text i teaser.
- title: tytuł sesji w 2–5 słowach, jak tytuł rozdziału książki.
- text: 2–4 zdania, co się wydarzyło: odkrycia, decyzje, walki, rany, obietnice.
- teaser: jedno zdanie narratora na koniec wieczoru, haczyk na następną sesję, bez zdradzania sekretów.`,
    },
    { role: 'user', content: `Bohaterowie: ${heroes.join(', ')}.\nWcześniej: ${summary || 'to była pierwsza sesja'}\n\nPrzebieg tej sesji:\n${lines.join('\n')}` },
  ];
}
