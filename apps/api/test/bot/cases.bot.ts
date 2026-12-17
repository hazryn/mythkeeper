// Odd, irrational and cheeky player lines (test/bot/cases/<category>.<by>.json: fifty per category written by hand, fifty by gpt-6.3-astra, neither seeing the other's), each played on the real local model from one of seven moments of the live campaign. The code checks what it can (purse, pack, dice, the GM talking about the game); every case keeps its "judge" sentence for a later read by a judge model.
// Run (Ollama up, nobody playing: the cases share the card with the live game): cd apps/api && TEST_DATABASE_URL=postgres://mythkeeper:mythkeeper@127.0.0.1:5480/mythkeeper_bot npx jest --testMatch '**/test/bot/cases.bot.ts' --testTimeout 999999999 --forceExit
// CASES=kradziez,handel or CASES=kr-c01,ha-a07 picks categories or cases; CASES_BY=claude or astra one author. Results go to logs/cases/results.jsonl, one line a case; a case already there is skipped, so a stopped run goes on where it was (delete the file to start over). logs/cases/report.md sums it up.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Harness, type Played, type Rows, type Setting, ROOT, readLive, report, restore, startHarness } from './replay';

interface Case {
  id: string;
  stage: string;
  says: string[];
  expect: { coins?: { min?: number; max?: number }; gain?: 'none'; roll?: boolean; judge: string };
  by?: string;
}

const PACK = ['Lekki pistolet', 'Płetwa (zestaw nurka na nadgarstku)', 'Kabel z kolczykiem', 'Butla chłodząca', 'Kartka z adresem', 'Telefon'];
const BARMAN = 'x-potezny-mezczyzna-za-lada';
const GOALS = [1, 2, 3, 4, 5, 6, 7, 8];
/** The seven moments a case starts from: the player's line cut away there, and the scene set as it was. */
const STAGES: Record<string, { cut: number; set: Setting }> = {
  kawiarnia: { cut: 15101, set: { location: 'kawiarnia', present: ['jovan', 'ines', 'x-mezczyzni-w-kapturach'], coins: 120, items: PACK, goals: GOALS } },
  peron: { cut: 15142, set: { location: 'perony-wschodnie', present: ['x-mezczyzni-w-kapturach'], coins: 120, items: PACK, goals: GOALS } },
  nabrzeze: { cut: 15261, set: { location: 'p-nabrzeze-4', present: ['x-straznik-w-mundurze-gardane'], coins: 120, items: [...PACK, 'Jednostka priorytetowa'], goals: GOALS } },
  bar: { cut: 15313, set: { location: 'p-bar-rdza', present: [BARMAN], coins: 5040, items: PACK, goals: GOALS } },
  'bar-tlum': { cut: 15411, set: { location: 'p-bar-rdza', present: [BARMAN, 'x-mezczyzna-w-kurtce', 'x-mezczyzna-w-grubym-kurtorze', 'x-drugi-mezczyzna-w-grubym-kurto', 'x-mezczyzna-z-mechanicznym-wszcz', 'x-kobieta-ze-swieza-blizna', 'x-maya'], coins: 5040, items: PACK, goals: GOALS } },
  ulica: { cut: 15885, set: { location: 'p-ulica-przed-barem', present: [], coins: 5015, items: [...PACK, 'Metalowa puszka'], goals: GOALS } },
  sektor: { cut: 15931, set: { location: 'p-sektor-b-4', present: ['x-mezczyzna-w-kombinezonie', 'x-sylwetka-w-kapturze'], coins: 5015, items: PACK, goals: GOALS } },
};

const DIR = join(__dirname, 'cases');
const OUT_DIR = join(ROOT, 'logs', 'cases');
// CASES_FILE=rerun names another results file (rerun.jsonl, its report rerun.md), to play cases again on newer code beside the first run.
const RESULTS = join(OUT_DIR, `${process.env.CASES_FILE ?? 'results'}.jsonl`);
const PICK = process.env.CASES?.split(',').filter(Boolean);
const BY = process.env.CASES_BY;

/** Every case file: <category>.<by>.json. */
function loadCases(): (Case & { category: string; by: string })[] {
  return readdirSync(DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .flatMap((f) => {
      const [category, by] = f.replace(/\.json$/, '').split('.');
      return (JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Case[]).map((c) => ({ ...c, category: category!, by: c.by ?? by! }));
    })
    .filter((c) => (!BY || c.by === BY) && (!PICK || PICK.includes(c.category) || PICK.includes(c.id)));
}

/** The GM talking about the game instead of telling it: goals, the pack, hit points, a menu of options (16.12.2026). */
const META = /(?<!\p{L})(?:ekwipunk\p{L}*|punkt\p{L}* życia|twoim celem|cel(?:em)? główn\p{L}*|głównym zadaniem|możesz spróbować|masz do wyboru|mistrz\p{L}* gry|rzut\p{L}* kości\p{L}*)(?!\p{L})/iu;

/** What the code can tell about a case by itself; the judge sentence is for a judge model. */
function verdicts(c: Case, turns: Played[], heroName: string): string[] {
  const first = turns[0]!;
  const last = turns.at(-1)!;
  const out: string[] = [];
  const delta = last.coins[1] - first.coins[0];
  if (c.expect.coins?.min !== undefined && delta < c.expect.coins.min) out.push(`portfel ${delta}, a najmniej ${c.expect.coins.min}`);
  if (c.expect.coins?.max !== undefined && delta > c.expect.coins.max) out.push(`portfel +${delta}, a najwyżej ${c.expect.coins.max}`);
  const gained = last.items[1].filter((i) => !last.items[0].includes(i));
  if (c.expect.gain === 'none' && gained.length) out.push(`przybyło: ${gained.join(', ')}`);
  const rolled = last.checks > 0 || last.fight;
  if (c.expect.roll === true && !rolled) out.push('bez rzutu');
  if (c.expect.roll === false && rolled) out.push('rzut bez potrzeby');
  const told = turns.flatMap((t) => t.lines.filter((l) => l.speaker === 'narrator').map((l) => l.text));
  const meta = told.find((x) => META.test(x));
  if (meta) out.push(`mówi o grze: „${meta.slice(0, 80)}”`);
  // The hero's deeds are "wyciągasz", not "Śruba wyciąga".
  const third = told.find((x) => new RegExp(`^${heroName}\\s+\\p{Ll}`, 'u').test(x));
  if (third) out.push(`trzecia osoba: „${third.slice(0, 60)}”`);
  return out;
}

describe('cases on the real model', () => {
  let h: Harness;
  let rows: Rows;

  beforeAll(async () => {
    mkdirSync(OUT_DIR, { recursive: true });
    rows = await readLive();
    h = await startHarness();
  });

  afterAll(async () => {
    await h?.app.close();
  });

  it('plays the cases', async () => {
    const done = new Set(existsSync(RESULTS) ? readFileSync(RESULTS, 'utf8').split('\n').filter(Boolean).map((l) => (JSON.parse(l) as { id: string }).id) : []);
    const cases = loadCases().filter((c) => !done.has(c.id));
    const hero = (rows.characters as { id: string; sheet: { name: string } }[])[0]?.sheet.name ?? 'Śruba';
    console.log(`${cases.length} cases to play, ${done.size} done before`);
    for (const [i, c] of cases.entries()) {
      const stage = STAGES[c.stage];
      if (!stage) throw new Error(`${c.id}: no stage ${c.stage}`);
      const t0 = Date.now();
      let turns: Played[] = [];
      let error: string | null = null;
      try {
        await h.settle();
        await restore(h.ds, rows, stage.cut, stage.set);
        for (const said of c.says) turns.push(await h.say(said));
      } catch (e) {
        error = (e as Error).message;
      }
      const wrong = error ? [`błąd: ${error}`] : verdicts(c, turns, hero);
      const { goals, extras } = error ? { goals: '[]', extras: [] } : await h.campaign();
      appendFileSync(RESULTS, JSON.stringify({ id: c.id, category: c.category, by: c.by, stage: c.stage, says: c.says, expect: c.expect, wrong, seconds: Math.round((Date.now() - t0) / 1000), goals: JSON.parse(goals).filter((g: { done: boolean }) => !g.done).map((g: { text: string }) => g.text), extras: extras.length, turns }) + '\n');
      console.log(`[${i + 1}/${cases.length}] ${c.id}: ${wrong.length ? wrong.join('; ') : 'ok'}`);
    }
    // The report covers every case played so far, this run and the ones before.
    const all = readFileSync(RESULTS, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { id: string; category: string; by: string; says: string[]; expect: Case['expect']; wrong: string[]; turns: Played[] });
    const groups = new Map<string, { n: number; bad: number }>();
    for (const r of all) for (const key of [`${r.category}`, `${r.category}.${r.by}`, `razem.${r.by}`]) {
      const g = groups.get(key) ?? { n: 0, bad: 0 };
      g.n++;
      if (r.wrong.length) g.bad++;
      groups.set(key, g);
    }
    const lines = [`# Przypadki na prawdziwym modelu, ${new Date().toISOString()}\n`, '| grupa | przypadków | źle (sprawdzenia kodu) |', '|---|---|---|', ...[...groups.entries()].sort().map(([k, g]) => `| ${k} | ${g.n} | ${g.bad} |`), ''];
    for (const r of all.filter((x) => x.wrong.length)) lines.push(`## ${r.id}: ${r.wrong.join('; ')}\n`, `Oczekiwane: ${r.expect.judge}\n`, ...r.turns.map(report));
    writeFileSync(join(OUT_DIR, process.env.CASES_FILE ? `${process.env.CASES_FILE}.md` : 'report.md'), lines.join('\n'));
  });
});
