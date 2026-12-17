// Before and after: the verdict Astra gave each case on the old code (logs/cases/judged.jsonl) beside the one for the same case played again on newer code (logs/cases/rerun-judged.jsonl), with the runner's own checks. Writes logs/cases/rerun-compare.md.
// Run: npx tsx scripts/astra/compare-rerun.mts   (AFTER=rerun2 compares logs/cases/rerun2-judged.jsonl into rerun2-compare.md)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(import.meta.dirname, '..', '..', 'logs', 'cases');
interface Verdict { id: string; row: number; category: string; verdict: 'ok' | 'partly' | 'wrong'; flaws: string[]; why: string; auto: string[] }
const read = (f: string) => readFileSync(join(DIR, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Verdict);
const latest = (vs: Verdict[]) => new Map(vs.map((v) => [v.id, v]));
const before = latest(read('judged.jsonl'));
const AFTER = process.env.AFTER ?? 'rerun';
const after = latest(read(`${AFTER}-judged.jsonl`));
const score = { ok: 2, partly: 1, wrong: 0 } as const;
const rows = [...after.values()].map((a) => ({ a, b: before.get(a.id) })).filter((x) => x.b);
const sum = (k: 'a' | 'b', v: Verdict['verdict']) => rows.filter((x) => x[k]!.verdict === v).length;
const flawCount = (k: 'a' | 'b', f: string) => rows.filter((x) => x[k]!.flaws.includes(f)).length;
const autoCount = (k: 'a' | 'b') => rows.filter((x) => x[k]!.auto.length).length;
const flaws = [...new Set(rows.flatMap((x) => [...x.a.flaws, ...x.b!.flaws]))].sort((p, q) => flawCount('b', q) - flawCount('b', p));
const out = [
  '# Te same przypadki przed i po poprawkach',
  '',
  `Przypadków: ${rows.length}. Lepiej: ${rows.filter((x) => score[x.a.verdict] > score[x.b!.verdict]).length}, tak samo: ${rows.filter((x) => score[x.a.verdict] === score[x.b!.verdict]).length}, gorzej: ${rows.filter((x) => score[x.a.verdict] < score[x.b!.verdict]).length}.`,
  '',
  '| | przed | po |',
  '|---|---|---|',
  `| ok | ${sum('b', 'ok')} | ${sum('a', 'ok')} |`,
  `| częściowo | ${sum('b', 'partly')} | ${sum('a', 'partly')} |`,
  `| źle | ${sum('b', 'wrong')} | ${sum('a', 'wrong')} |`,
  `| z błędem wykrytym przez kod | ${autoCount('b')} | ${autoCount('a')} |`,
  ...flaws.map((f) => `| usterka: ${f} | ${flawCount('b', f)} | ${flawCount('a', f)} |`),
  '',
  '## Przypadek po przypadku',
  '',
  ...rows.map(({ a, b }) => `- ${a.id}: ${b!.verdict} -> ${a.verdict}. Przed: ${b!.why}${b!.auto.length ? ` [kod: ${b!.auto.join('; ')}]` : ''} Po: ${a.why}${a.auto.length ? ` [kod: ${a.auto.join('; ')}]` : ''}`),
];
writeFileSync(join(DIR, `${AFTER}-compare.md`), out.join('\n') + '\n');
console.log(out.slice(0, 12 + flaws.length).join('\n'));
