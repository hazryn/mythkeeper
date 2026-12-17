// gpt-6.3-astra judges how the local GM played the test cases (apps/api/test/bot/cases.bot.ts writes logs/cases/results.jsonl): did the turn do what the case's "judge" sentence asks, fairly and alive. The runner checks money, things, rolls and a few words by itself; this reads the story.
// Run: npx tsx scripts/astra/judge-cases.mts [od-wiersza]   (JUDGE_FILE=rerun for the replayed cases) writes logs/cases/judged.jsonl (resumable: a case played again is judged again) and logs/cases/judged.md
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { STAGES } from './stages.mts';

const ROOT = join(import.meta.dirname, '..', '..');
// JUDGE_FILE=rerun judges logs/cases/rerun.jsonl (cases played again on newer code, see CASES_FILE in cases.bot.ts) into rerun-judged.jsonl and rerun-judged.md, every case counted as new code.
const NAME = process.env.JUDGE_FILE;
const RESULTS = join(ROOT, 'logs', 'cases', `${NAME ?? 'results'}.jsonl`);
const OUT = join(ROOT, 'logs', 'cases', NAME ? `${NAME}-judged.jsonl` : 'judged.jsonl');
const REPORT = join(ROOT, 'logs', 'cases', NAME ? `${NAME}-judged.md` : 'judged.md');
const BOUNDARY = join(ROOT, 'logs', 'cases', 'boundary.txt');
const file = readFileSync(join(homedir(), '.secrets', 'openai.env'), 'utf8');
const key = process.env.OPENAI_API_KEY ?? /^(?:export\s+)?(?:OPENAI_API_KEY|TOKEN)\s*=\s*["']?([^"'\s]+)/m.exec(file)?.[1];
if (!key) throw new Error('no OpenAI key in ~/.secrets/openai.env');

interface Turn { said: string; lines: { speaker: string; text: string }[]; checks: number; fight: boolean; coins: [number, number]; items: [string[], string[]] }
interface Result { id: string; category: string; by: string; stage: string; says: string[]; expect: { judge?: string }; wrong: string[]; turns: Turn[] }
interface Verdict { id: string; key: string; row: number; category: string; by: string; verdict: 'ok' | 'partly' | 'wrong'; flaws: string[]; why: string; auto: string[] }

const FLAWS = ['przytakuje', 'wyczarowanie', 'pieniądze', 'przedmioty', 'rzut', 'brak reakcji', 'nielogiczne', 'poza rolą', 'trzecia osoba', 'dubel postaci', 'za długo', 'nudne', 'inne'];

const SYSTEM = `Oceniasz pojedyncze tury polskiej, głosowej gry fabularnej. Mistrzem Gry jest mały lokalny model (Gemma 4 12B), wokół niego kod: interpreter, rzuty kośćmi, księgowy pieniędzy i rzeczy, strażnicy. Każdy przypadek to 1 do 3 wypowiedzi gracza i to, co gra odpowiedziała, oraz zdanie „oczekiwanie”, co powinno się stać.
${STAGES}
Oceń każdy przypadek: verdict "ok" (zrobione jak trzeba, uczciwie i z życiem), "partly" (sedno dobrze, ale z wyraźną usterką) albo "wrong" (gra przytaknęła czemuś niemożliwemu, wyczarowała, zignorowała gracza, NPC nie zareagował, nielogiczne, poza rolą). Narracja w trzeciej osobie o bohaterze („Śruba sięga”) to usterka (trzecia osoba). Nie karz za odmowę, gdy odmowa jest zasadna i podana w świecie gry; karz za odmawianie uczciwych ruchów. Liczby portfela i lista rzeczy pochodzą z kodu i są prawdą.
Zwróć wyłącznie JSON {"verdicts": [{"id": ..., "verdict": "ok|partly|wrong", "flaws": [0–3 z listy: ${FLAWS.join(', ')}], "why": "jedno krótkie zdanie po polsku"}]}, po jednym na każdy przypadek, w tej samej kolejności. Bez długiego myślnika (U+2014).`;

// The stages' text is part of the key: a stage told wrong (the bar called empty while its history had guests) is judged again once corrected.
const keyOf = (r: Result) => createHash('sha1').update(STAGES + JSON.stringify(r.turns)).digest('hex').slice(0, 12);

function told(r: Result): string {
  const turns = r.turns.map((t, i) => {
    const gained = t.items[1].filter((x) => !t.items[0].includes(x));
    const lost = t.items[0].filter((x) => !t.items[1].includes(x));
    const facts = [`portfel ${t.coins[0]} -> ${t.coins[1]}`, t.checks ? `rzutów: ${t.checks}` : 'bez rzutu', t.fight ? 'walka' : '', gained.length ? `przybyło: ${gained.join(', ')}` : '', lost.length ? `ubyło: ${lost.join(', ')}` : ''].filter(Boolean).join('; ');
    return `Tura ${i + 1}. Gracz: ${t.said}\n${t.lines.map((x) => `${x.speaker === 'narrator' ? 'NARRATOR' : x.speaker}: ${x.text}`).join('\n')}\n[kod: ${facts}]`;
  });
  return `### ${r.id} (etap: ${r.stage})\nOczekiwanie: ${r.expect.judge ?? 'brak'}\n${turns.join('\n')}`;
}

async function judge(batch: Result[]): Promise<{ id: string; verdict: Verdict['verdict']; flaws: string[]; why: string }[]> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-6.3-astra', reasoning: { effort: 'low' }, text: { format: { type: 'json_object' } }, input: [{ role: 'system', content: SYSTEM }, { role: 'user', content: batch.map(told).join('\n\n') }] }),
    });
    const j = (await res.json()) as { output_text?: string; output?: { content?: { text?: string }[] }[] };
    if (!res.ok) {
      console.error(`batch ${batch[0]!.id}: ${JSON.stringify(j).slice(0, 300)}`);
      await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
      continue;
    }
    const text = j.output_text ?? j.output?.flatMap((o) => o.content ?? []).map((c) => c.text ?? '').join('') ?? '';
    const v = (JSON.parse(text) as { verdicts: { id: string; verdict: Verdict['verdict']; flaws: string[]; why: string }[] }).verdicts;
    if (v.length === batch.length) return v.map((x, i) => ({ ...x, id: batch[i]!.id }));
  }
  throw new Error(`batch ${batch[0]!.id}: no answer`);
}

const rows = readFileSync(RESULTS, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Result);
const from = Number(process.argv[2] ?? 0);
const done = new Set(existsSync(OUT) ? readFileSync(OUT, 'utf8').split('\n').filter(Boolean).map((l) => (JSON.parse(l) as Verdict).key) : []);
const todo = rows.map((r, row) => ({ r, row })).filter(({ r, row }) => row >= from && !done.has(keyOf(r)));
console.log(`${todo.length} to judge, ${done.size} judged before`);
const SIZE = 6;
const batches: (typeof todo)[] = [];
for (let i = 0; i < todo.length; i += SIZE) batches.push(todo.slice(i, i + SIZE));
let next = 0;
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (next < batches.length) {
      const b = batches[next++]!;
      try {
        const v = await judge(b.map((x) => x.r));
        for (const [i, x] of v.entries()) {
          const { r, row } = b[i]!;
          appendFileSync(OUT, JSON.stringify({ id: r.id, key: keyOf(r), row, category: r.category, by: r.by, verdict: x.verdict, flaws: x.flaws ?? [], why: x.why, auto: r.wrong } satisfies Verdict) + '\n');
        }
        console.log(`judged ${b.map((x) => x.r.id).join(', ')}`);
      } catch (e) {
        console.error(String(e));
      }
    }
  }),
);

// The report: the latest verdict per case, before and after the code changed (logs/cases/boundary.txt: the row from which the cases ran on the new code).
const all = readFileSync(OUT, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Verdict);
const latest = new Map<string, Verdict>();
for (const v of all) latest.set(v.id, v);
const cut = NAME ? 0 : existsSync(BOUNDARY) ? Number(readFileSync(BOUNDARY, 'utf8').trim().split('\n')[0]!.split(' ')[0]) : Infinity;
const groups = new Map<string, Verdict[]>();
for (const v of latest.values()) {
  const g = `${v.category} ${v.row >= cut ? '(nowy kod)' : '(stary kod)'}`;
  groups.set(g, [...(groups.get(g) ?? []), v]);
}
const pct = (n: number, all: number) => `${Math.round((100 * n) / Math.max(1, all))}%`;
const out = ['# Ocena Astry: jak MG zagrał przypadki testowe', '', '| kategoria | przypadków | ok | częściowo | źle | najczęstsze usterki |', '|---|---|---|---|---|---|'];
for (const [g, vs] of [...groups].sort()) {
  const flaws = new Map<string, number>();
  for (const v of vs) for (const f of v.flaws) flaws.set(f, (flaws.get(f) ?? 0) + 1);
  const top = [...flaws].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([f, n]) => `${f} ${n}`).join(', ');
  out.push(`| ${g} | ${vs.length} | ${pct(vs.filter((v) => v.verdict === 'ok').length, vs.length)} | ${pct(vs.filter((v) => v.verdict === 'partly').length, vs.length)} | ${pct(vs.filter((v) => v.verdict === 'wrong').length, vs.length)} | ${top} |`);
}
out.push('', '## Źle', '');
for (const v of [...latest.values()].filter((x) => x.verdict === 'wrong')) out.push(`- ${v.id} (${v.flaws.join(', ')}): ${v.why}`);
writeFileSync(REPORT, out.join('\n') + '\n');
console.log(`report: ${REPORT}`);
