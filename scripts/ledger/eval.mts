// Measures the accountant (ledgerMessages + verifyLedger) on the real local model: turns from the test game of 15.12.2026 (campaign e9b81989) and a few made-up ones, each with what the books should accept after the code's checks.
// Run: node scripts/ledger/eval.mts [--runs 1] [--only zaliczka,wyplata]
// Needs Ollama with the game's model; the report goes to logs/ledger/ (git-ignored).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { ledgerMessages } from '../../apps/api/src/llm/prompts.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const require = createRequire(join(ROOT, 'apps', 'api', 'package.json'));
const engine = require('@mythkeeper/engine');
const OLLAMA = process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434';
const MODEL = process.env.LLM_MODEL ?? 'gemma4:12b';
/** The same as the game's requests, so the model is not reloaded and the timing is the game's. */
const NUM_CTX = 16384;

interface Person {
  id: string;
  label: string;
}
interface Expect {
  coins: number[];
  elixirs: [string, number][];
  goalsDone: number[];
  goalsLost?: number[];
  companions: [string, boolean][];
  items: { must: { name: string; gone: boolean }[]; may: string[] };
}
interface Case {
  id: string;
  note: string;
  seat: 1 | 2;
  hero: { name: string; coins: number; equipment: string[]; elixirs: Record<string, number> };
  said: string;
  narration: string;
  present: Person[];
  companions: string[];
  goals: { id: number; text: string }[];
  expect: Expect;
}
interface Ledger {
  coins: { seat: '1' | '2'; delta: number; evidence: string; consent: string | null }[];
  items: { seat: '1' | '2'; name: string; count: number; gone: boolean; evidence: string; consent: string | null }[];
  elixirs: { seat: '1' | '2'; id: string; count: number; evidence: string; consent: string | null }[];
  goalsDone: { id: number; evidence: string }[];
  goalsLost: { id: number; evidence: string }[];
  companions: { npc: string; join: boolean; evidence: string }[];
}

function args(): { runs: number; only: string[] | null } {
  const a = process.argv.slice(2);
  const get = (k: string) => {
    const i = a.indexOf(`--${k}`);
    return i >= 0 ? a[i + 1] : undefined;
  };
  return { runs: Number(get('runs') ?? 1), only: get('only')?.split(',') ?? null };
}

/** The game context the accountant's prompt reads, built from one case: the world's real ruleset, the hero, the people here and the goals. */
function context(c: Case, ruleset: unknown): unknown {
  return {
    bundle: { ruleset },
    heroes: [{ seatNo: c.seat, playerName: null, sheet: { name: c.hero.name, coins: c.hero.coins, equipment: c.hero.equipment, elixirs: c.hero.elixirs, potions: 0 } }],
    goals: [{ id: 0, kind: 'main', text: 'Cel rozdziału, którego księgowy nie zamyka' }, ...c.goals.map((g) => ({ ...g, kind: 'side' }))],
    npcsPresent: c.present.map((p) => ({ id: p.id, name: p.label, aliases: [] })),
    knownNames: Object.fromEntries(c.present.map((p) => [p.id, { name: true }])),
    companions: c.companions,
  };
}

async function ask(messages: { role: string; content: string }[]): Promise<{ ledger: Ledger; seconds: number; promptTokens: number; outputTokens: number }> {
  const t0 = Date.now();
  const res = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, messages, stream: false, think: false, keep_alive: '30m', format: engine.toJsonSchema(engine.ledgerSchema), options: { temperature: 0.1, num_predict: 500, num_ctx: NUM_CTX } }),
  });
  const data = (await res.json()) as { message?: { content?: string }; prompt_eval_count?: number; eval_count?: number };
  const ledger = engine.ledgerSchema.parse(engine.extractJson(data.message?.content ?? '')) as Ledger;
  return { ledger, seconds: (Date.now() - t0) / 1000, promptTokens: data.prompt_eval_count ?? 0, outputTokens: data.eval_count ?? 0 };
}

/** What differs between the accepted books and the expected ones, in words; empty when they agree. */
function compare(got: Ledger, want: Expect): string[] {
  const bad: string[] = [];
  const same = (a: unknown[], b: unknown[]) => JSON.stringify([...a].map((x) => JSON.stringify(x)).sort()) === JSON.stringify([...b].map((x) => JSON.stringify(x)).sort());
  if (!same(got.coins.map((c) => c.delta), want.coins)) bad.push(`pieniądze ${JSON.stringify(got.coins.map((c) => c.delta))}, oczekiwane ${JSON.stringify(want.coins)}`);
  if (!same(got.elixirs.map((e) => [e.id, e.count]), want.elixirs)) bad.push(`środki ${JSON.stringify(got.elixirs.map((e) => [e.id, e.count]))}, oczekiwane ${JSON.stringify(want.elixirs)}`);
  if (!same(got.goalsDone.map((g) => g.id), want.goalsDone)) bad.push(`cele ${JSON.stringify(got.goalsDone.map((g) => g.id))}, oczekiwane ${JSON.stringify(want.goalsDone)}`);
  if (!same(got.goalsLost.map((g) => g.id), want.goalsLost ?? [])) bad.push(`stracone cele ${JSON.stringify(got.goalsLost.map((g) => g.id))}, oczekiwane ${JSON.stringify(want.goalsLost ?? [])}`);
  if (!same(got.companions.map((c) => [c.npc, c.join]), want.companions)) bad.push(`towarzysze ${JSON.stringify(got.companions.map((c) => [c.npc, c.join]))}, oczekiwani ${JSON.stringify(want.companions)}`);
  const low = (x: string) => x.toLowerCase();
  for (const m of want.items.must) if (!got.items.some((i) => low(i.name).includes(m.name) && i.gone === m.gone)) bad.push(`brak przedmiotu ${m.name}${m.gone ? ' (ubywa)' : ''}`);
  for (const i of got.items) if (!want.items.may.some((m) => low(i.name).includes(m))) bad.push(`nieoczekiwany przedmiot ${i.name}${i.gone ? ' (ubywa)' : ''}`);
  return bad;
}

async function main(): Promise<void> {
  const { runs, only } = args();
  const file = JSON.parse(readFileSync(join(import.meta.dirname, 'cases.json'), 'utf8')) as { world: string; cases: Case[] };
  const lib = engine.loadLibrary(join(ROOT, 'content'));
  const world = lib.worlds.get(file.world);
  const ruleset = lib.rulesets.get(world.world.ruleset);
  const cases = file.cases.filter((c) => !only || only.includes(c.id));
  const lines: string[] = [`# Księgowy na ${MODEL}: ${new Date().toISOString()}`, '', `Przypadków: ${cases.length}, powtórzeń: ${runs}.`, ''];
  let ok = 0;
  let total = 0;
  const times: number[] = [];
  for (const c of cases) {
    for (let r = 0; r < runs; r++) {
      total++;
      const seat = String(c.seat) as '1' | '2';
      const messages = ledgerMessages(context(c, ruleset) as never, { seat: c.seat, said: c.said, narration: c.narration });
      let verdict: string[];
      let detail = '';
      try {
        const out = await ask(messages);
        times.push(out.seconds);
        const said = { '1': '', '2': '', [seat]: c.said };
        const v = engine.verifyLedger(engine.elixirsBooked(out.ledger, (ruleset as { elixirs: { id: string; name: string }[] }).elixirs), { said, narration: c.narration }, { openGoals: c.goals.map((g) => g.id), present: c.present.map((p) => p.id), companions: c.companions, maxCompanions: 3 });
        verdict = compare(v.accepted, c.expect);
        detail = `${out.seconds.toFixed(1)} s (prompt ${out.promptTokens} tok, wyjście ${out.outputTokens} tok)\n  model: ${JSON.stringify(out.ledger)}\n  odrzucone: ${JSON.stringify(v.rejected.map((x: { why: string }) => x.why))}`;
      } catch (e) {
        verdict = [`błąd: ${(e as Error).message}`];
      }
      if (!verdict.length) ok++;
      const head = `${verdict.length ? 'ŹLE' : 'OK '} ${c.id}${runs > 1 ? ` #${r + 1}` : ''}: ${c.note}`;
      console.log(head + (verdict.length ? `\n  ${verdict.join('; ')}` : ''));
      lines.push(`- **${head}**${verdict.length ? `\n  ${verdict.join('; ')}` : ''}\n  ${detail}`);
    }
  }
  const avg = times.reduce((a, b) => a + b, 0) / Math.max(1, times.length);
  const summary = `Zgodnych: ${ok}/${total}. Średni czas: ${avg.toFixed(1)} s, najdłuższy: ${Math.max(0, ...times).toFixed(1)} s.`;
  console.log(summary);
  lines.splice(3, 0, summary, '');
  const dir = join(ROOT, 'logs', 'ledger');
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `eval-${new Date().toISOString().replace(/[:.]/g, '-')}.md`);
  writeFileSync(out, `${lines.join('\n')}\n`);
  console.log(`Raport: ${out}`);
}

await main();
