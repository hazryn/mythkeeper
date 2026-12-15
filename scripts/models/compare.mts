// Compares local models on the requests a bot table captured: the captured answers (the model that played) against replays on other models (scripts/models/replay.mts).
// Free-text answers (narration, the creator's questions) go to an outside judge (gpt-6.3-astra by default) blind: the same request, the answers of every model in random order, scored and ranked. Structured answers are checked in code: schema passed, and for the interpreter and the accountant how often they agree with the model that played.
// The scores are for measuring only and never training material (OpenAI's terms). Key from ~/.secrets/openai.env; the report goes to logs/models/ (git-ignored).
// Run: node scripts/models/compare.mts --capture logs/models/capture-<...>.jsonl --replay logs/models/replay-<a>.jsonl,logs/models/replay-<b>.jsonl [--judged 24] [--model gpt-6.3-astra] [--effort medium]
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const BASE = process.env.LLM_MODEL ?? 'gemma4:12b';
const CRITERIA = ['language', 'responsiveness', 'storytelling', 'rules'] as const;
type Criterion = (typeof CRITERIA)[number];
const LABELS: Record<Criterion, string> = { language: 'Polszczyzna', responsiveness: 'Reakcja na gracza i zadanie', storytelling: 'Opowieść i humor', rules: 'Format i zasady promptu' };

interface Answer {
  seq: number;
  kind: string;
  schema?: string;
  messages?: { role: string; content: string }[];
  said?: string;
  output?: unknown;
  error?: string;
  valid?: boolean;
  ms?: number;
  promptMs?: number;
  tokPerSec?: number | null;
  outTokens?: number;
  cut?: boolean;
}

function args() {
  const get = (name: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const capture = get('capture');
  const replay = get('replay');
  if (!capture || !replay) throw new Error('usage: --capture <file> --replay <file,file> [--judged n] [--model m] [--effort e]');
  return { capture, replays: replay.split(','), judged: Number(get('judged') ?? 24), model: get('model') ?? 'gpt-6.3-astra', effort: get('effort') ?? 'medium' };
}

const readJsonl = (file: string) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Answer);

function key(): string {
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY;
  const file = readFileSync(join(homedir(), '.secrets', 'openai.env'), 'utf8');
  const found = /^(?:export\s+)?(?:OPENAI_API_KEY|TOKEN)\s*=\s*["']?([^"'\s]+)/m.exec(file)?.[1];
  if (!found) throw new Error('No OPENAI_API_KEY or TOKEN in ~/.secrets/openai.env');
  return found;
}

const SYSTEM = `Jesteś doświadczonym mistrzem gry i redaktorem prozy. Porównujesz na ślepo odpowiedzi kilku lokalnych modeli AI, które prowadzą po polsku grę fabularną dla dwóch graczy przy jednym stole. Każdy model dostał dokładnie to samo zadanie (prompt systemowy z zasadami i stanem gry oraz polecenie). Odpowiedzi są czytane na głos.
Oceń każdą odpowiedź w skali 1–10:
- language: naturalna, poprawna polszczyzna, dobra do czytania na głos (bez kalk z angielskiego, bez błędów odmiany)
- responsiveness: czy robi dokładnie to, o co prosi polecenie i co zrobił gracz; nie decyduje za bohaterów graczy
- storytelling: żywe, konkretne szczegóły, postacie z charakterem, humor tam, gdzie pasuje, historia idzie naprzód
- rules: trzymanie się formatu i zasad z promptu systemowego (np. linie „MÓWIĄCY: tekst”, długość, zakazy)
Podaj też ranking od najlepszej do najgorszej (litery) i jedno zdanie, co przesądziło. Oceniaj tylko tekst odpowiedzi, nie zgaduj, który model ją napisał.`;

function schemaFor(letters: string[]) {
  const score = { type: 'object', additionalProperties: false, required: ['answer', ...CRITERIA], properties: { answer: { type: 'string', enum: letters }, ...Object.fromEntries(CRITERIA.map((c) => [c, { type: 'integer', minimum: 1, maximum: 10 }])) } };
  return {
    type: 'object',
    additionalProperties: false,
    required: ['scores', 'ranking', 'reason'],
    properties: { scores: { type: 'array', items: score }, ranking: { type: 'array', items: { type: 'string', enum: letters } }, reason: { type: 'string' } },
  };
}

async function judge(apiKey: string, model: string, effort: string, input: string, letters: string[]) {
  const res = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, reasoning: { effort }, input: [{ role: 'system', content: SYSTEM }, { role: 'user', content: input }], text: { format: { type: 'json_schema', name: 'blind_compare', strict: true, schema: schemaFor(letters) } } }),
  });
  const data = (await res.json()) as { error?: { message: string }; output?: { content?: { type: string; text: string }[] }[]; usage: { input_tokens: number; output_tokens: number } };
  if (!res.ok || data.error) throw new Error(`OpenAI: ${data.error?.message ?? res.status}`);
  const text = data.output!.flatMap((o) => o.content ?? []).find((c) => c.type === 'output_text')?.text;
  if (!text) throw new Error('OpenAI: no text in the answer');
  return { result: JSON.parse(text) as { scores: ({ answer: string } & Record<Criterion, number>)[]; ranking: string[]; reason: string }, usage: data.usage };
}

/** Deterministic shuffle, so a rerun shows the judge the same order. */
function shuffled<T>(items: T[], seed: number): T[] {
  const out = [...items];
  let s = seed + 1;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const fmt = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '-');
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function main() {
  const opt = args();
  const captured = readJsonl(opt.capture).filter((c) => c.kind !== 'bot');
  const models: { name: string; answers: Map<number, Answer> }[] = [{ name: `${BASE} (grał)`, answers: new Map(captured.map((c) => [c.seq, c])) }];
  for (const file of opt.replays) models.push({ name: basename(file, '.jsonl').replace(/^replay-/, '').replace(/-capture-.*$/, ''), answers: new Map(readJsonl(file).map((a) => [a.seq, a])) });

  const lines: string[] = [`# Porównanie modeli na zapisie stołu z botem`, '', `Zapis: \`${opt.capture}\`. Sędzia: ${opt.model} (${opt.effort}), na ślepo.`, ''];

  // Speed and structured answers, from every request.
  lines.push('## Szybkość i odpowiedzi strukturalne', '', '| Model | tok/s | wczytanie promptu (mediana) | JSON zgodny ze schematem | interpreter: rodzaj i akcja jak u modelu, który grał | księgowy: to samo co u modelu, który grał |', '|---|---|---|---|---|---|');
  for (const m of models) {
    const all = captured.map((c) => m.answers.get(c.seq)).filter((a): a is Answer => !!a);
    const json = all.filter((a) => a.kind === 'json');
    const valid = json.filter((a) => (a.valid ?? !a.error) && !a.error).length;
    const interp = captured.filter((c) => c.schema === 'interpretSchema');
    const agreeI = interp.filter((c) => {
      const a = m.answers.get(c.seq)?.output as Record<string, unknown> | undefined;
      const b = c.output as Record<string, unknown> | undefined;
      return a && b && a.kind === b.kind && a.action === b.action;
    }).length;
    const ledger = captured.filter((c) => c.schema === 'ledgerSchema');
    const agreeL = ledger.filter((c) => same(m.answers.get(c.seq)?.output, c.output)).length;
    const prompt = all.map((a) => a.promptMs).filter((x): x is number => typeof x === 'number').sort((a, b) => a - b);
    const speed = mean(all.map((a) => a.tokPerSec).filter((x): x is number => typeof x === 'number'));
    lines.push(`| ${m.name} | ${fmt(speed)} | ${prompt.length ? `${prompt[Math.floor(prompt.length / 2)]} ms` : '-'} | ${valid}/${json.length} | ${agreeI}/${interp.length} | ${agreeL}/${ledger.length} |`);
  }
  lines.push('', 'Wiersz modelu, który grał, nie ma pomiarów szybkości (zapis nie trzyma statystyk Ollamy) i zgadza się sam ze sobą z definicji.', '');

  // Free text, judged blind.
  const texts = captured.filter((c) => c.kind === 'stream' && c.messages);
  const step = Math.max(1, Math.floor(texts.length / opt.judged));
  const picked = texts.filter((_, i) => i % step === 0).slice(0, opt.judged);
  const apiKey = key();
  const totals = models.map(() => ({ scores: Object.fromEntries(CRITERIA.map((c) => [c, [] as number[]])) as Record<Criterion, number[]>, wins: 0, ranks: [] as number[] }));
  const details: string[] = [];
  let tokensIn = 0;
  let tokensOut = 0;
  for (const [n, c] of picked.entries()) {
    const entries = models.map((m, i) => ({ i, text: String(m.answers.get(c.seq)?.output ?? m.answers.get(c.seq)?.error ?? '') })).filter((e) => e.text.trim());
    if (entries.length < 2) continue;
    const order = shuffled(entries, c.seq);
    const letters = order.map((_, k) => String.fromCharCode(65 + k));
    const system = c.messages!.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const rest = c.messages!.filter((m) => m.role !== 'system').map((m) => `[${m.role === 'user' ? 'POLECENIE / GRACZ' : 'WCZEŚNIEJSZA ODPOWIEDŹ MODELU'}]\n${m.content}`).join('\n\n');
    const input = [`## Prompt systemowy, który dostał każdy model\n${system}`, `## Rozmowa i polecenie\n${rest}`, `## Odpowiedzi do porównania\n${order.map((e, k) => `[${letters[k]}]\n${e.text}`).join('\n\n')}`].join('\n\n');
    try {
      const { result, usage } = await judge(apiKey, opt.model, opt.effort, input, letters);
      tokensIn += usage.input_tokens;
      tokensOut += usage.output_tokens;
      for (const s of result.scores) {
        const e = order[letters.indexOf(s.answer)];
        if (!e) continue;
        for (const cr of CRITERIA) totals[e.i]!.scores[cr].push(s[cr]);
      }
      result.ranking.forEach((letter, rank) => {
        const e = order[letters.indexOf(letter)];
        if (!e) return;
        totals[e.i]!.ranks.push(rank + 1);
        if (rank === 0) totals[e.i]!.wins++;
      });
      details.push(`### Zapytanie ${c.seq}\n\n${result.ranking.map((l) => models[order[letters.indexOf(l)]!.i]!.name).join(' > ')}: ${result.reason}`);
      console.log(`judged ${n + 1}/${picked.length}`);
    } catch (e) {
      console.error(`request ${c.seq}: ${e}`);
    }
  }
  lines.push(`## Tekst na ślepo (${picked.length} zapytań: narracja i kreator)`, '', `| Model | ${CRITERIA.map((c) => LABELS[c]).join(' | ')} | Średnia | Wygrane | Średnie miejsce |`, `|---|${CRITERIA.map(() => '---').join('|')}|---|---|---|`);
  totals.forEach((t, i) => {
    const avg = CRITERIA.map((c) => mean(t.scores[c]));
    lines.push(`| ${models[i]!.name} | ${avg.map((x) => fmt(x)).join(' | ')} | ${fmt(mean(avg))} | ${t.wins} | ${fmt(mean(t.ranks), 2)} |`);
  });
  lines.push('', `Tokeny sędziego: ${tokensIn} wejście, ${tokensOut} wyjście.`, '', '## Uzasadnienia', '', ...details);
  const out = join(ROOT, 'logs', 'models', `compare-${basename(opt.capture, '.jsonl')}-${new Date().toISOString().replace(/[:.]/g, '-')}.md`);
  writeFileSync(out, lines.join('\n') + '\n');
  console.log(out);
}

await main();
