import { describe, expect, it } from 'vitest';
import { amountIn, elixirsBooked, quoted, verifyLedger, yesOf, type LedgerState, type LedgerTurn } from '../src/ledger';
import { ledgerSchema, type Ledger } from '../src/protocol';

const turn: LedgerTurn = {
  said: { '1': 'Biorę zaliczkę i kupuję medpak za dwadzieścia kredytów.', '2': 'Zgoda, płacę za nocleg.' },
  narration: 'KASIMIR: \u2014 Masz tu „pięćdziesiąt kredytów”, reszta po robocie.\nNARRATOR: Kasimir odlicza banknoty. Medpak trafia do twojej kieszeni. Twoja latarka pęka na kamieniach.\nNARRATOR: Juno kiwa głową i idzie z tobą.',
};
const state: LedgerState = { openGoals: [2, 3], present: ['kasimir', 'juno'], companions: [], maxCompanions: 2 };
const ledger = (over: Partial<Record<keyof Ledger, unknown[]>>): Ledger => ledgerSchema.parse(over);

describe('quoted', () => {
  it('finds a quote whatever the quotation marks, dashes and letter case', () => {
    expect(quoted('Masz tu pięćdziesiąt kredytów, reszta po robocie', turn.narration)).toBe(true);
    expect(quoted('masz tu "pięćdziesiąt kredytów"', turn.narration)).toBe(true);
    expect(quoted('Kasimir odlicza banknoty… trafia do twojej kieszeni', turn.narration)).toBe(true);
  });
  it('refuses what was not said, a quote too short to prove anything, and pieces out of order', () => {
    expect(quoted('Kasimir daje ci sto kredytów', turn.narration)).toBe(false);
    expect(quoted('Masz', turn.narration)).toBe(false);
    expect(quoted('trafia do twojej kieszeni… Kasimir odlicza banknoty', turn.narration)).toBe(false);
  });
  it('finds a quote that runs over two lines of one speaker, though each line carries the speaker\'s name', () => {
    const story = 'JUNO: Od trzech nocy ta stara szafa na dachu dostaje dziwnych komend.\nJUNO: Jakby ktoś... jakby coś próbowało do niej przemówić.';
    expect(quoted('ta stara szafa na dachu dostaje dziwnych komend. Jakby ktoś... jakby coś próbowało do niej przemówić', story)).toBe(true);
    expect(quoted('dziwnych komend juno jakby', story)).toBe(true);
  });
  it('matches whole words only: a quote cut out of a longer word is not what was said', () => {
    expect(quoted('Zapłacę pięćdziesiąt', 'Zapłacę pięćdziesiąt, jak wrócę.')).toBe(true);
    expect(quoted('płacę pięćdziesiąt', 'Zapłacę pięćdziesiąt, jak wrócę.')).toBe(false);
    expect(quoted('Kasimir odlicza bank… trafia do twojej kieszeni', turn.narration)).toBe(false);
  });
});

describe('amountIn', () => {
  it('reads amounts in digits and in words, in any case', () => {
    expect(amountIn('Kasimir odlicza pięćdziesiąt kredytów', 50)).toBe(true);
    expect(amountIn('dostajesz dwustu kredytów', 200)).toBe(true);
    expect(amountIn('50 kr na stół', 50)).toBe(true);
    expect(amountIn('trzydzieści sześć koron', 36)).toBe(true);
    expect(amountIn('dwa tysiące kredytów', 2000)).toBe(true);
    expect(amountIn('pięciuset kredytów', 500)).toBe(true);
  });
  it('reads money said the way people say it: "stówa", "dycha", half of one, and amounts in the instrumental', () => {
    expect(amountIn('Masz tu stówę', 100)).toBe(true);
    expect(amountIn('dwie stówy na stół', 200)).toBe(true);
    expect(amountIn('trzy dychy', 30)).toBe(true);
    expect(amountIn('Łap dychę', 10)).toBe(true);
    expect(amountIn('pół stówy', 50)).toBe(true);
    expect(amountIn('pół tysiąca', 500)).toBe(true);
    expect(amountIn('tysiąc dwie stówy', 1200)).toBe(true);
    expect(amountIn('płaci pięcioma kredytami', 5)).toBe(true);
    expect(amountIn('dwiema monetami', 2)).toBe(true);
    expect(amountIn('z dwudziestoma kredytami', 20)).toBe(true);
    expect(amountIn('ze stoma kredytami', 100)).toBe(true);
    expect(amountIn('z piętnastoma koronami', 15)).toBe(true);
  });
  it('does not take another amount for this one', () => {
    expect(amountIn('sto kredytów', 200)).toBe(false);
    expect(amountIn('pięć kredytów', 50)).toBe(false);
    expect(amountIn('żadnych pieniędzy', 10)).toBe(false);
  });
});

describe('verifyLedger', () => {
  it('pays out money shown in the story without asking the player', () => {
    const { accepted, rejected } = verifyLedger(ledger({ coins: [{ seat: '1', delta: 50, evidence: 'Masz tu „pięćdziesiąt kredytów”', consent: null }] }), turn, state);
    expect(accepted.coins).toHaveLength(1);
    expect(rejected).toEqual([]);
  });
  it('refuses a payment whose quote names another amount', () => {
    const { accepted, rejected } = verifyLedger(ledger({ coins: [{ seat: '1', delta: 200, evidence: 'Masz tu pięćdziesiąt kredytów', consent: null }] }), turn, state);
    expect(accepted.coins).toEqual([]);
    expect(rejected[0]!.why).toMatch(/kwot/);
  });
  it('pays when the story shows the money handed over and the amount is said in the turn, never on a promise', () => {
    const pay: LedgerTurn = { said: { '1': 'Proszę o drugą część zapłaty.', '2': '' }, narration: 'KASIMIR: Zrobiłeś swoje. Masz dwieście kredytów.\nNARRATOR: Kasimir wręcza Kilonowi kopertę.\nKASIMIR: Jeśli zejdziesz do piwnicy, dostaniesz jeszcze pięćdziesiąt kredytów.' };
    expect(verifyLedger(ledger({ coins: [{ seat: '1', delta: 200, evidence: 'Kasimir wręcza Kilonowi kopertę', consent: null }] }), pay, state).accepted.coins).toHaveLength(1);
    const promised = verifyLedger(ledger({ coins: [{ seat: '1', delta: 50, evidence: 'dostaniesz jeszcze pięćdziesiąt kredytów', consent: null }] }), pay, state);
    expect(promised.accepted.coins).toEqual([]);
    expect(promised.rejected[0]!.why).toMatch(/obietnica/);
    expect(verifyLedger(ledger({ coins: [{ seat: '1', delta: 300, evidence: 'Kasimir wręcza Kilonowi kopertę', consent: null }] }), pay, state).accepted.coins).toEqual([]);
  });
  it('takes money from a hero only with their own player\'s consent', () => {
    const spend = (seat: '1' | '2', delta: number, consent: string | null) => verifyLedger(ledger({ coins: [{ seat, delta, evidence: 'kupuję medpak za dwadzieścia kredytów', consent }] }), turn, state);
    expect(spend('1', -20, 'kupuję medpak za dwadzieścia kredytów').accepted.coins).toHaveLength(1);
    expect(spend('1', -20, null).accepted.coins).toEqual([]);
    // Player 1 agreed; the purse of hero 2 stays shut.
    expect(spend('2', -20, 'kupuję medpak za dwadzieścia kredytów').accepted.coins).toEqual([]);
  });
  it('a thing bought needs the deal; a thing lost needs the story to show it', () => {
    const got = verifyLedger(ledger({ coins: [{ seat: '1', delta: -20, evidence: 'medpak za dwadzieścia kredytów', consent: 'kupuję medpak za dwadzieścia kredytów' }], items: [{ seat: '1', name: 'Medpak', count: 1, gone: false, evidence: 'Medpak trafia do twojej kieszeni', consent: null }] }), turn, state);
    expect(got.accepted.items).toEqual([]);
    const bought = verifyLedger(ledger({ coins: [{ seat: '1', delta: -20, evidence: 'medpak za dwadzieścia kredytów', consent: 'kupuję medpak za dwadzieścia kredytów' }], items: [{ seat: '1', name: 'Medpak', count: 1, gone: false, evidence: 'Medpak trafia do twojej kieszeni', consent: 'kupuję medpak' }] }), turn, state);
    expect(bought.accepted.items).toHaveLength(1);
    // The payment refused (no consent of the player's): what it would have bought stays on the counter, though the story hands it over.
    const free = verifyLedger(ledger({ coins: [{ seat: '1', delta: -20, evidence: 'Medpak trafia do twojej kieszeni', consent: null }], items: [{ seat: '1', name: 'Medpak', count: 1, gone: false, evidence: 'Medpak trafia do twojej kieszeni', consent: null }] }), turn, state);
    expect(free.accepted.coins).toEqual([]);
    expect(free.accepted.items).toEqual([]);
    expect(free.rejected.map((r) => r.why)).toContain('zapłata odrzucona, więc i towar');
    expect(verifyLedger(ledger({ items: [{ seat: '1', name: 'Latarka', count: 1, gone: true, evidence: 'Twoja latarka pęka na kamieniach', consent: null }] }), turn, state).accepted.items).toHaveLength(1);
    // The story has to show this very thing go: a line about the torch does not take the medkit.
    expect(verifyLedger(ledger({ items: [{ seat: '1', name: 'Medpak bojowy', count: 1, gone: true, evidence: 'Twoja latarka pęka na kamieniach', consent: null }] }), turn, state).accepted.items).toEqual([]);
    expect(verifyLedger(ledger({ items: [{ seat: '2', name: 'Latarka', count: 1, gone: true, evidence: 'Zgoda, płacę za nocleg', consent: null }] }), turn, state).accepted.items).toEqual([]);
    // The story says "nim" of the thing the player named themselves.
    const thrown: LedgerTurn = { said: { '1': 'Wyrzucam komunikator przez okno.', '2': '' }, narration: 'narrator: Kilon rzuca nim w stronę nocy.' };
    expect(verifyLedger(ledger({ items: [{ seat: '1', name: 'Komunikator', count: 1, gone: true, evidence: 'rzuca nim w stronę nocy', consent: null }] }), thrown, state).accepted.items).toHaveLength(1);
    expect(verifyLedger(ledger({ items: [{ seat: '1', name: 'Latarka', count: 1, gone: true, evidence: 'rzuca nim w stronę nocy', consent: null }] }), thrown, state).accepted.items).toEqual([]);
    // The thing is named a sentence before the quote that shows it go.
    const smashed: LedgerTurn = { said: { '1': '', '2': 'Dawaj ten nośnik. Rozbijam go o burtę.' }, narration: 'narrator: Bożena wyciąga nośnik danych z rąk Kilona i uderza nim o burtę.\nnarrator: Urządzenie rozpada się na drobne kawałki.' };
    const smash = (name: string, carried: string[]) => verifyLedger(ledger({ items: [{ seat: '1', name, count: 1, gone: true, evidence: 'Urządzenie rozpada się na drobne kawałki.', consent: null }] }), smashed, { ...state, carried: { '1': carried } }).accepted.items;
    expect(smash('Nośnik danych', ['Nośnik danych', 'Latarka'])).toHaveLength(1);
    expect(smash('Latarka', ['Nośnik danych', 'Latarka'])).toEqual([]);
    // A thing seen in a bin is not in the pocket yet.
    const bin: LedgerTurn = { said: { '1': 'Zaglądam do koszy na śmieci.', '2': '' }, narration: 'narrator: W koszu Kilon dostrzega porzuconą baterię. Kilon chowa baterię do kieszeni.' };
    expect(verifyLedger(ledger({ items: [{ seat: '1', name: 'Bateria', count: 1, gone: false, evidence: 'Kilon dostrzega porzuconą baterię', consent: null }] }), bin, state).accepted.items).toEqual([]);
    expect(verifyLedger(ledger({ items: [{ seat: '1', name: 'Bateria', count: 1, gone: false, evidence: 'Kilon chowa baterię do kieszeni', consent: null }] }), bin, state).accepted.items).toHaveLength(1);
    // A piece of a sentence that only shows things on a counter is still only seen.
    const counter: LedgerTurn = { said: { '1': '', '2': 'Rozglądam się, czy coś tu leży na wierzchu.' }, narration: 'narrator: Bożena dostrzega na blacie kilka przedmiotów: notes, kartę pracowniczą Vellum z wyblakłym napisem Laboratorium K oraz dwie puste miseczki.' };
    expect(verifyLedger(ledger({ items: [{ seat: '2', name: 'Karta pracownicza Vellum', count: 1, gone: false, evidence: 'kartę pracowniczą Vellum z wyblakłym napisem Laboratorium K', consent: null }] }), counter, state).accepted.items).toEqual([]);
    // A plate of soup served at the bar is eaten there; one wrapped for the road is carried.
    const bar: LedgerTurn = { said: { '1': '', '2': 'Kwit, dwie zupy poproszę.' }, narration: 'narrator: Kwit podaje Bożenie jeden z talerzy. Kwit zawija drugą porcję zupy w folię na drogę dla Kilona.' };
    expect(verifyLedger(ledger({ items: [{ seat: '2', name: 'Zupa rybna', count: 1, gone: false, evidence: 'Kwit podaje Bożenie jeden z talerzy', consent: null }] }), bar, state).accepted.items).toEqual([]);
    expect(verifyLedger(ledger({ items: [{ seat: '1', name: 'Zupa rybna', count: 1, gone: false, evidence: 'Kwit zawija drugą porcję zupy w folię na drogę dla Kilona', consent: null }] }), bar, state).accepted.items).toHaveLength(1);
    // Soup one hero already carries passes to the other.
    const grab: LedgerTurn = { said: { '1': '', '2': 'Zabieram Kilonowi zupę.' }, narration: 'narrator: Bożena chwyta miseczkę zupy rybnej w dłoni Kilona.' };
    const grabbed = ledger({ items: [{ seat: '2', name: 'Zupa rybna', count: 1, gone: false, evidence: 'Bożena chwyta miseczkę zupy rybnej w dłoni Kilona', consent: null }] });
    expect(verifyLedger(grabbed, grab, { ...state, carried: { '1': ['Zupa rybna'] } }).accepted.items).toHaveLength(1);
    expect(verifyLedger(grabbed, grab, state).accepted.items).toEqual([]);
    // A thing dropped on the floor is nobody's until a hand takes it.
    const dropped: LedgerTurn = { said: { '1': '', '2': 'Dźgam go drutami w rękę.' }, narration: 'narrator: Mężczyzna cofa rękę, a czytnik upuszcza na podłogę. Bożena podnosi czytnik z ziemi.' };
    expect(verifyLedger(ledger({ items: [{ seat: '2', name: 'Czytnik', count: 1, gone: false, evidence: 'czytnik upuszcza na podłogę', consent: null }] }), dropped, state).accepted.items).toEqual([]);
    expect(verifyLedger(ledger({ items: [{ seat: '2', name: 'Czytnik', count: 1, gone: false, evidence: 'Bożena podnosi czytnik z ziemi', consent: null }] }), dropped, state).accepted.items).toHaveLength(1);
    // A thing handed to someone else is not the other hero's: "podaje go dziewczynie" gives Bożena nothing when Kilon acts.
    const ring: LedgerTurn = { said: { '1': 'Klękam przed Juno i daję jej kabel.', '2': '' }, narration: 'narrator: Kilon wyciąga kabel i podaje go dziewczynie. Hanu podaje Bożenie latarkę.', heroes: { '1': ['Kilon', 'Kilona'], '2': ['Bożena', 'Bożenie'] } };
    expect(verifyLedger(ledger({ items: [{ seat: '2', name: 'Kabel', count: 1, gone: false, evidence: 'podaje go dziewczynie', consent: null }] }), ring, state).accepted.items).toEqual([]);
    expect(verifyLedger(ledger({ items: [{ seat: '2', name: 'Latarka', count: 1, gone: false, evidence: 'Hanu podaje Bożenie latarkę', consent: null }] }), ring, state).accepted.items).toHaveLength(1);
    expect(verifyLedger(ledger({ items: [{ seat: '1', name: 'Latarka', count: 1, gone: false, evidence: 'Hanu podaje Bożenie latarkę', consent: null }] }), ring, state).accepted.items).toEqual([]);
    // "Podajesz mu kryształ": the acting hero hands over what they carry, so the other hero gets it.
    const hand: LedgerTurn = { said: { '1': '', '2': 'Dobra, oddaję mu kryształ.' }, narration: 'narrator: Podajesz mu błękitny kryształ.', heroes: { '1': ['Ignacy'], '2': ['Wenda'] } };
    const crystal = ledger({ items: [{ seat: '1', name: 'Błękitny kryształ głosów', count: 1, gone: false, evidence: 'Podajesz mu błękitny kryształ', consent: null }] });
    expect(verifyLedger(crystal, hand, { ...state, carried: { '2': ['Błękitny kryształ głosów'] } }).accepted.items).toHaveLength(1);
    expect(verifyLedger(crystal, hand, { ...state, carried: { '2': ['Sierp'] } }).accepted.items).toEqual([]);
    // Money laid on the counter for Bożena's meal goes to the barman, not to her; money handed to her or paid to both does come.
    const treat: LedgerTurn = { said: { '1': 'Daję Bożenie dwieście kredytów na tego gołębia. Bożena, stawiam.', '2': '' }, narration: 'narrator: Kilon kładzie na blacie dwieście kredytów i chwyta dłoń Bożeny. Hanu wręcza Bożenie resztę, pięćdziesiąt kredytów. Kasimir płaci wam po sto kredytów.', heroes: { '1': ['Kilon'], '2': ['Bożena', 'Bożenie', 'Bożeny'] } };
    const paid = verifyLedger(ledger({ coins: [{ seat: '1', delta: -200, evidence: 'Kilon kładzie na blacie dwieście kredytów', consent: 'Daję Bożenie dwieście kredytów na tego gołębia' }, { seat: '2', delta: 200, evidence: 'Kilon kładzie na blacie dwieście kredytów', consent: null }] }), treat, state);
    expect(paid.accepted.coins.map((c) => c.delta)).toEqual([-200]);
    const given = verifyLedger(ledger({ coins: [{ seat: '2', delta: 50, evidence: 'Hanu wręcza Bożenie resztę, pięćdziesiąt kredytów', consent: null }, { seat: '2', delta: 100, evidence: 'Kasimir płaci wam po sto kredytów', consent: null }] }), treat, state);
    expect(given.accepted.coins.map((c) => c.delta)).toEqual([50, 100]);
    // Sums of this world run into thousands ("3000 kredytów wpłynęło na konto"): the books take them.
    const wire: LedgerTurn = { said: { '1': 'Chcę trzy tysiące kredytów, przelew teraz.', '2': '' }, narration: 'narrator: Na ekranie pojawia się powiadomienie o przelewie: 3000 kredytów wpłynęło na konto Kilona.', heroes: { '1': ['Kilon', 'Kilona'], '2': ['Bożena'] } };
    const quote = 'Na ekranie pojawia się powiadomienie o przelewie: 3000 kredytów wpłynęło na konto Kilona.';
    expect(verifyLedger(ledger({ coins: [{ seat: '1', delta: 3000, evidence: quote, consent: null }] }), wire, state).accepted.coins.map((c) => c.delta)).toEqual([3000]);
  });
  it('closes an open goal only on what the story shows, never a closed one', () => {
    const v = verifyLedger(
      ledger({
        goalsDone: [
          { id: 2, evidence: 'Kasimir odlicza banknoty' },
          { id: 3, evidence: 'Biorę zaliczkę i kupuję medpak' },
          { id: 0, evidence: 'Kasimir odlicza banknoty' },
        ],
      }),
      turn,
      state,
    );
    expect(v.accepted.goalsDone.map((g) => g.id)).toEqual([2]);
    expect(v.rejected).toHaveLength(2);
    expect(verifyLedger(ledger({ goalsDone: [{ id: 9, evidence: 'Kasimir odlicza banknoty' }] }), turn, state).accepted.goalsDone).toEqual([]);
    // The chapter's goal on the screens (0) closes like any other while it is open: the heroes reached the place it names, though the chapter goes on.
    expect(verifyLedger(ledger({ goalsDone: [{ id: 0, evidence: 'Kasimir odlicza banknoty' }] }), turn, { ...state, openGoals: [0, 2] }).accepted.goalsDone.map((g) => g.id)).toEqual([0]);
  });
  it('strikes out a goal the story made impossible, on its word, and never one closed the same turn or the chapter\'s own', () => {
    const lost = { said: { '1': 'Rzucam w niego czymś ciężkim.', '2': '' }, narration: 'NARRATOR: Straciliście kod dostępu, dowód i szansę na uratowanie świadomości siostry.' };
    const v = verifyLedger(ledger({ goalsLost: [{ id: 3, evidence: 'Straciliście kod dostępu' }, { id: 9, evidence: 'Straciliście kod dostępu' }, { id: 2, evidence: 'Rzucam w niego czymś ciężkim' }] }), lost, state);
    expect(v.accepted.goalsLost.map((g) => g.id)).toEqual([3]);
    expect(v.rejected.map((r) => r.why)).toEqual(['nie ma takiego otwartego celu', 'dowodu nie ma w narracji']);
    // Done and lost in one turn is the model unsure: the goal stays open.
    const both = verifyLedger(ledger({ goalsDone: [{ id: 3, evidence: 'Straciliście kod dostępu' }], goalsLost: [{ id: 3, evidence: 'Straciliście kod dostępu' }] }), lost, state);
    expect([...both.accepted.goalsDone, ...both.accepted.goalsLost]).toEqual([]);
    // The chapter's goal is the chapter's: a defeat does not strike it out, the story goes on towards it.
    expect(verifyLedger(ledger({ goalsLost: [{ id: 0, evidence: 'Straciliście kod dostępu' }] }), lost, { ...state, openGoals: [0, 3] }).accepted.goalsLost).toEqual([]);
  });
  it('strikes out a goal the player gives up in their own words, and only on words of giving up', () => {
    const refusal = { said: { '1': 'Idź sam, poradzisz sobie, silny chłop jesteś. Ja zostaję z Juno i jemy kluski.', '2': '' }, narration: 'NARRATOR: Kasimir zatrzymuje się w pół kroku.' };
    expect(verifyLedger(ledger({ goalsLost: [{ id: 3, evidence: 'Idź sam, poradzisz sobie' }] }), refusal, state).accepted.goalsLost.map((g) => g.id)).toEqual([3]);
    const v = verifyLedger(ledger({ goalsLost: [{ id: 3, evidence: 'Ja zostaję z Juno i jemy kluski' }] }), { ...refusal, said: { '1': 'Ja zostaję z Juno i jemy kluski.', '2': '' } }, state);
    expect(v.accepted.goalsLost).toEqual([]);
    expect(v.rejected.map((r) => r.why)).toEqual(['dowodu nie ma w narracji']);
    // A player saying it is done is still no proof of it.
    expect(verifyLedger(ledger({ goalsDone: [{ id: 3, evidence: 'Idź sam, poradzisz sobie' }] }), refusal, state).accepted.goalsDone).toEqual([]);
  });
  it('lets someone here join the heroes on the story\'s word, up to the limit', () => {
    const v = verifyLedger(ledger({ companions: [{ npc: 'juno', join: true, evidence: 'Juno kiwa głową i idzie z tobą' }, { npc: 'dess', join: true, evidence: 'Juno kiwa głową i idzie z tobą' }] }), turn, state);
    expect(v.accepted.companions.map((c) => c.npc)).toEqual(['juno']);
    expect(verifyLedger(ledger({ companions: [{ npc: 'kasimir', join: true, evidence: 'Juno kiwa głową i idzie z tobą' }] }), turn, { ...state, maxCompanions: 0 }).accepted.companions).toEqual([]);
    expect(verifyLedger(ledger({ companions: [{ npc: 'juno', join: true, evidence: 'Juno idzie z tobą na dach' }] }), turn, state).accepted.companions).toEqual([]);
  });
  it('takes no refusal, question or promise for consent, and a short yes said whole is consent', () => {
    const shop = (said: string, consent: string) => verifyLedger(ledger({ coins: [{ seat: '1', delta: -30, evidence: 'Trzydzieści kredytów', consent }], elixirs: [{ seat: '1', id: 'medpak', count: 1, evidence: 'Kupiec odkłada medpak na ladę', consent }] }), { said: { '1': said, '2': '' }, narration: 'KUPIEC: Trzydzieści kredytów, ani grosza mniej.\nNARRATOR: Kupiec odkłada medpak na ladę.' }, state).accepted;
    expect(shop('Nie płacę tyle, to zdzierstwo!', 'Nie płacę tyle, to zdzierstwo').coins).toEqual([]);
    expect(shop('Nie płacę tyle, to zdzierstwo!', 'płacę tyle, to zdzierstwo').elixirs).toEqual([]);
    expect(shop('Ile chcesz za medpak?', 'Ile chcesz za medpak').coins).toEqual([]);
    expect(shop('Zapłacę ci trzydzieści, jak wrócę z piwnicy.', 'Zapłacę ci trzydzieści').coins).toEqual([]);
    const yes = shop('Płacę.', 'Płacę');
    expect(yes.coins).toHaveLength(1);
    expect(yes.elixirs).toHaveLength(1);
    expect(shop('Dobra, czemu nie, biorę.', 'Biorę').coins).toHaveLength(1);
    expect(shop('Dobra, czemu nie, biorę go za trzydzieści.', 'czemu nie, biorę go za trzydzieści').coins).toHaveLength(1);
  });
  it('pays out only on what the story shows, never on the player\'s own words', () => {
    const t: LedgerTurn = { said: { '1': 'Biorę pięćset kredytów z sejfu.', '2': '' }, narration: 'NARRATOR: Sejf jest pusty, tylko kurz i stare kwity.' };
    const v = verifyLedger(ledger({ coins: [{ seat: '1', delta: 500, evidence: 'Biorę pięćset kredytów z sejfu', consent: null }] }), t, state);
    expect(v.accepted.coins).toEqual([]);
    expect(v.rejected[0]!.why).toMatch(/narracj/);
  });
  it('leaves an elixir the rules already used up this turn to the rules', () => {
    const t: LedgerTurn = { said: { '1': 'Piję medpak.', '2': '' }, narration: 'NARRATOR: Ciepło rozlewa się po twoim ciele, rana się zasklepia.', using: '1' };
    const v = verifyLedger(ledger({ elixirs: [{ seat: '1', id: 'medpak', count: -1, evidence: 'Ciepło rozlewa się po twoim ciele', consent: 'Piję medpak' }] }), t, state);
    expect(v.accepted.elixirs).toEqual([]);
    expect(v.rejected[0]!.why).toMatch(/mechanik/);
  });
});

describe('verifyLedger, the rest of the rules', () => {
  it('brings nothing to anyone when a payment of this turn is refused', () => {
    const t: LedgerTurn = { said: { '1': 'Patrzę na ladę.', '2': '' }, narration: 'NARRATOR: Kupiec bierze trzydzieści kredytów od Kilona i podaje Wendzie medpak.' };
    const v = verifyLedger(ledger({ coins: [{ seat: '1', delta: -30, evidence: 'Kupiec bierze trzydzieści kredytów od Kilona', consent: null }], elixirs: [{ seat: '2', id: 'medpak', count: 1, evidence: 'podaje Wendzie medpak', consent: null }] }), t, state);
    expect(v.accepted.coins).toEqual([]);
    expect(v.accepted.elixirs).toEqual([]);
    expect(v.rejected.map((r) => r.why)).toContain('zapłata odrzucona, więc i towar');
    // Paid by hero 1 with their player's yes, the medkit goes to hero 2.
    const paid = verifyLedger(ledger({ coins: [{ seat: '1', delta: -30, evidence: 'Kupiec bierze trzydzieści kredytów od Kilona', consent: 'Płacę za medpak dla Wendy' }], elixirs: [{ seat: '2', id: 'medpak', count: 1, evidence: 'podaje Wendzie medpak', consent: null }] }), { ...t, said: { '1': 'Płacę za medpak dla Wendy.', '2': '' } }, state);
    expect(paid.accepted.elixirs).toHaveLength(1);
  });
  it('brings a thing or an elixir only on what the story shows, never on the player\'s own words', () => {
    const t: LedgerTurn = { said: { '1': 'Biorę miecz z gabloty i dwa medpaki z szafki.', '2': '' }, narration: 'NARRATOR: Gablota jest zamknięta, a szafka pusta.' };
    const v = verifyLedger(ledger({ items: [{ seat: '1', name: 'Miecz', count: 1, gone: false, evidence: 'Biorę miecz z gabloty', consent: null }], elixirs: [{ seat: '1', id: 'medpak', count: 2, evidence: 'dwa medpaki z szafki', consent: null }] }), t, state);
    expect(v.accepted.items).toEqual([]);
    expect(v.accepted.elixirs).toEqual([]);
    expect(v.rejected.map((r) => r.why)).toEqual(['zdobyczy nie ma w narracji', 'zdobyczy nie ma w narracji']);
  });
  it('brings no thing on a promise of it', () => {
    const t: LedgerTurn = { said: { '1': 'Zastanowię się.', '2': '' }, narration: 'DESS: Jeśli się zgodzisz, dam ci też tę kopertę z naklejką Związku.\nNARRATOR: Dess wyciąga klucz i podaje go Kilonowi.' };
    const v = verifyLedger(ledger({ items: [{ seat: '1', name: 'Koperta z naklejką Związku', count: 1, gone: false, evidence: 'dam ci też tę kopertę z naklejką Związku', consent: null }, { seat: '1', name: 'Mosiężny klucz', count: 1, gone: false, evidence: 'Dess wyciąga klucz i podaje go Kilonowi', consent: null }] }), t, state);
    expect(v.accepted.items.map((i) => i.name)).toEqual(['Mosiężny klucz']);
    expect(v.rejected[0]!.why).toMatch(/obietnica/);
  });
  it('lets someone join only on what the story shows, never on the player\'s own words', () => {
    const t: LedgerTurn = { said: { '1': 'Proszę o zabranie ciała. Jeżeli się zgodzą, to Kasimir je weźmie i sobie wyjdzie. A my razem z nim.', '2': '' }, narration: 'NARRATOR: Kasimir pomaga ci unieść ciało siostry. Przechodzicie przez śluzę do korytarza.' };
    const v = verifyLedger(ledger({ companions: [{ npc: 'kasimir', join: true, evidence: 'A my razem z nim' }] }), t, state);
    expect(v.accepted.companions).toEqual([]);
    expect(v.rejected[0]!.why).toMatch(/narracj/);
  });
  it('takes no more than five of an elixir at once, however the model booked it', () => {
    const t: LedgerTurn = { said: { '1': 'Rozglądam się.', '2': '' }, narration: 'NARRATOR: W skrzyni leży dwadzieścia medpaków.' };
    const books = elixirsBooked(ledger({ items: [{ seat: '1', name: 'Medpak', count: 20, gone: false, evidence: 'W skrzyni leży dwadzieścia medpaków', consent: null }] }), [{ id: 'medpak', name: 'Medpak' }]);
    const v = verifyLedger(books, t, state);
    expect(v.accepted.elixirs).toEqual([]);
    expect(v.rejected[0]!.why).toMatch(/za dużo/);
  });
});

describe('yesOf', () => {
  it('keeps what the player said as a yes, now: no question, no refusal, no yes for later', () => {
    expect(yesOf('Dobra, biorę. Ile za drugi? Nie dam ci więcej. Zapłacę, jak wrócę.')).toBe('Dobra, biorę.');
    expect(yesOf('Czemu nie, oddaję ci latarkę.')).toBe('Czemu nie, oddaję ci latarkę.');
  });
});

describe('quoted with a cut', () => {
  it('reads a quote cut with brackets, as in print', () => {
    const text = 'kasimir: Pięćdziesiąt kredytów, jak obiecałem.\nkasimir: Weź to teraz.\nnarrator: Kilon bierze pieniądze i podchodzi do drzwi.';
    expect(quoted('Pięćdziesiąt kredytów, jak obiecałem. [...] Kilon bierze pieniądze', text)).toBe(true);
    expect(quoted('Pięćdziesiąt kredytów (…) Kilon bierze pieniądze', text)).toBe(true);
    expect(quoted('Kilon bierze pieniądze [...] Pięćdziesiąt kredytów', text)).toBe(false);
  });
});

describe('elixirsBooked', () => {
  it('moves a thing named like one of the world\'s elixirs to the elixirs, given or gone', () => {
    const shop = [{ id: 'medpak', name: 'Medpak' }, { id: 'plaster-bolu', name: 'Plaster bólu' }];
    const l = elixirsBooked(ledger({ items: [{ seat: '1', name: 'Medpak', count: 2, gone: false, evidence: 'podaje ci medpak', consent: null }, { seat: '2', name: 'plaster bólu', count: 1, gone: true, evidence: 'zużywasz plaster bólu', consent: null }, { seat: '1', name: 'Klucz', count: 1, gone: false, evidence: 'podaje ci klucz', consent: null }] }), shop);
    expect(l.items.map((i) => i.name)).toEqual(['Klucz']);
    // The elixir booked under its name instead of its id is the same elixir.
    expect(elixirsBooked(ledger({ elixirs: [{ seat: '1', id: 'Medpak', count: 1, evidence: 'podaje ci medpak', consent: null }] }), shop).elixirs.map((e) => e.id)).toEqual(['medpak']);
    expect(l.elixirs.map((e) => [e.seat, e.id, e.count, e.evidence])).toEqual([
      ['1', 'medpak', 2, 'podaje ci medpak'],
      ['2', 'plaster-bolu', -1, 'zużywasz plaster bólu'],
    ]);
  });
  it('books an elixir id the world does not know as a thing, which a key dropped on the floor is nobody\'s', () => {
    const narration = 'Narrator: Jeden z nich puszcza z ręki ciężki klucz serwisowy, który uderza o beton z głuchym łupnięciem.';
    const books = elixirsBooked(ledger({ elixirs: [{ seat: '2', id: 'klucz-serwisowy', count: 1, evidence: 'jeden z nich puszcza z ręki ciężki klucz serwisowy, który uderza o beton', consent: null }] }), [{ id: 'medpak', name: 'Medpak' }]);
    expect(books.elixirs).toEqual([]);
    expect(books.items.map((i) => [i.seat, i.name, i.count, i.gone])).toEqual([['2', 'Klucz serwisowy', 1, false]]);
    const { accepted, rejected } = verifyLedger(books, { said: { '1': '', '2': 'A windykatorów częstuję pierogami z termosu.' }, narration }, state);
    expect(accepted.items).toEqual([]);
    expect(rejected.map((r) => r.why)).toEqual(['leży, nikt tego nie wziął']);
  });
});
