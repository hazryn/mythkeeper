import type { Ledger } from './protocol';
import { fold } from './text';

/** One turn as the books see it: what each player said at the table, and what the GM narrated. */
export interface LedgerTurn {
  said: Record<'1' | '2', string>;
  narration: string;
  /** The seat whose hero the rules already let use an elixir this turn: the rules took it off the count, the books do not take it twice. */
  using?: '1' | '2';
  /** Each hero's name in all its forms ("Bożena", "Bożeny", "Bożenie"): a thing the story hands over goes to the hero it names. */
  heroes?: Partial<Record<'1' | '2', string[]>>;
}

/** What the books may change: the goals still open, who is here and who walks with the heroes. A purse too thin is the trade's business (settleTrades refuses the whole deal and tells the player), not the books'. */
export interface LedgerState {
  openGoals: number[];
  present: string[];
  companions: string[];
  maxCompanions: number;
  /** What each hero carries (pack entries): a thing the acting hero hands to the other one is theirs to give. */
  carried?: Partial<Record<'1' | '2', string[]>>;
  /** Money each hero got in the last few turns, already in their purse: the same sum picked up off the counter later is that money, not more (16.12.2026). */
  gained?: Partial<Record<'1' | '2', number[]>>;
  /** The most a hero pays for something small when the story shows them paying and names no sum (a beer handed over for "kredyty" laid on the counter): the GM's own guess is cut to this. See cheapPrice. */
  unpriced?: number;
}

/** A cheap thing in this world: the lower quarter of the sums in the ruleset's price list ("miska makaronu 2 kr, nocleg 5–10 kr, pistolet 150 kr"), at least 1. */
export function cheapPrice(prices: string | null | undefined): number {
  const all = amounts(prices ?? '').filter((n) => n >= 1).sort((a, b) => a - b);
  return all.length ? Math.max(1, all[Math.floor(all.length / 4)]!) : 1;
}

/** The player paying now ("płacę", "zapłacę", "płacimy"), folded. */
const PAYING = /(?<![a-z])(?:place|placimy|zaplace|zaplacimy|placac|reguluje|uiszczam|kladz\w* (?:kredyty|pieniadze|monety|kase))(?![a-z])/;

/** Money or a thing promised, not handed over: "jeśli to zrobisz, dostaniesz pięćdziesiąt", "zapłacę ci po robocie", "dam ci też tę kopertę" (folded). */
const PROMISE = /(?<![a-z])(?:jesli|jezeli|dostaniesz|dostaniecie|otrzymasz|otrzymacie|zaplace|zaplacimy|wyplace|wyplacimy|dam ci|damy ci|dam wam|damy wam|zarobisz|zarobicie)(?![a-z])/;

/** A no to the deal ("nie płacę", "nie biorę tego"), folded; "czemu nie, biorę" is a yes. */
const REFUSAL = /(?<![a-z])nie\s+(?:[a-z]+\s+)?(?:place|zaplace|zaplacimy|kupuje|kupie|kupimy|biore|wezme|bierzemy|wezmiemy|dam|damy|oddam|oddamy|sprzedam|sprzedamy|chce|chcemy|zgadzam|zgodze|potrzebuje)(?![a-z])/;

/** The player selling for a price ("sprzedam ci to za pięć tysięcy", "opchnę za stówę"), folded: with a sum named, only that sum sells the thing. */
const SELLS = /(?<![a-z])(?:sprzeda\w*|sprzedam\w*|opchn\w*|opycha\w*|spienie\w*|odsprzeda\w*)(?![a-z])/;

/** A yes for later, not for now: "zapłacę, jak wrócę", "jeśli zdobędziesz…" (folded). */
const LATER = /(?<![a-z])(?:jesli|jezeli|jak wroce|jak wrocimy|gdy wroce|pozniej|potem|po robocie|nastepnym razem|jutro)(?![a-z])/;

/** A player giving up on something in their own words: "idź sam", "odmawiam", "nie idę", "odpuszczam" (folded); a goal given up is lost on such words, though nothing in the story says so. */
// "Mogę wam je sprzedać, ale nie będę z wami szedł" turned the men's job down (16.12.2026).
const GIVE_UP = /(?<![a-z])(?:odmawiam|odmawiamy|rezygnuje|rezygnujemy|idz sam|idzcie sami|nie ide|nie idziemy|nie pojde|nie pojdziemy|nie pomoge|nie wchodze|beze mnie|nie ma mowy|odpuszczam|odpuszczamy|olewam|olewamy|nie bede(?: [a-z]+){0,3} (?:szedl|szla|isc|pomagal|pomagala|pomagac|robil|robila|robic|wchodzil|wchodzic))(?![a-z])/;

/** The most of one elixir that changes hands in one entry, as the books' schema allows. */
const MAX_ELIXIRS = 5;

/** Quotes shorter than this prove nothing ("Tak", "Masz"). */
const MIN_QUOTE = 8;

function normalize(text: string): string {
  return fold(text)
    .replace(/[„”"'«»‚‘’`]/g, '')
    .replace(/[–\u2014-]/g, ' ')
    .replace(/[.,!?;:()…]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The quote really is in the text: same whole words in the same order, whatever the quotation marks, dashes and letter case ("płacę" is not in "Zapłacę"). A quote cut with an ellipsis is checked piece by piece, in order. */
export function quoted(quote: string | null | undefined, text: string): boolean {
  if (!quote) return false;
  // The narration comes as "speaker: text" lines: a quote running over two lines of one speaker is read without the names between them.
  const plain = text.replace(/^[\p{L}\d_-]+(?::\d+)?: /gmu, '');
  return quotedIn(quote, text) || (plain !== text && quotedIn(quote, plain));
}

function quotedIn(quote: string, text: string): boolean {
  // A cut in the quote may come bracketed, "[...]" or "(…)", as in print.
  const pieces = quote.split(/[[(]?(?:…|\.\.\.)[\])]?/).map(normalize).filter((p) => p.length >= MIN_QUOTE);
  if (!pieces.length) return false;
  const hay = ` ${normalize(text)} `;
  let from = 0;
  for (const p of pieces) {
    const at = hay.indexOf(` ${p} `, from);
    const end = at >= 0 ? at + 1 + p.length : nearly(hay, p, from);
    if (end < 0) return false;
    from = end;
  }
  return true;
}

/** Where a long quote ends in the text when the books changed a word's ending or two ("nie zdążyć zareagować" for "nie zdąży zareagować", 17.12.2026: a stolen bag lost to one letter); -1 when it is not there. One word in ten may differ, and only in its ending, never a number. */
function nearly(hay: string, piece: string, from: number): number {
  const words = piece.split(' ').filter(Boolean);
  if (words.length < 6) return -1;
  const room = Math.max(1, Math.floor(words.length / 10));
  const tokens = [...hay.matchAll(/\S+/g)].filter((m) => m.index! >= from);
  for (let i = 0; i + words.length <= tokens.length; i++) {
    let off = 0;
    for (let k = 0; k < words.length && off <= room; k++) {
      const [a, b] = [words[k]!, tokens[i + k]![0]];
      // Numbers never: "pięćdziesiąt" is not "pięćset".
      if (a !== b) off += a.length >= 4 && b.length >= 4 && a.slice(0, 3) === b.slice(0, 3) && !amounts(a).length && !amounts(b).length && !/\d/.test(a + b) ? 1 : room + 1;
    }
    if (off <= room) {
      const last = tokens[i + words.length - 1]!;
      return last.index! + last[0].length;
    }
  }
  return -1;
}

/** The whole sentence of the narration a quote was cut from ("kartę pracowniczą Vellum" from "Bożena dostrzega na blacie notes, kartę pracowniczą Vellum i dwie miseczki."), or the quote itself when no one sentence holds it. */
function sentenceOf(quote: string, narration: string): string {
  const plain = narration.replace(/^[\p{L}\d_-]+(?::\d+)?: /gmu, '');
  return (plain.match(/[^.!?…\n]+[.!?…]*/g) ?? []).find((x) => quotedIn(quote, x)) ?? quote;
}

/** What the player said as a yes, now: their sentences without the questions, the refusals ("nie płacę") and the yes for later ("zapłacę, jak wrócę"). */
function yesSentences(said: string): string[] {
  return (said.match(/[^.!?…]+[.!?…]*/g) ?? []).map((x) => x.trim()).filter((x) => x && !x.endsWith('?') && !REFUSAL.test(fold(x)) && !LATER.test(fold(x)));
}

export function yesOf(said: string): string {
  return yesSentences(said).join(' ');
}

/** A quote that speaks of a thing without naming it: "Urządzenie rozpada się", "To pęka", "rzuca nim". */
const UNNAMED_THING = /^(urzadzenie|przedmiot|sprzet|rzecz|to|ono|ona|on|obudowa|resztki|szczatki|kawalki)(?![a-z])|(?<![a-z])(nim|nia|je)(?![a-z])/;

/** The sentence just before the quote names the thing ("Bożena uderza nośnikiem o burtę. Urządzenie rozpada się na kawałki"): the story shows it go over two sentences. Only when the quote speaks of it without a name, and never when it names another thing the hero carries. */
function namedJustBefore(quote: string, narration: string, name: string, carried: string[]): boolean {
  if (!UNNAMED_THING.test(fold(quote).trim())) return false;
  const sentences = (narration.replace(/^[\p{L}\d_-]+(?::\d+)?: /gmu, '').match(/[^.!?…\n]+[.!?…]*/g) ?? []).map((x) => x.trim()).filter(Boolean);
  const at = sentences.findIndex((x) => quoted(quote, x));
  return at > 0 && names(sentences[at - 1], name) && !carried.some((x) => !names(x, name) && names(quote, x));
}

/** The text names this thing: one of its longer words in any declined form ("latarka" in "Twoja latarka pęka" for "Latarka czołowa"). */
export function names(text: string, name: string): boolean {
  const words = fold(text).match(/\p{L}+/gu) ?? [];
  const stems = (fold(name).match(/\p{L}{4,}/gu) ?? []).map((w) => w.slice(0, Math.max(4, w.length - 2)));
  return stems.some((stem) => words.some((w) => w.startsWith(stem)));
}

/** Number words in any case, folded: "pięćdziesięciu" and "dwustu" count as much as "pięćdziesiąt" and "dwieście". */
const NUMBER_WORDS: [RegExp, number][] = [
  [/^(dziewiecset|dziewieciuset|dziewieciomaset)$/, 900],
  [/^(osiemset|osmiuset)$/, 800],
  [/^(siedemset|siedmiuset)$/, 700],
  [/^(szescset|szesciuset)$/, 600],
  [/^(piecset|pieciuset)$/, 500],
  [/^(czterysta|czterystu|czterystoma)$/, 400],
  [/^(trzysta|trzystu|trzystoma)$/, 300],
  [/^(dwiescie|dwustu|dwustoma)$/, 200],
  [/^(sto|stu|stoma)$/, 100],
  [/^dziewiecdziesi(at|eciu|ecioma)$/, 90],
  [/^osiemdziesi(at|eciu|ecioma)$/, 80],
  [/^siedemdziesi(at|eciu|ecioma)$/, 70],
  [/^szescdziesi(at|eciu|ecioma)$/, 60],
  [/^piecdziesi(at|eciu|ecioma)$/, 50],
  [/^czterdzie(sci|stu|stoma)$/, 40],
  [/^trzydzie(sci|stu|stoma)$/, 30],
  [/^(dwadziescia|dwudziestu|dwudziestoma)$/, 20],
  [/^dziewietna(scie|stu|stoma)$/, 19],
  [/^osiemna(scie|stu|stoma)$/, 18],
  [/^siedemna(scie|stu|stoma)$/, 17],
  [/^szesna(scie|stu|stoma)$/, 16],
  [/^pietna(scie|stu|stoma)$/, 15],
  [/^czterna(scie|stu|stoma)$/, 14],
  [/^trzyna(scie|stu|stoma)$/, 13],
  [/^(dwanascie|dwunastu|dwunastoma)$/, 12],
  [/^jedena(scie|stu|stoma)$/, 11],
  [/^dziesie(c|ciu|cioma)$/, 10],
  [/^dziewie(c|ciu|cioma)$/, 9],
  [/^(osiem|osmiu|osmioma)$/, 8],
  [/^(siedem|siedmiu|siedmioma)$/, 7],
  [/^szes(c|ciu|cioma)$/, 6],
  [/^pie(c|ciu|cioma)$/, 5],
  [/^(cztery|czterech|czterem|czterema)$/, 4],
  [/^(trzy|trzech|trzem|trzema)$/, 3],
  [/^(dwa|dwie|dwoch|dwu|dwom|dwoma|dwiema)$/, 2],
  [/^(poltora|poltorej)$/, 1.5],
  [/^pol$/, 0.5],
  [/^(jeden|jedna|jedno|jednego|jednej|jednym|jednemu)$/, 1],
];
/** Words that count what comes before them ("dwa tysiące", "dwie stówy", "pięć dych", "pół stówy"), folded. */
const TIMES: [RegExp, number][] = [
  [/^tysi(ac|ace|ecy|aca|acu|acem|acami|acach)$/, 1000],
  [/^stow(a|y|e|ie|ka|ki|ke|ek|ami|ach|om)?$/, 100],
  [/^(dych(a|y|e|ami|ach|om)?|dysz(ka|ki|ke|ek))$/, 10],
];

/** A word for money after a number, folded: "kredyt", "monet", "kr", "sztuk złota". */
const MONEY_WORD = /^(?:kredyt\w*|kr|monet\w*|sztuk\w*|zlot\w*|zl|sk|srebr\w*|miedziak\w*|grosz\w*|dolar\w*|eurodolar\w*|euro|zeton\w*|marek|marka|marke|talar\w*|dukat\w*|kred\w*)$/;

/** Every amount the text names, in digits ("50", "1 000") or in words, in any case, the way people say it too ("stówa", "trzy dychy"). */
export function amounts(text: string): number[] {
  const out = [...text.matchAll(/\d{1,3}(?:[ .]\d{3})+(?!\d)|\d+/g)].map((m) => Number(m[0].replace(/[ .]/g, '')));
  let total = 0;
  let group = 0;
  let open = false;
  let one = false;
  // "Jedną ręką", "jeden z mężczyzn": a lone "one" is a sum only when money follows it ("jeden kredyt", "jedna moneta"), 16.12.2026.
  const flush = (next = '') => {
    if (open && !(one && total + group === 1 && !MONEY_WORD.test(next))) out.push(total + group);
    total = 0;
    group = 0;
    open = false;
    one = false;
  };
  for (const word of fold(text).split(/[^a-z]+/)) {
    const times = TIMES.find(([re]) => re.test(word));
    if (times) {
      total += (group || 1) * times[1];
      group = 0;
      open = true;
      one = false;
      continue;
    }
    const hit = NUMBER_WORDS.find(([re]) => re.test(word));
    if (hit) {
      one = !open && hit[1] === 1;
      group += hit[1];
      open = true;
    } else flush(word);
  }
  flush();
  return out;
}

/** The quote names this amount, in digits or in words. */
export function amountIn(quote: string | null | undefined, n: number): boolean {
  return !!quote && amounts(quote).includes(Math.abs(n));
}

/** "klucz-serwisowy" as a thing's name: "Klucz serwisowy". */
function thingName(id: string): string {
  const words = id.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Things the model booked as ordinary items that are the world's elixirs ("Medpak" is the medpak): moved to the elixirs, so they count in the hero's kit and a sale or a use takes them off the count. An elixir booked under its name gets its id. */
export function elixirsBooked(l: Ledger, elixirs: { id: string; name: string }[]): Ledger {
  const which = (name: string) => elixirs.find((e) => fold(e.name) === fold(name).trim() || e.id === fold(name).trim().replace(/\s+/g, '-'));
  const moved = l.items.filter((i) => which(i.name));
  // An elixir booked under its name ("Medpak") instead of its id is the same elixir.
  const named = l.elixirs.map((e) => (elixirs.some((x) => x.id === e.id) ? e : { ...e, id: which(e.id)?.id ?? e.id }));
  // An id the world has no elixir for ("klucz-serwisowy") is a thing booked in the wrong column: it goes to the things and passes their checks, instead of a "service key in a vial".
  const unknown = named.filter((e) => !elixirs.some((x) => x.id === e.id));
  const things = unknown.filter((e) => e.count !== 0).map((e) => ({ seat: e.seat, name: thingName(e.id), count: Math.abs(e.count), gone: e.count < 0, evidence: e.evidence, consent: e.consent }));
  return {
    ...l,
    items: [...l.items.filter((i) => !which(i.name)), ...things],
    elixirs: [...named.filter((e) => !unknown.includes(e)), ...moved.map((i) => ({ seat: i.seat, id: which(i.name)!.id, count: i.gone ? -i.count : i.count, evidence: i.evidence, consent: i.consent }))],
  };
}

/**
 * Keeps only the entries the turn proves. Money paid out needs a narration quote of the handover and its amount said in this turn, and a promise is no payment; money, things or elixirs given away need the yes of that hero's own player in their own words (no question, refusal or yes for later); a thing or an elixir gained needs the narration to hand it over (a promise of it is not that), in a trade the deal too, and nothing comes to anyone when a payment of the turn is refused; something lost without a deal needs the narration to show this very thing go; an elixir the rules let the hero use this turn is the rules' to count, and no more than five change hands at once. A goal closes on what the narration shows (a player saying "done" is no proof); the chapter's goal on the screens (0) too, while it is open. A goal the story made impossible is struck out on the narration's word too, or on the player's own words giving it up, never the chapter's own, and never one the books also call done. Someone joins the heroes only from the people here, on what the narration shows, up to the limit.
 */
/** A player's words of getting rid of their own thing: "wyrzucam", "oddaję", "zostawiam", "niszczę", "rzucam". */
const GETS_RID = /(?<![a-z])(?:wy|od|po|z)?rzuc\w*|(?<![a-z])odda\w*|(?<![a-z])zostawi\w*|(?<![a-z])(?:z|roz)?niszcz\w*|(?<![a-z])(?:roz|po|z)lam\w*|(?<![a-z])spal\w*|(?<![a-z])porzuc\w*|(?<![a-z])topi\w*|(?<![a-z])wyrzuc\w*/;

/** A thing that falls or lies about ("czytnik upuszcza na podłogę", "na stole leży klucz", "puszcza z ręki klucz, który uderza o beton") is nobody's yet; the quote has to show a hand take it. */
const DROPPED = /(?<![a-z])(?:upuszcz|upad|spad|wypad|lezy|leza|lezal|toczy sie|turla|wypuszcz|puszcza z r[ae]k|uderza o (?:beton|podlog|ziemi|posadzk|bruk))\w*/;
/** Seen, not had: "dostrzega porzuconą baterię", "w koszu błyska obudowa", and what a bag holds, told in answer to a question ("W torbie znajduje się prototyp neurochipu", 17.12.2026: it went into the pack while the bag lay on the floor). */
const SEEN = /(?<![a-z])(?:dostrzeg|zauwaz|widzi|widac|widza|blyska|blyszcz|polyskuj|wystaj|spoczywa|majacz|znajduj[ea] sie|kryj[ea] sie)\w*/;
/** A dish or a drink served at the table ("Kwit podaje Bożenie talerz zupy") is eaten there, not carried: it is booked only when it goes into a bag or is taken for the road. */
const MEAL = /(?<![a-z])(?:zup[aeyi]?|potrawk\w*|gulasz\w*|wywar\w*|posil\w*|danie|dania|obiad\w*|kolacj\w*|sniadani\w*|piwo|piwa|herbat\w*|kawa|kawe|kawy|grog\w*|wodk\w*|bimbr?\w*|drink\w*|kanapk\w*)(?![a-z])/;
/** A dish or a drink served to be had on the spot ("piwo", "talerz zupy"): paid for, it goes down the hero's throat, not into the pack. */
export function servedMeal(name: string): boolean {
  return MEAL.test(fold(name));
}
const TO_GO = /(?<![a-z])(?:na droge|na wynos|na pozniej|zawin\w*|zawij\w*|zapakow\w*|pakuj\w*|chowa\w*|schowa\w*|do torby|do plecaka|do kieszeni|do sakwy|do manierki|do termosu)(?![a-z])/;
const TAKEN = /(?<![a-z])(?:bierz|bierze|wezm|wzi|podnios|podnosi|zabier|zgarni|chowa|schowa|wrecz|poda|daje|dal|dala|oddaj|lapie|zlapa|chwyt|przejm|wklada|wlozy|trzyma|sieg|siega|zdobyw|zdoby|wyjm|wyjal|wyjel|wyciag)\w*/;

/** The hero's own hand on money already there: "podnoszę żetony z baru", "chowam pieniądze do kieszeni". */
const PICKS_UP = /(?<![a-z])(?:podnos|podnios|zbier|zgarn|chowa|schowa|biore|zabier|wkladam|wloze|przelicz|sprzatam)\w*/;
/** Someone handing money over: "odlicza", "wręcza ci", "rzuca przed ciebie", "przelewa". */
const GIVER = /(?<![a-z])(?:wrecz|podaj|poda|daje|dal|dala|odlicz|rzuca|rzucil|placi|zaplac|wyplac|przelew|przesyl|wysyl|wcisk|kladzie|polozy|trzymaj|masz)\w*/;

/** The story speaking to both heroes: "płaci wam", "każdemu z was", "obojgu". */
const BOTH = /(?<![a-z])(?:wam|wami|was|wasz\w*|kazde\w*|obojgu|oboje|obu|obydw\w*)(?![a-z])/;
/** Money that ends with the hero: "dostajesz", "wpływa na konto", "masz sto kredytów", "portfel bohatera". */
const RECEIVES = /(?<![a-z])(?:dostajesz|dostajecie|otrzymujesz|otrzymujecie|zgarniasz|zgarniacie|bierzesz|bierzecie|chowasz|chowacie|przyjmujesz|odbierasz|zarabiasz|inkasujesz|masz|macie|wplyw\w*|wplyn\w*|zasil\w*|bohater\w*)(?![a-z])/;
/** Money that leaves the hero: "bierze od ciebie", "z twojego konta". */
const FROM_YOU = /(?<![a-z])(?:od ciebie|od was|z twojego|z twoich|z waszego|z waszych)(?![a-z])/;

/** The story speaking to the hero: "podaje ci", "przed tobą", "twój". */
const YOU = /(?<![a-z])(?:ci|cie|ciebie|tobie|toba|twoj\w*|twoi\w*|wam|wami|was|wasz\w*)(?![a-z])/;

/** Words the books write for a thing that came or went, not for what became of it ("added" for the canister just taken, 16.12.2026). */
const NO_STATE = /^(?:added|removed|new|taken|gone|changed|dodan\p{L}*|zabran\p{L}*|wziet\p{L}*|wyjet\p{L}*|nowy|nowa|nowe|zmienion\p{L}*)$/u;

export function verifyLedger(l: Ledger, turn: LedgerTurn, state: LedgerState): { accepted: Ledger; rejected: { entry: unknown; why: string }[] } {
  const all = `${turn.said['1']}\n${turn.said['2']}\n${turn.narration}`;
  const rejected: { entry: unknown; why: string }[] = [];
  const keep = <T>(entry: T, why: string | null): boolean => {
    if (why) rejected.push({ entry, why });
    return !why;
  };
  const agreed = (seat: '1' | '2', consent: string | null) => {
    // Only what the player said as a yes, now: a question, a no or a yes for later is no consent, even quoted in part.
    const yes = yesSentences(turn.said[seat]);
    // A short yes ("Płacę.", "Dobra, biorę.") is consent when it is a whole sentence or a whole part of one.
    return quoted(consent, yes.join(' ')) || (!!consent && !!normalize(consent) && yes.flatMap((s) => s.split(/[,;:]/)).some((s) => normalize(s) === normalize(consent)));
  };
  // "Podaje go dziewczynie" hands the thing to someone else: a hero whose player did not act gets it only when the quote names them, and no hero gets what the quote hands to the other one.
  const calls = (seat: '1' | '2', quote: string) => (turn.heroes?.[seat] ?? []).some((n) => new RegExp(`(?<![a-z])${fold(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`).test(fold(quote)));
  const forHero = (seat: '1' | '2', quote: string, name?: string): boolean => {
    if (!turn.heroes || calls(seat, quote)) return true;
    const other = seat === '1' ? '2' : '1';
    // The story's "ci" and "tobie" speak to the hero who acted.
    if (turn.said[seat].trim()) return YOU.test(fold(quote)) || !calls(other, quote);
    // "Podajesz mu kryształ": the hero who acted hands over what they carry, so it goes to the other hero.
    return !!name && !!turn.said[other].trim() && (state.carried?.[other] ?? []).some((x) => fold(x).includes(fold(name)) || fold(name).includes(fold(x)));
  };
  // The hero named in any case ("Śrubie", "przed Śrubą") or spoken to.
  const named = (seat: '1' | '2', quote: string) => (turn.heroes?.[seat] ?? []).some((n) => fold(n).length >= 3 && new RegExp(`(?<![a-z])${fold(n).slice(0, Math.max(3, fold(n).length - 1)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[a-z]{0,4}(?![a-z])`).test(fold(quote)));
  const reaches = (seat: '1' | '2', quote: string) => {
    const q = fold(quote);
    if (FROM_YOU.test(q) && !RECEIVES.test(q)) return false;
    return YOU.test(q) || RECEIVES.test(q) || BOTH.test(q) || named(seat, quote);
  };
  // What the player sells with a sum named, said as a yes now.
  // The price is what follows "za": "te dwie szklanki za pięć tysięcy" asks 5000, not 2.
  const asking = (x: string) => amounts(fold(x).split(/(?<![a-z])za(?![a-z])/).slice(1).join(' '));
  const pricedSales = (seat: '1' | '2') => yesSentences(turn.said[seat]).filter((x) => SELLS.test(fold(x)) && asking(x).length > 0);
  const coins = l.coins.filter((c) => {
    if (c.delta === 0) return keep(c, 'zero');
    if (!quoted(c.evidence, all)) return keep(c, 'dowodu nie ma w turze');
    if (c.delta > 0 && !quoted(c.evidence, turn.narration)) return keep(c, 'wypłaty nie ma w narracji');
    if (c.delta > 0 && PROMISE.test(fold(c.evidence))) return keep(c, 'obietnica, nie zapłata');
    // What comes in is what the story counted out, never the sum the player names: "podnoszę te sto tysięcy" over chips the story only called scattered gave 100 000 (16.12.2026).
    if (c.delta > 0 && !amountIn(c.evidence, c.delta) && !amountIn(turn.narration, c.delta)) return keep(c, 'kwoty wpływu nie podała narracja');
    // The quote shows the money handed over; the amount is often said a line before ("Masz dwieście kredytów." then "Kasimir wręcza ci kopertę").
    // A small purchase the story shows paid with no sum said ("chwyta kolejne kredyty i kładzie drugi kufel") costs what something cheap costs in this world, never the GM's unsaid guess and never nothing: the second beer had been free (16.12.2026).
    if (c.delta < 0 && !amountIn(all, c.delta) && state.unpriced && PAYING.test(fold(turn.said[c.seat])) && agreed(c.seat, c.consent)) c.delta = -Math.min(-c.delta, state.unpriced);
    else if (!amountIn(c.evidence, c.delta) && !amountIn(c.consent, c.delta) && !amountIn(all, c.delta)) return keep(c, 'kwota nie padła w turze');
    if (c.delta < 0 && !agreed(c.seat, c.consent)) return keep(c, 'wydatek bez zgody gracza');
    // Money in the sum the player named comes in only when the story shows someone paying it: found in a box ("w skrzynce jest 2137 kredytów") the GM only said it back, and the player's own "sprzedaję szklanki za pięć tysięcy" is no consent to be paid; a barman's "Dobra, biorę" gave 5000 for two glasses (16.12.2026).
    // Asked one sum for a thing, the player is not paid another: the barman's "Bierz te 5 kr" for glasses offered at 5000 is a counter-offer the player has not taken, and it took the glasses (17.12.2026).
    if (c.delta > 0 && pricedSales(c.seat).length && !pricedSales(c.seat).some((s) => asking(s).includes(c.delta))) return keep(c, 'kontroferta, gracz chciał innej kwoty');
    if (c.delta > 0 && amountIn(turn.said[c.seat], c.delta) && !GIVER.test(fold(sentenceOf(c.evidence, turn.narration)))) return keep(c, 'kwotę podał sam gracz, nikt jej nie wypłacił');
    // The sum the hero got a turn or two ago, picked up from where the story left it lying, with nobody paying now: the purse has it already.
    if (c.delta > 0 && state.gained?.[c.seat]?.includes(c.delta) && PICKS_UP.test(fold(turn.said[c.seat])) && !GIVER.test(fold(sentenceOf(c.evidence, turn.narration)))) return keep(c, 'te pieniądze już są w portfelu');
    // Money laid on the counter for the other hero's meal is not money for that hero: what comes in has to come to this hero, or to both ("płaci wam").
    if (c.delta > 0 && !forHero(c.seat, c.evidence) && !BOTH.test(fold(c.evidence))) return keep(c, 'cytat nie mówi o tym bohaterze');
    // Money comes in only when the story shows it reaching the hero ("kładzie przed tobą", "wręcza Śrubie", "na twoje konto"): a bare "terminal potwierdza przelew" after the hero's own tip gave the tip back as income, and the coffee refund the player asked for came as 50 000 (16.12.2026).
    if (c.delta > 0 && !reaches(c.seat, c.evidence) && !reaches(c.seat, sentenceOf(c.evidence, turn.narration))) return keep(c, 'nie widać, że pieniądze trafiają do bohatera');
    return keep(c, null);
  });
  // Money this hero was to pay: what came in this turn is the other half of a trade, and it comes only with the deal. A payment refused (whoever was to pay, one hero may buy for the other) brings nothing to anyone.
  const paying = (seat: '1' | '2') => l.coins.some((c) => c.seat === seat && c.delta < 0);
  const refused = l.coins.some((c) => c.delta < 0 && !coins.includes(c));
  // The canister taken out of the crate the hero carries, with one canister in the pack already, is that canister: the story put it back in the crate, the pack does not get a second (16.12.2026).
  const outOfOwn = (seat: '1' | '2', name: string, text: string): boolean => {
    const pack = state.carried?.[seat] ?? [];
    // The same thing, not one that shares a word: "Podstawka pod kubek" is no "Plastikowy kubek" (16.12.2026). One name's first word stands in the other ("Puszka z logo firmy" and "Metalowa puszka").
    const head = (x: string) => fold(x).match(/\p{L}{3,}/u)?.[0] ?? '';
    const same = (x: string) => names(x, name) && names(name, x) && (names(x, head(name)) || names(name, head(x)));
    if (!pack.some(same)) return false;
    const sources = [...fold(text).matchAll(/(?<!\p{L})(?:z|ze|spod|zza)\s+(\p{L}+(?:\s+\p{L}+)?)/gu)].map((m) => m[1]!);
    return sources.some((src) => pack.some((x) => !same(x) && names(src, x)));
  };
  const goods = <T extends { seat: '1' | '2'; evidence: string; consent: string | null }>(e: T, losing: boolean, name?: string): boolean => {
    if (!quoted(e.evidence, all)) return keep(e, 'dowodu nie ma w turze');
    // Given away on the player's own yes (players call things their own way: "korzeń" for the mistletoe root), lost without a word only when the story shows this very thing go.
    // The story may say "rzuca nim w stronę nocy" of what the player named themselves this turn ("Wyrzucam komunikator przez okno").
    const own = !!name && yesSentences(turn.said[e.seat]).some((x) => names(x, name) && GETS_RID.test(fold(x)));
    // A thing sold for a sum goes only with that sum paid: the sale is the player's yes to that price, not to any.
    if (losing && pricedSales(e.seat).some((x) => (quoted(e.consent, x) || (!!name && names(x, name))) && !coins.some((c) => c.seat === e.seat && asking(x).includes(c.delta)))) return keep(e, 'sprzedaż za cenę, której nikt nie zapłacił');
    if (losing) return keep(e, agreed(e.seat, e.consent) || (quoted(e.evidence, turn.narration) && (!name || names(e.evidence, name) || own || namedJustBefore(e.evidence, turn.narration, name, state.carried?.[e.seat] ?? []))) ? null : 'strata bez zgody i bez narracji');
    // What a hero gets the story has to show: the player's "biorę miecz z gabloty" is a wish until the narration hands it over.
    if (!quoted(e.evidence, turn.narration)) return keep(e, 'zdobyczy nie ma w narracji');
    if (PROMISE.test(fold(e.evidence))) return keep(e, 'obietnica, nie przekazanie');
    // Read in its whole sentence: "kartę pracowniczą Vellum" may be the end of "Bożena dostrzega na blacie…".
    const told = fold(sentenceOf(e.evidence, turn.narration));
    if (DROPPED.test(told) && !TAKEN.test(told)) return keep(e, 'leży, nikt tego nie wziął');
    if (SEEN.test(told) && !TAKEN.test(told)) return keep(e, 'tylko to widać, nikt tego nie wziął');
    // A meal the other hero already carries (soup taken for the road last time) is a thing passed between them, and it comes over.
    const fromHero = !!name && (['1', '2'] as const).some((s) => s !== e.seat && (state.carried?.[s] ?? []).some((x) => fold(x).includes(fold(name)) || fold(name).includes(fold(x))));
    if (name && MEAL.test(fold(name)) && !TO_GO.test(fold(e.evidence)) && !fromHero) return keep(e, 'posiłek do zjedzenia na miejscu, nie zdobycz');
    if (!forHero(e.seat, e.evidence, name)) return keep(e, 'cytat nie mówi o tym bohaterze');
    if (name && outOfOwn(e.seat, name, `${turn.said[e.seat]} ${told}`)) return keep(e, 'tę rzecz bohater już ma, wyjął ją ze swojej');
    if (refused) return keep(e, 'zapłata odrzucona, więc i towar');
    return keep(e, paying(e.seat) && !agreed(e.seat, e.consent) ? 'wymiana bez zgody gracza' : null);
  };
  const items = l.items.filter((i) => goods(i, i.gone, i.name));
  const elixirs = l.elixirs.filter((e) => (e.count === 0 ? keep(e, 'zero') : Math.abs(e.count) > MAX_ELIXIRS ? keep(e, 'za dużo naraz') : e.count < 0 && e.seat === turn.using ? keep(e, 'zużycie liczy mechanika') : goods(e, e.count < 0)));
  const closing = new Set<number>();
  // Done and lost in one turn is the model unsure: the goal stays open.
  const torn = new Set(l.goalsDone.filter((g) => l.goalsLost.some((x) => x.id === g.id)).map((g) => g.id));
  const close = (g: { id: number; evidence: string }, lost: boolean) => {
    if (!state.openGoals.includes(g.id) || closing.has(g.id)) return keep(g, 'nie ma takiego otwartego celu');
    if (torn.has(g.id)) return keep(g, 'zrobiony i stracony naraz');
    // The chapter's goal is the chapter's: a defeat does not strike it out, the story goes on towards it.
    if (lost && g.id === 0) return keep(g, 'celu rozdziału się nie skreśla');
    // Given up by the player in their own words, a goal is lost though the story has not said so yet.
    const givenUp = lost && GIVE_UP.test(fold(g.evidence)) && quoted(g.evidence, `${turn.said['1']}\n${turn.said['2']}`);
    if (!givenUp && !quoted(g.evidence, turn.narration)) return keep(g, 'dowodu nie ma w narracji');
    closing.add(g.id);
    return keep(g, null);
  };
  const goalsDone = l.goalsDone.filter((g) => close(g, false));
  const goalsLost = l.goalsLost.filter((g) => close(g, true));
  const party = new Set(state.companions);
  const companions = l.companions.filter((c) => {
    if (!quoted(c.evidence, all)) return keep(c, 'dowodu nie ma w turze');
    if (c.join) {
      // Joining is the story's word, not the player's: "a my razem z nim" is a wish until the narration shows them go on together.
      if (!quoted(c.evidence, turn.narration)) return keep(c, 'dołączenia nie ma w narracji');
      if (!state.present.includes(c.npc)) return keep(c, 'tej postaci tu nie ma');
      if (party.has(c.npc)) return keep(c, 'już idzie z bohaterami');
      if (party.size >= state.maxCompanions) return keep(c, 'drużyna pełna');
      party.add(c.npc);
      return keep(c, null);
    }
    if (!party.has(c.npc)) return keep(c, 'nie szła z bohaterami');
    party.delete(c.npc);
    return keep(c, null);
  });
  // The scene's things and the sellers' prices come from the story alone: a sentence of the narration, never the player's word ("na podłodze leży sto tysięcy").
  const narrated = (e: { evidence: string }) => quoted(e.evidence, turn.narration);
  const shown = l.shown.filter((t) => keep(t, !narrated(t) ? 'rzeczy nie pokazała narracja' : !names(t.evidence, t.name) ? 'cytat nie mówi o tej rzeczy' : null)).map((t) => ({ ...t, amount: t.amount && amountIn(t.evidence, t.amount) ? t.amount : null }));
  const offers = l.offers.filter((o) => keep(o, !narrated(o) ? 'ceny nie podała narracja' : !amountIn(o.evidence, o.price) ? 'kwota nie padła w cytacie' : !state.present.includes(o.npc) ? 'sprzedawcy nie ma w scenie' : null));
  // A thing's new state is the story's, and only of a thing the hero carries: the player's "otwieram skrzynkę" opens nothing until the narration does.
  const mine = (seat: '1' | '2', name: string) => (state.carried?.[seat] ?? []).some((x) => names(name, x) || names(x, name));
  const changed = l.changed.filter((c) => keep(c, !narrated(c) ? 'zmiany nie pokazała narracja' : !mine(c.seat, c.name) ? 'bohater tego nie ma' : NO_STATE.test(fold(c.state.trim())) ? 'to nie jest stan rzeczy' : null));
  return { accepted: { coins, items, elixirs, goalsDone, goalsLost, companions, shown, offers, changed }, rejected };
}
