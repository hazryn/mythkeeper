// The story so far as the GM had it at each stage's cut, for the case harness (17.12.2026: the replays kept the live campaign's summary from the end of play, so the GM read that Śruba had gone back to his capsule while the scene stood him on the street, and drifted there).
// The live campaign folded its memory after each batch of lines; the summary events keep only where each fold ended. This plays the same folds again, with the game's own prompts and the same batches, through gpt-6.3-astra, and writes the summary standing before every cut to logs/cases/stage-summaries.json.
// Run: npx tsx scripts/astra/stage-summaries.mts (needs ~/.secrets/openai.env and the live database).
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { condenseMessages, summaryMessages } from '../../apps/api/src/llm/prompts.ts';

const ROOT = join(import.meta.dirname, '..', '..');
const OUT = join(ROOT, 'logs', 'cases', 'stage-summaries.json');
const CAMPAIGN = '2e2b9729-6694-42b2-b63b-a43a9a4ef70b';
const CUTS = [15101, 15142, 15261, 15313, 15411, 15885, 15931];
// The same numbers as memory.ts and turn.service.ts.
const MEMORY_MAX = 3200;
const KEEP_NEWEST = 3;
const SUMMARY_EVERY = 24;

const file = readFileSync(join(homedir(), '.secrets', 'openai.env'), 'utf8');
const key = process.env.OPENAI_API_KEY ?? /^(?:export\s+)?(?:OPENAI_API_KEY|TOKEN)\s*=\s*["']?([^"'\s]+)/m.exec(file)?.[1];
if (!key) throw new Error('no OpenAI key in ~/.secrets/openai.env');

function sql(query: string): string[][] {
  const out = execFileSync('docker', ['exec', '-i', 'mythkeeper-postgres-1', 'psql', '-U', 'mythkeeper', '-d', 'mythkeeper', '-AtF', '\x1f', '-R', '\x1e', '-c', query], { encoding: 'utf8', maxBuffer: 64 << 20 });
  return out.split('\x1e').map((r) => r.replace(/^\n/, '')).filter(Boolean).map((r) => r.split('\x1f'));
}

async function complete(messages: { role: string; content: string }[]): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: 'gpt-6.3-astra', reasoning: { effort: 'low' }, input: messages }),
    });
    if (res.ok) {
      const body = (await res.json()) as { output_text?: string; output?: { type: string; content?: { type: string; text: string }[] }[] };
      return (body.output_text ?? body.output?.flatMap((o) => o.content ?? []).filter((c) => c.type === 'output_text').map((c) => c.text).join('') ?? '').trim();
    }
    if (attempt >= 4) throw new Error(`OpenAI ${res.status}: ${await res.text()}`);
    await new Promise((r) => setTimeout(r, 5000 * attempt));
  }
}

const folds = sql(`SELECT (payload->>'upTo')::bigint FROM game_events WHERE campaign_id = '${CAMPAIGN}' AND type = 'summary' ORDER BY id`).map((r) => Number(r[0]));
const lines = sql(`SELECT id, speaker_name, replace(text, E'\\n', ' ') FROM transcript_entries WHERE campaign_id = '${CAMPAIGN}' AND channel = 'play' ORDER BY id`).map(([id, who, text]) => ({ id: Number(id), line: `${who}: ${text}` }));
const out: Record<number, string> = {};
let summary = '';
let done = 0;
for (const upTo of folds) {
  if (upTo >= Math.max(...CUTS)) break;
  for (const cut of CUTS) if (upTo < cut && !(cut in out)) out[cut] = summary;
  const batch = lines.filter((l) => l.id > done && l.id <= upTo).slice(-SUMMARY_EVERY * 2).map((l) => l.line);
  const paragraph = await complete(summaryMessages(summary, batch));
  const paragraphs = [...summary.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean), ...(paragraph ? [paragraph] : [])];
  if (paragraphs.join('\n\n').length <= MEMORY_MAX || paragraphs.length <= KEEP_NEWEST) summary = paragraphs.join('\n\n');
  else {
    const older = paragraphs.slice(0, -KEEP_NEWEST).join('\n\n');
    summary = [(await complete(condenseMessages(older))) || older, ...paragraphs.slice(-KEEP_NEWEST)].join('\n\n');
  }
  done = upTo;
  console.log(`folded up to ${upTo}: ${summary.length} chars`);
  // The summary standing at a cut is the one after the last fold before it.
  for (const cut of CUTS) if (upTo < cut) out[cut] = summary;
}
writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
console.log(`written ${OUT}: ${Object.keys(out).join(', ')}`);
