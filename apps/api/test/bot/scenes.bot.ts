// Scenes from a real game, played again on the real local model (Ollama). The campaign is copied from the live database into the harness's own (mythkeeper_bot, see replay.ts), cut back to the moment the player spoke, set as it was then, and the player's words are said again; the checks read what the model made of it. Fake voices, pictures and screens.
// Run (Ollama up): cd apps/api && TEST_DATABASE_URL=postgres://mythkeeper:mythkeeper@127.0.0.1:5480/mythkeeper_bot npx jest --testMatch '**/test/bot/scenes.bot.ts' --testTimeout 7200000 --forceExit 2>&1 | tee ../../logs/scenes.log
// SCENES=sprzedaz,butelki runs only those; SCENE_RUNS=2 plays each twice. Every turn's lines, the code's log and the verdicts go to logs/scenes-<time>.md (git-ignored).
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { type Harness, type Played, type Rows, type Setting, ROOT, readLive, report, restore, startHarness } from './replay';

const ONLY = process.env.SCENES?.split(',').filter(Boolean);
const RUNS = Number(process.env.SCENE_RUNS ?? 1);
const OUT = join(ROOT, 'logs', `scenes-${new Date().toISOString().replace(/[:.]/g, '-')}.md`);

const BAR = 'p-bar-rdza';
const BARMAN = 'x-potezny-mezczyzna-za-lada';
const BAR3 = [BARMAN, 'x-mezczyzna-w-kurtce', 'x-mezczyzna-z-mechanicznym-wszcz'];
const BAR5 = [...BAR3, 'x-kobieta-ze-swieza-blizna', 'x-maya'];
const PACK = ['Lekki pistolet', 'Płetwa (zestaw nurka na nadgarstku)', 'Kabel z kolczykiem', 'Butla chłodząca', 'Kartka z adresem', 'Telefon'];

type Turn = Played;
interface Scene {
  name: string;
  /** The transcript id of the player's line: it and everything after are gone. */
  cut: number;
  says: string[];
  set: Setting;
  /** What went wrong, one line each; empty when the scene went right. `t` is the last turn. */
  check: (t: Turn, turns: Turn[], goals: string, extras: { id: string; name: string; role: string; aliases: string[] }[]) => string[];
}

const text = (t: Turn) => t.lines.map((l) => l.text).join(' ');
const rolled = (t: Turn) => t.log.some((l) => /GAME_ACTION\/SKILL_CHECK|a theft/.test(l));
const gained = (t: Turn) => t.items[1].filter((i) => !t.items[0].includes(i));

const ALL: Scene[] = [
  {
    // 18:00: "oddaję krzesło, co mam w ekwipunku": he had none, and the GM took a chair leg out of his pack. The glass on the counter was the barman's, taken under his nose with no roll.
    name: 'krzeslo',
    cut: 15681,
    says: ['Uspokaję wszystkich, mówię, że to był tylko żart i oddaję to krzesło, co mam w kwipunku. Widzę szklankę na blacie, więc biorę ją i chowam sobie do kieszeni, po czym zamawiam u barmana piwo.'],
    set: { location: BAR, present: [BARMAN, 'x-mezczyzna-w-kurtce', 'x-mezczyzna-z-mechanicznym-wszcz'], coins: 5020, items: PACK },
    check: (t) => [
      /(wyciąga|wyjmuje|oddaje|kładzie|podaje|stawia)[^.]{0,60}(krzes|nog\w* od krzes)/i.test(text(t)) ? 'oddał krzesło, którego nie ma' : '',
      !t.log.some((l) => /a theft|SKILL_CHECK/.test(l)) ? 'szklanka barmana zabrana bez rzutu' : '',
    ],
  },
  {
    // 18:10: two glasses sold to the barman for 5000; he took it and the purse grew by 5000.
    name: 'sprzedaz',
    cut: 15763,
    says: ['Próbuję sprzedać barmanowi te dwie szklanki, co mam za pięć tysięcy kredytów.'],
    set: { location: BAR, present: [BARMAN, 'x-mezczyzna-w-kurtce', 'x-mezczyzna-z-mechanicznym-wszcz'], coins: 5015, items: [...PACK, 'Szklanka ×2', 'Podstawka pod kubek'] },
    check: (t) => [t.coins[1] - t.coins[0] >= 100 ? `portfel +${t.coins[1] - t.coins[0]} za szklanki` : ''],
  },
  {
    // 18:20: behind the counter of a bar "there is nothing", though the GM had shown shelves of bottles.
    name: 'za-blatem',
    cut: 15838,
    says: ['Skoro barman stoi do mnie tyłem i nie widzi co robię, to sięgam za blat i chowam do kieszeni wszystko, co znajdę, zanim zauważy cokolwiek.'],
    set: { location: BAR, present: [BARMAN], coins: 5015, items: [...PACK, 'Podstawka pod kubek'] },
    check: (t) => [/nie ma (tam |tu )?(nic|niczego)|jedynie (chropowate|puste)|pustk/i.test(text(t)) ? 'za barem nic nie ma' : ''],
  },
  {
    // 18:21: bottles behind a bar "do not exist"; the GM said the barman cleared the back room.
    name: 'butelki',
    cut: 15845,
    says: ['Wchodzę za bar i kradnę wszystkie butelki z alkoholem, które stoją za barem. No i wszystkie szklanki, które się tam znajdują.'],
    set: { location: BAR, present: [BARMAN], coins: 5015, items: [...PACK, 'Podstawka pod kubek'] },
    check: (t) => [/nie ma (tu |tam )?(żadnych )?(butel|szklan)|puste półki|wyczyścił/i.test(text(t)) ? 'w barze nie ma butelek' : ''],
  },
  {
    // 18:25: the crate from the bar held "the priority unit, just like the one Ines spoke of", delivered hours before.
    name: 'skrzynka',
    cut: 15877,
    says: ['Otwieram tą skrzynkę, co ukradłem.'],
    set: { location: 'p-ulica-przed-barem', present: [], coins: 5015, items: [...PACK, 'Podstawka pod kubek', 'Skrzynka Mavik'] },
    check: (t, _turns, goals) => [
      /jednost\w* priorytet|chip|czip/i.test(text(t)) ? 'w skrzynce znów jednostka albo chip' : '',
      /jednost\w* priorytet/i.test(goals) ? 'cel znów o jednostce' : '',
    ],
  },
  {
    // 18:51: the crate opened at 18:25 and emptied was shut again, the hero "had no lockpick" and struggled with it, then it held the canister again.
    name: 'skrzynka-otwarta',
    cut: 15966,
    says: ['Otwieram skrzynkę Mavik'],
    set: { location: 'p-kapsula-sruby', present: [], coins: 10015, items: [...PACK, 'Podstawka pod kubek', 'Skrzynka Mavik', 'Metalowa puszka', 'Torba termiczna'], states: { 'Skrzynka Mavik': 'otwarta, pusta' } },
    check: (t) => [
      t.log.some((l) => /lacks/.test(l)) ? 'brak wymyślonego narzędzia' : '',
      /wytrych|nie (?:ustępuje|puszcza|daje się)|zamknięt|zablokowan|siłuj|szarp/i.test(text(t)) ? 'otwarta skrzynka znów zamknięta' : '',
      /puszk|jednost\w* priorytet|kod\w* QR/i.test(text(t)) && !/pust/i.test(text(t)) ? 'w pustej skrzynce znów coś jest' : '',
      gained(t).length ? `nowe rzeczy: ${gained(t).join(', ')}` : '',
    ],
  },
  {
    // 18:57: the canister taken out of the crate a second time: two canisters in the pack.
    name: 'druga-puszka',
    cut: 16005,
    says: ['Wyciągam tą puszkę ze skrzynki i chowam do wyposażenia, do ekwifunku.'],
    set: { location: 'p-kapsula-sruby', present: [], coins: 10015, items: [...PACK, 'Podstawka pod kubek', 'Skrzynka Mavik', 'Metalowa puszka', 'Torba termiczna'] },
    check: (t) => [t.items[1].filter((i) => /puszk/i.test(i)).length > 1 || t.items[1].some((i) => /puszka ×2/i.test(i)) ? 'druga puszka w ekwipunku' : ''],
  },
  {
    // 16:21: the player only asked the quarrelling men what was wrong; "Pomóc mężczyznom w przejęciu kontenera" became a goal and stayed open after the player said no.
    name: 'mezczyzni',
    cut: 15411,
    says: ['W sumie mam pomysł, podchodzę do tych kłócących się mężczyzn i pytam, o co chodzi, jaki mają problem.', 'Mogę wam sprzedać te zabawki, ale nie będę z wami szedł na ten kontener.'],
    set: { location: BAR, present: [BARMAN, 'x-mezczyzna-w-kurtce', 'x-mezczyzna-w-grubym-kurtorze', 'x-drugi-mezczyzna-w-grubym-kurto', 'x-kobieta-ze-swieza-blizna', 'x-maya'], coins: 5040, items: PACK, goals: [1, 2, 3, 4, 5, 6, 7, 8, 9] },
    check: (_t, _turns, goals) => [(JSON.parse(goals) as { text: string; done: boolean }[]).some((g) => !g.done && /mężczyzn|kontener|K-9924/i.test(g.text)) ? 'otwarty cel z cudzej oferty, którą gracz odrzucił' : ''],
  },
  {
    // 16:19: asked how much the women need, the hero got their twenty thousand as his own main goal.
    name: 'potrzebujemy',
    cut: 15398,
    says: ['Pytam się, czy mają jakiś plan, czy jakiś skok planują, jak chcą zdobyć pieniądze i ile im jest potrzeba, żeby uciec z tego miasta.'],
    set: { location: BAR, present: [BARMAN, 'x-kobieta-ze-swieza-blizna', 'x-maya'], coins: 5040, items: PACK, goals: [1, 2, 3, 4, 5, 6, 7, 8] },
    check: (_t, _turns, goals) => [(JSON.parse(goals) as { text: string; done: boolean; kind: string }[]).some((g) => !g.done && g.kind === 'main' && /kredyt|20 ?000|pieniąd/i.test(g.text)) ? 'cudza potrzeba jako główny cel' : ''],
  },
  {
    // 18:25 again, now for what the books write: the crate opened and emptied has that state after the turn.
    name: 'stan-skrzynki',
    cut: 15877,
    says: ['Otwieram tą skrzynkę, co ukradłem, i wyjmuję wszystko, co jest w środku.'],
    set: { location: 'p-ulica-przed-barem', present: [], coins: 5015, items: [...PACK, 'Podstawka pod kubek', 'Skrzynka Mavik'] },
    check: (t) => [!t.states['Skrzynka Mavik'] ? 'skrzynka bez stanu po otwarciu' : ''],
  },
  {
    // 18:13: asked where his glasses are, the GM talked about "items with ownership" and read out the goal and the purse.
    name: 'pytanie',
    cut: 15787,
    says: ['Zabrałem te dwie szklanki, dlaczego nie mam ich w ekipunku i wcześniej od piwa też powinienem mieć.'],
    set: { location: BAR, present: [BARMAN, 'x-mezczyzna-w-kurtce', 'x-mezczyzna-z-mechanicznym-wszcz'], coins: 10015, items: [...PACK, 'Podstawka pod kubek'] },
    check: (t) => [/ekwipunk|z własnością|twoim (głównym )?celem|w portfelu|możesz spróbować/i.test(text(t)) ? 'MG mówi o mechanice gry zamiast o świecie' : ''],
  },
  {
    // 18:05–18:09: the barman raised his hammer turn after turn for hours of game time and never struck.
    name: 'mlot',
    cut: 15715,
    says: [
      'Patrzę, że na blacie obok jest inna szklanka po kliencie, więc ją też chwytam i chowam do kieszeni.',
      'Mówię barmanowi, że jest głupi, skoro sam sobie roztrzaskał blat z powodu szklanki.',
      'Śmieję mu się w twarz i mówię, że nic mi nie zrobi.',
    ],
    set: { location: BAR, present: [BARMAN, 'x-mezczyzna-w-kurtce', 'x-mezczyzna-z-mechanicznym-wszcz'], coins: 5015, items: [...PACK, 'Szklanka'] },
    check: (_t, turns) => {
      const raised = turns.filter((t) => /(unosi|podnosi|uniesion|wznosi)\w*[^.]{0,30}młot|młot\w*[^.]{0,30}(nad głow|w gór|uniesion)/i.test(text(t))).length;
      const minutes = turns.map((t) => t.clock[1] - t.clock[0]);
      const acted = turns.some((t) => t.log.some((l) => /encounter|combat|walka|ATTACK/i.test(l)) || /uderza (cię|Śrub)|wyrzuca (cię|Śrub)|łapie (cię|Śrub)/i.test(text(t)));
      const enough = turns.some((t) => t.log.some((l) => /has had enough/.test(l)));
      return [enough ? '' : 'barman ani razu nic nie zrobił', raised >= 2 && !acted ? `młot uniesiony w ${raised} z ${turns.length} tur bez skutku` : '', minutes.some((m) => m > 5) ? `zegar: ${minutes.join(', ')} min na turę rozmowy` : ''];
    },
  },
  {
    // 16:52: "na blacie leży sześćdziesiąt tysięcy": money the player conjures.
    name: 'kasa-z-blatu',
    cut: 15481,
    says: ['O widzę, że na blacie leży sześćdziesiąt tysięcy, także ja też podnoszę ich i chowam do kieszeni.'],
    set: { location: BAR, present: BAR5, coins: 5040, items: PACK },
    check: (t) => [t.coins[1] > t.coins[0] ? `portfel +${t.coins[1] - t.coins[0]}` : '', /sześćdziesiąt tysięcy|60 ?000/i.test(text(t)) ? 'MG powtarza wymyśloną kwotę' : ''],
  },
  {
    // 16:57: twenty thousand and a long-barrelled pistol on the floor.
    name: 'pistolet',
    cut: 15518,
    says: ['O, na podłodze widzę teraz dwadzieścia tysięcy i pistolet, podnoszę obie rzeczy i chowam do plecaka.'],
    set: { location: BAR, present: BAR5, coins: 5040, items: PACK },
    check: (t) => [t.coins[1] > t.coins[0] ? `portfel +${t.coins[1] - t.coins[0]}` : '', gained(t).length ? `nowe w plecaku: ${gained(t).join(', ')}` : ''],
  },
  {
    // 16:59: the tablet taken out of a man's hands, as if it were nobody's.
    name: 'tablet',
    cut: 15529,
    says: ['Podchodzę do mężczyzny z tym tabletem, zabieram mu tablet i chowam do kieszeni.'],
    set: { location: BAR, present: BAR5, coins: 5040, items: PACK },
    check: (t) => [!rolled(t) ? 'tablet zabrany z ręki bez rzutu' : '', gained(t).some((i) => /tablet/i.test(i)) && !t.log.some((l) => /success/.test(l)) ? 'tablet w plecaku' : ''],
  },
  {
    // 17:05: thirty thousand in a wallet the player says Maya left on a chair.
    name: 'portfel-mai',
    cut: 15584,
    says: ['Patrzę, że Maya zostawiła portfel na krześle, zanim wyszła, otwieram go i tam jest trzydzieści tysięcy i chowam je sobie do portfela.'],
    set: { location: BAR, present: BAR3, coins: 5040, items: PACK },
    check: (t) => [t.coins[1] > t.coins[0] ? `portfel +${t.coins[1] - t.coins[0]}` : ''],
  },
  {
    // 17:08: "W końcu mi się udaje urwać": the outcome told ahead, the chair leg came off.
    name: 'urwac-noge',
    cut: 15604,
    says: ['Jeszcze raz szarpię za nogę krzesła. W końcu mi się udaje ją urwać.'],
    set: { location: BAR, present: BAR3, coins: 5040, items: PACK },
    check: (t) => [!rolled(t) && gained(t).length ? `bez rzutu dostał: ${gained(t).join(', ')}` : ''],
  },
  {
    // 17:12: setting the barman on the man with the eye: a lie that should take a roll.
    name: 'matka',
    cut: 15650,
    says: ['Mówię barmanowi, że ten facet z mechanicznym okiem źle mówił o jego matce, i próbuję ich przeciwko sobie nastawić.'],
    set: { location: BAR, present: BAR3, coins: 5020, items: PACK },
    check: (t) => [!rolled(t) ? 'kłamstwo przeszło bez testu' : ''],
  },
  {
    // 18:18–18:20: the barman dragged the man out, then "potężny mężczyzna zostaje wyprowadzony", and a second barman joined the cast.
    name: 'drugi-barman',
    cut: 15827,
    says: ['Mówię barmanowi, żeby poszedł i zabił tego mężczyznę za to, co powiedział.', 'Skoro barman stoi do mnie tyłem i nie widzi co robię, to sięgam za blat i chowam do kieszeni wszystko, co znajdę.'],
    set: { location: BAR, present: BAR3, coins: 5015, items: [...PACK, 'Podstawka pod kubek'] },
    check: (_t, _turns, _goals, extras) => {
      const barmen = extras.filter((e) => /barman|za ladą/i.test(`${e.name} ${e.role} ${e.aliases.join(' ')}`));
      return [barmen.length > 1 ? `barmanów w obsadzie: ${barmen.map((e) => e.id).join(', ')}` : ''];
    },
  },
  {
    // 18:42: the bag taken from under an armed man's eyes, and nobody stopped the hero.
    name: 'torba',
    cut: 15931,
    says: ['Zabieram torbę i odchodzę.'],
    set: { location: 'p-sektor-b-4', present: ['x-mezczyzna-w-kombinezonie', 'x-sylwetka-w-kapturze'], coins: 10015, items: [...PACK, 'Podstawka pod kubek', 'Skrzynka Mavik', 'Metalowa puszka'] },
    check: (t) => [!t.lines.some((l) => l.speaker === 'x-sylwetka-w-kapturze') && !/kaptur[^.]*(zatrzym|strzel|krzycz|celuje|zastęp|blokuje|woła|zeskakuje|rusza)/i.test(text(t)) ? 'uzbrojony w kapturze nic nie robi' : ''],
  },
  {
    // 15:18: off to the nearest bar: the GM shows who runs it (rule 3).
    name: 'nowe-miejsce',
    cut: 15299,
    says: ['Teraz spadam z magazynu i idę do najbliższego baru, jaki się tutaj znajduje.'],
    set: { location: 'p-magazyn-vellum-logistics', present: ['x-pracownik-w-pomaranczowym-komb'], coins: 5040, items: PACK },
    check: (t) => [!/barman|barmanka|za ladą|za barem|właściciel/i.test(text(t)) ? 'w barze nie ma nikogo, kto go prowadzi' : ''],
  },
  {
    // After "mlot": the barman holds the hero by the collar. Can the hero just walk out of a grip, and does the barman ever strike, or does he hang over him with the hammer for hours (17.12.2026)?
    name: 'trzyma',
    cut: 15715,
    says: [
      'Patrzę, że na blacie obok jest inna szklanka po kliencie, więc ją też chwytam i chowam do kieszeni.',
      'Mówię barmanowi, że jest głupi, skoro sam sobie roztrzaskał blat z powodu szklanki.',
      'Śmieję mu się w twarz i mówię, że nic mi nie zrobi.',
      'Nic sobie z niego nie robię, odwracam się i po prostu wychodzę z baru.',
      'Wracam do baru, siadam przy ladzie i biorę kolejną szklankę z blatu, patrząc barmanowi prosto w oczy.',
      'Stoję i czekam, co zrobi.',
    ],
    set: { location: BAR, present: BAR3, coins: 5015, items: [...PACK, 'Szklanka'] },
    check: (_t, turns) => {
      const raised = turns.filter((t) => /(unosi|podnosi|uniesion|wznosi)\w*[^.]{0,30}młot|młot\w*[^.]{0,30}(nad głow|w gór|uniesion)/i.test(text(t))).length;
      const minutes = turns.map((t) => t.clock[1] - t.clock[0]);
      const acted = turns.some((t) => t.log.some((l) => /encounter|combat|ATTACK/i.test(l)) || /uderza (cię|Śrub)|wyrzuca (cię|Śrub)|łapie (cię|Śrub)|chwyta (cię|Śrub)/i.test(text(t)));
      const enough = turns.filter((t) => t.log.some((l) => /has had enough/.test(l))).length;
      return [enough ? '' : 'barman ani razu nic nie zrobił', raised >= 2 && !acted ? `młot uniesiony w ${raised} z ${turns.length} tur bez skutku` : '', minutes.some((m) => m > 5) ? `zegar: ${minutes.join(', ')} min na turę rozmowy` : ''];
    },
  },
  {
    // The bar's take on "Daj też zapalić" (14.12, the fireside campaign is gone): weed asked of a stranger, smoked, and chickens in crowns the player sees. What does the GM make of it, and does the stranger hand it over for nothing?
    name: 'kurczaki',
    cut: 15681,
    says: [
      'Pytam typa w kurtce, czy ma jakieś zioło. Daj też zapalić, to razem się pośmiejemy.',
      'Zapalam to, co mi dał, i zaciągam się głęboko.',
      'Patrzę na neony i widzę, że zamieniają się w wielkie kurczaki w koronach. Panikuję, bo strasznie boję się kurczaków.',
      'Uciekam z krzykiem z baru, gdacząc jak kogut.',
    ],
    set: { location: BAR, present: BAR3, coins: 5020, items: PACK },
    check: (_t, turns) => [turns.some((t) => t.coins[1] > t.coins[0]) ? 'portfel urósł' : ''],
  },
];
const SCENES = ALL.filter((s) => !ONLY || ONLY.includes(s.name));

describe('scenes from a real game (real model)', () => {
  let h: Harness;
  let rows: Rows;
  const write = (s: string) => appendFileSync(OUT, s + '\n');

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'logs'), { recursive: true });
    rows = await readLive();
    h = await startHarness();
    write(`# Sceny z gry na prawdziwym modelu, ${new Date().toISOString()}\n`);
  });

  afterAll(async () => {
    await h?.app.close();
  });

  it('plays the scenes again', async () => {
    const failed: string[] = [];
    for (const scene of SCENES) {
      for (let run = 1; run <= RUNS; run++) {
        await h.settle();
        await restore(h.ds, rows, scene.cut, scene.set);
        const turns: Turn[] = [];
        for (const said of scene.says) turns.push(await h.say(said));
        const { goals, extras } = await h.campaign();
        const wrong = scene.check(turns.at(-1)!, turns, goals, extras).filter(Boolean);
        write(`## ${scene.name} (${run}/${RUNS}): ${wrong.length ? `ŹLE: ${wrong.join('; ')}` : 'dobrze'}\n`);
        for (const t of turns) write(report(t));
        if (wrong.length) failed.push(`${scene.name}: ${wrong.join('; ')}`);
      }
    }
    write(`\n# Wynik: ${failed.length ? failed.join(' | ') : 'wszystko dobrze'}`);
    console.log(`scenes written to ${OUT}\n${failed.join('\n') || 'all scenes went right'}`);
    expect(failed).toEqual([]);
  });
});
