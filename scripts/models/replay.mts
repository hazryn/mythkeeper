// Replays the model requests a bot table captured (apps/api/test/bot/table.bot.ts) on another local model: the same prompts, temperatures and limits the game used, so models are compared on exactly what the game asks of them.
// Run: node scripts/models/replay.mts --capture logs/models/capture-<...>.jsonl --model gemma4:12b-it-qat [--kinds stream,json] [--limit 40]
// Writes logs/models/replay-<model>-<capture>.jsonl (git-ignored): each answer with its timing and, for structured answers, whether it passed the game's schema.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createRequire } from 'node:module';

const ROOT = join(import.meta.dirname, '..', '..');
const require = createRequire(join(ROOT, 'apps', 'api', 'package.json'));
const engine = require('@mythkeeper/engine');
const OLLAMA = process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434';
/** The game's context window (apps/api/src/llm/ollama.service.ts): the same in every request, or Ollama reloads the model. */
const NUM_CTX = 16384;

interface Captured {
  seq: number;
  kind: 'stream' | 'json' | 'bot';
  schema?: string;
  messages?: { role: string; content: string }[];
  temperature?: number;
  maxTokens?: number;
  output?: unknown;
  error?: string;
  ms?: number;
}

function args() {
  const get = (name: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const capture = get('capture');
  const model = get('model');
  if (!capture || !model) throw new Error('usage: --capture <file> --model <ollama model> [--kinds stream,json] [--limit n]');
  return { capture, model, kinds: (get('kinds') ?? 'stream,json').split(','), limit: Number(get('limit') ?? 1e9) };
}

async function ask(model: string, c: Captured): Promise<Record<string, unknown>> {
  const json = c.kind === 'json';
  const schema = json ? engine[c.schema!] : null;
  const body = {
    model,
    messages: c.messages,
    stream: false,
    think: false,
    keep_alive: '30m',
    options: { temperature: c.temperature ?? (json ? 0.3 : 0.8), num_predict: c.maxTokens ?? 500, num_ctx: NUM_CTX },
    ...(json ? { format: engine.toJsonSchema(schema) } : {}),
  };
  const t = Date.now();
  const res = await fetch(`${OLLAMA}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = (await res.json()) as {
    error?: string;
    message?: { content?: string };
    done_reason?: string;
    prompt_eval_count?: number;
    prompt_eval_duration?: number;
    eval_count?: number;
    eval_duration?: number;
    load_duration?: number;
  };
  const ms = Date.now() - t;
  if (!res.ok || data.error) return { error: data.error ?? `HTTP ${res.status}`, ms };
  const content = data.message?.content ?? '';
  const timing = {
    ms,
    promptTokens: data.prompt_eval_count,
    promptMs: Math.round((data.prompt_eval_duration ?? 0) / 1e6),
    outTokens: data.eval_count,
    tokPerSec: data.eval_duration ? Math.round(((data.eval_count ?? 0) / data.eval_duration) * 1e10) / 10 : null,
    loadMs: Math.round((data.load_duration ?? 0) / 1e6),
    cut: data.done_reason === 'length',
  };
  if (!json) return { output: content, ...timing };
  const parsed = schema.safeParse(engine.extractJson(content));
  return parsed.success
    ? { output: parsed.data, valid: true, ...timing }
    : { output: content, valid: false, issues: parsed.error.issues.slice(0, 3).map((i: { path: (string | number)[]; message: string }) => `${i.path.join('.')}: ${i.message}`), ...timing };
}

async function main() {
  const opt = args();
  const records = readFileSync(opt.capture, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Captured)
    .filter((c) => opt.kinds.includes(c.kind) && c.messages)
    .slice(0, opt.limit);
  const out = join(ROOT, 'logs', 'models', `replay-${opt.model.replace(/[/:]/g, '_')}-${basename(opt.capture, '.jsonl')}.jsonl`);
  writeFileSync(out, '');
  console.log(`${records.length} requests from ${opt.capture} on ${opt.model} -> ${out}`);
  let n = 0;
  for (const c of records) {
    const answer = await ask(opt.model, c);
    appendFileSync(out, JSON.stringify({ seq: c.seq, kind: c.kind, schema: c.schema, ...answer }) + '\n');
    n++;
    if (n % 10 === 0) console.log(`  ${n}/${records.length}`);
  }
  console.log('done');
}

await main();
