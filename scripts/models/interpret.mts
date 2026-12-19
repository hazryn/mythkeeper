// Tries another model on the interpret step alone: the prompts the game sent to it, kept in the scribe log (logs/scribe/<campaign>.jsonl, kind "interpret"), asked again of the given models, and each answer set beside the answer the game got. Measures what the player waits for (prompt read and answer written) and how often the form agrees: the kind, the action, the skill, the risk, what the hero takes, buys, sells or pays, and whether it is impossible.
// The model that played asked again (--models gemma4:12b) shows how much it disagrees with itself: the floor for any other model.
// --reference <model> sets the answers to compare against: that model asked first, in place of the answer the game got (when the log was played by a model that is not the one to beat). Named in --models too, it is asked twice, and the second pass shows how much it disagrees with itself.
// Run: node scripts/models/interpret.mts --log logs/scribe-interp/<campaign>.jsonl --models gemma4:12b,gemma4:e4b [--reference gemma4:12b] [--limit 200]
// Writes logs/models/interpret-<time>.md (git-ignored).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const ROOT = join(import.meta.dirname, '..', '..');
const require = createRequire(join(ROOT, 'apps', 'api', 'package.json'));
const engine = require('@mythkeeper/engine');
const OLLAMA = process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434';
/** The game's context window (apps/api/src/llm/ollama.service.ts): the same in every request, or Ollama reloads the model. */
const NUM_CTX = 16384;

interface Form {
  kind: string;
  action: string;
  target: string | null;
  skill: string;
  difficulty: number;
  risk: number;
  takes: string[];
  buys: string[];
  sells: string[];
  pays: boolean;
  impossible: boolean;
}
interface Kept {
  kind: string;
  model: string;
  messages: { role: string; content: string }[];
  output: Form;
}
interface Answer {
  form: Form | null;
  readMs: number;
  writeMs: number;
  totalMs: number;
  error?: string;
}

function args() {
  const get = (name: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const log = get('log');
  const models = get('models');
  if (!log || !models) throw new Error('usage: --log <scribe log> --models a,b [--reference model] [--limit n]');
  return { log, models: models.split(','), reference: get('reference'), limit: Number(get('limit') ?? 1e9) };
}

/** Models whose built-in draft model will not load in Ollama 0.31 ("Gemma4Assistant requires ctx_other to be set", gemma4:e4b on 17.12.2026): asked again without it. */
const noDraft = new Set<string>();

async function ask(model: string, k: Kept): Promise<Answer> {
  const t0 = Date.now();
  const options = { temperature: 0.1, num_predict: 300, num_ctx: NUM_CTX, ...(noDraft.has(model) ? { draft_num_predict: 0 } : {}) };
  const res = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model, messages: k.messages, stream: false, think: false, keep_alive: '30m', format: engine.toJsonSchema(engine.interpretSchema), options }),
  });
  const totalMs = Date.now() - t0;
  if (!res.ok) {
    const error = `${res.status} ${(await res.text()).slice(0, 200)}`;
    if (error.includes('ctx_other') && !noDraft.has(model)) {
      noDraft.add(model);
      return ask(model, k);
    }
    return { form: null, readMs: 0, writeMs: 0, totalMs, error };
  }
  const data = (await res.json()) as { message?: { content?: string }; prompt_eval_duration?: number; eval_duration?: number };
  const parsed = engine.interpretSchema.safeParse(engine.extractJson(data.message?.content ?? ''));
  return { form: parsed.success ? parsed.data : null, readMs: (data.prompt_eval_duration ?? 0) / 1e6, writeMs: (data.eval_duration ?? 0) / 1e6, totalMs, error: parsed.success ? undefined : 'schema' };
}

/** The fields that change what happens: each is a yes or a no for one answer against the game's. */
const FIELDS: [string, (a: Form, b: Form) => boolean][] = [
  ['rodzaj', (a, b) => a.kind === b.kind],
  ['akcja', (a, b) => a.action === b.action],
  ['umiejętność', (a, b) => a.action !== 'SKILL_CHECK' || b.action !== 'SKILL_CHECK' || a.skill === b.skill],
  ['trudność ±3', (a, b) => a.action !== 'SKILL_CHECK' || b.action !== 'SKILL_CHECK' || Math.abs(a.difficulty - b.difficulty) <= 3],
  ['ryzyko', (a, b) => a.risk === b.risk],
  ['bierze coś', (a, b) => (a.takes.length > 0) === (b.takes.length > 0)],
  ['kupuje coś', (a, b) => (a.buys.length > 0) === (b.buys.length > 0)],
  ['sprzedaje coś', (a, b) => (a.sells.length > 0) === (b.sells.length > 0)],
  ['płaci', (a, b) => a.pays === b.pays],
  ['niemożliwe', (a, b) => a.impossible === b.impossible],
];

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : 0;
};
const said = (k: Kept) => (k.messages.at(-1)?.content ?? '').replace(/\s+/g, ' ').slice(-160);

async function main() {
  const { log, models, reference, limit } = args();
  const kept = readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Kept).filter((k) => k.kind === 'interpret').slice(0, limit);
  if (!kept.length) throw new Error(`no interpret entries in ${log}`);
  const run = async (model: string) => {
    const got: Answer[] = [];
    // The first request loads the model: asked once and not counted.
    await ask(model, kept[0]!);
    for (const [i, k] of kept.entries()) {
      got.push(await ask(model, k));
      process.stdout.write(`\r${model}: ${i + 1}/${kept.length}`);
    }
    process.stdout.write('\n');
    return got;
  };
  if (reference) {
    // The reference model's answers stand in for the game's; where it gave none, the game's answer stays.
    const ref = await run(reference);
    for (const [i, x] of ref.entries()) if (x.form) kept[i]!.output = x.form;
  }
  const answers: Record<string, Answer[]> = {};
  for (const model of models) answers[model] = await run(model);
  const against = reference ? `porównanie z odpowiedziami ${reference} (osobne zapytanie), w logu grał ${kept[0]!.model}` : `model, który grał: ${kept[0]!.model}`;
  const out: string[] = [`# Rozumienie ruchu na innych modelach, ${new Date().toISOString()}`, '', `Zapytania: ${kept.length} z ${log}, ${against}.`, ''];
  out.push(`| Model | wczytanie promptu (mediana) | odpowiedź (mediana) | razem (mediana) | JSON poprawny | ${FIELDS.map(([n]) => n).join(' | ')} |`);
  out.push(`|---|---|---|---|---|${FIELDS.map(() => '---').join('|')}|`);
  for (const model of models) {
    const a = answers[model]!;
    const ok = a.map((x, i) => [x.form, kept[i]!.output] as const).filter((p): p is readonly [Form, Form] => !!p[0]);
    const agree = FIELDS.map(([, f]) => `${ok.filter(([x, y]) => f(x, y)).length}/${ok.length}`);
    out.push(`| ${model} | ${(median(a.map((x) => x.readMs)) / 1000).toFixed(2)} s | ${(median(a.map((x) => x.writeMs)) / 1000).toFixed(2)} s | ${(median(a.map((x) => x.totalMs)) / 1000).toFixed(2)} s | ${ok.length}/${a.length} | ${agree.join(' | ')} |`);
  }
  out.push('', '## Różnice w polach, które zmieniają grę', '');
  for (const model of models) {
    out.push(`### ${model}`, '');
    for (const [i, x] of answers[model]!.entries()) {
      const y = kept[i]!.output;
      if (!x.form) {
        out.push(`- **${said(kept[i]!)}**: brak poprawnej odpowiedzi (${x.error})`);
        continue;
      }
      const off = FIELDS.filter(([n, f]) => !f(x.form!, y) && n !== 'trudność ±3' && n !== 'ryzyko').map(([n]) => n);
      if (!off.length) continue;
      const show = (f: Form) => `${f.kind}/${f.action} ${f.skill} ${f.difficulty}${f.takes.length ? ` bierze: ${f.takes.join(', ')}` : ''}${f.buys.length ? ` kupuje: ${f.buys.join(', ')}` : ''}${f.sells.length ? ` sprzedaje: ${f.sells.join(', ')}` : ''}${f.pays ? ' płaci' : ''}${f.impossible ? ' niemożliwe' : ''}`;
      out.push(`- **${said(kept[i]!)}** (${off.join(', ')}): ${reference ?? 'grał'} ${show(y)}; ${model} ${show(x.form)}`);
    }
    out.push('');
  }
  const file = join(ROOT, 'logs', 'models', `interpret-${new Date().toISOString().replace(/[:.]/g, '-')}.md`);
  writeFileSync(file, `${out.join('\n')}\n`);
  console.log(file);
}

await main();
