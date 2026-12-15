import type { Ledger } from './protocol';
import { fold } from './text';

/** One turn as the books see it: what each player said at the table, and what the GM narrated. */
export interface LedgerTurn {
  said: Record<'1' | '2', string>;
  narration: string;
  /** The seat whose hero the rules already let use an elixir this turn: the rules took it off the count, the books do not take it twice. */
  using?: '1' | '2';
}

/** What the books may change: the goals still open, who is here and who walks with the heroes. A purse too thin is the trade's business (settleTrades refuses the whole deal and tells the player), not the books'. */
export interface LedgerState {
  openGoals: number[];
  present: string[];
  companions: string[];
  maxCompanions: number;
}

/** Money or a thing promised, not handed over: "jeśli to zrobisz, dostaniesz pięćdziesiąt", "zapłacę ci po robocie", "dam ci też tę kopertę" (folded). */
const PROMISE = /(?<![a-z])(?:jesli|jezeli|dostaniesz|dostaniecie|otrzymasz|otrzymacie|zaplace|zaplacimy|wyplace|wyplacimy|dam ci|damy ci|dam wam|damy wam|zarobisz|zarobicie)(?![a-z])/;

/** A no to the deal ("nie płacę", "nie biorę tego"), folded; "czemu nie, biorę" is a yes. */
const REFUSAL = /(?<![a-z])nie\s+(?:[a-z]+\s+)?(?:place|zaplace|zaplacimy|kupuje|kupie|kupimy|biore|wezme|bierzemy|wezmiemy|dam|damy|oddam|oddamy|sprzedam|sprzedamy|chce|chcemy|zgadzam|zgodze|potrzebuje)(?![a-z])/;

/** A yes for later, not for now: "zapłacę, jak wrócę", "jeśli zdobędziesz…" (folded). */
const LATER = /(?<![a-z])(?:jesli|jezeli|jak wroce|jak wrocimy|gdy wroce|pozniej|potem|po robocie|nastepnym razem|jutro)(?![a-z])/;

/** A player giving up on something in their own words: "idź sam", "odmawiam", "nie idę", "odpuszczam" (folded); a goal given up is lost on such words, though nothing in the story says so. */
const GIVE_UP = /(?<![a-z])(?:odmawiam|odmawiamy|rezygnuje|rezygnujemy|idz sam|idzcie sami|nie ide|nie idziemy|nie pojde|nie pojdziemy|odpuszczam|odpuszczamy|olewam|olewamy)(?![a-z])/;

/** The most of one elixir that changes hands in one entry, as the books' schema allows. */
const MAX_ELIXIRS = 5;

/** Quotes shorter than this prove nothing ("Tak", "Masz"). */
const MIN_QUOTE = 8;

function normalize(text: string): string {
  return fold(text)
    .replace(/[„”"'«»‚‘’`]/g, '')
    .replace(/[–—-]/g, ' ')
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
  const pieces = quote.split(/…|\.\.\./).map(normalize).filter((p) => p.length >= MIN_QUOTE);
  if (!pieces.length) return false;
  const hay = ` ${normalize(text)} `;
  let from = 0;
  for (const p of pieces) {
    const at = hay.indexOf(` ${p} `, from);
    if (at < 0) return false;
    from = at + 1 + p.length;
  }
  return true;
}

/** What the player said as a yes, now: their sentences without the questions, the refusals ("nie płacę") and the yes for later ("zapłacę, jak wrócę"). */
function yesSentences(said: string): string[] {
  return (said.match(/[^.!?…]+[.!?…]*/g) ?? []).map((x) => x.trim()).filter((x) => x && !x.endsWith('?') && !REFUSAL.test(fold(x)) && !LATER.test(fold(x)));
}

export function yesOf(said: string): string {
  return yesSentences(said).join(' ');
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

/** Every amount the text names, in digits ("50", "1 000") or in words, in any case, the way people say it too ("stówa", "trzy dychy"). */
function amounts(text: string): number[] {
  const out = [...text.matchAll(/\d{1,3}(?:[ .]\d{3})+(?!\d)|\d+/g)].map((m) => Number(m[0].replace(/[ .]/g, '')));
  let total = 0;
  let group = 0;
  let open = false;
  const flush = () => {
    if (open) out.push(total + group);
    total = 0;
    group = 0;
    open = false;
  };
  for (const word of fold(text).split(/[^a-z]+/)) {
    const times = TIMES.find(([re]) => re.test(word));
    if (times) {
      total += (group || 1) * times[1];
      group = 0;
      open = true;
      continue;
    }
    const hit = NUMBER_WORDS.find(([re]) => re.test(word));
    if (hit) {
      group += hit[1];
      open = true;
    } else flush();
  }
  flush();
  return out;
}

/** The quote names this amount, in digits or in words. */
export function amountIn(quote: string | null | undefined, n: number): boolean {
  return !!quote && amounts(quote).includes(Math.abs(n));
}

/** Things the model booked as ordinary items that are the world's elixirs ("Medpak" is the medpak): moved to the elixirs, so they count in the hero's kit and a sale or a use takes them off the count. An elixir booked under its name gets its id. */
export function elixirsBooked(l: Ledger, elixirs: { id: string; name: string }[]): Ledger {
  const which = (name: string) => elixirs.find((e) => fold(e.name) === fold(name).trim() || e.id === fold(name).trim().replace(/\s+/g, '-'));
  const moved = l.items.filter((i) => which(i.name));
  // An elixir booked under its name ("Medpak") instead of its id is the same elixir.
  const named = l.elixirs.map((e) => (elixirs.some((x) => x.id === e.id) ? e : { ...e, id: which(e.id)?.id ?? e.id }));
  return {
    ...l,
    items: l.items.filter((i) => !which(i.name)),
    elixirs: [...named, ...moved.map((i) => ({ seat: i.seat, id: which(i.name)!.id, count: i.gone ? -i.count : i.count, evidence: i.evidence, consent: i.consent }))],
  };
}

/**
 * Keeps only the entries the turn proves. Money paid out needs a narration quote of the handover and its amount said in this turn, and a promise is no payment; money, things or elixirs given away need the yes of that hero's own player in their own words (no question, refusal or yes for later); a thing or an elixir gained needs the narration to hand it over (a promise of it is not that), in a trade the deal too, and nothing comes to anyone when a payment of the turn is refused; something lost without a deal needs the narration to show this very thing go; an elixir the rules let the hero use this turn is the rules' to count, and no more than five change hands at once. A goal closes on what the narration shows (a player saying "done" is no proof); the chapter's goal on the screens (0) too, while it is open. A goal the story made impossible is struck out on the narration's word too, or on the player's own words giving it up, never the chapter's own, and never one the books also call done. Someone joins the heroes only from the people here, on what the narration shows, up to the limit.
 */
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
  const coins = l.coins.filter((c) => {
    if (c.delta === 0) return keep(c, 'zero');
    if (!quoted(c.evidence, all)) return keep(c, 'dowodu nie ma w turze');
    if (c.delta > 0 && !quoted(c.evidence, turn.narration)) return keep(c, 'wypłaty nie ma w narracji');
    if (c.delta > 0 && PROMISE.test(fold(c.evidence))) return keep(c, 'obietnica, nie zapłata');
    // The quote shows the money handed over; the amount is often said a line before ("Masz dwieście kredytów." then "Kasimir wręcza ci kopertę").
    if (!amountIn(c.evidence, c.delta) && !amountIn(c.consent, c.delta) && !amountIn(all, c.delta)) return keep(c, 'kwota nie padła w turze');
    if (c.delta < 0 && !agreed(c.seat, c.consent)) return keep(c, 'wydatek bez zgody gracza');
    return keep(c, null);
  });
  // Money this hero was to pay: what came in this turn is the other half of a trade, and it comes only with the deal. A payment refused (whoever was to pay, one hero may buy for the other) brings nothing to anyone.
  const paying = (seat: '1' | '2') => l.coins.some((c) => c.seat === seat && c.delta < 0);
  const refused = l.coins.some((c) => c.delta < 0 && !coins.includes(c));
  const goods = <T extends { seat: '1' | '2'; evidence: string; consent: string | null }>(e: T, losing: boolean, name?: string): boolean => {
    if (!quoted(e.evidence, all)) return keep(e, 'dowodu nie ma w turze');
    // Given away on the player's own yes (players call things their own way: "korzeń" for the mistletoe root), lost without a word only when the story shows this very thing go.
    if (losing) return keep(e, agreed(e.seat, e.consent) || (quoted(e.evidence, turn.narration) && (!name || names(e.evidence, name))) ? null : 'strata bez zgody i bez narracji');
    // What a hero gets the story has to show: the player's "biorę miecz z gabloty" is a wish until the narration hands it over.
    if (!quoted(e.evidence, turn.narration)) return keep(e, 'zdobyczy nie ma w narracji');
    if (PROMISE.test(fold(e.evidence))) return keep(e, 'obietnica, nie przekazanie');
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
  return { accepted: { coins, items, elixirs, goalsDone, goalsLost, companions }, rejected };
}
