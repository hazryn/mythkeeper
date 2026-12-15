// Quality judge for the game master: an outside model (OpenAI, gpt-6.3-astra by default) reads turns from a played campaign and scores each GM answer for humour, depth, consistency, responsiveness, pacing and Polish, with the best bit, the main problem and a better version of a weak answer.
// The scores are for measuring only: a report to compare the game before and after a change. Per OpenAI's terms they must never become training material for a local model, so nothing here is written in a training format.
// Run: node scripts/judge/judge.mts [--campaign <id>] [--turns 20] [--batch 5] [--model gpt-6.3-astra] [--effort medium]
// The key is read from ~/.secrets/openai.env (OPENAI_API_KEY or TOKEN); the report goes to logs/judge/ (git-ignored).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DB = process.env.DATABASE_URL ?? 'postgres://mythkeeper:mythkeeper@127.0.0.1:5480/mythkeeper';
/** Dollars per million tokens (input, output) for the price line of the report; a model not listed gets no price. */
const PRICES: Record<string, [number, number]> = { 'gpt-6.3-astra': [8, 40] };
const CRITERIA = ['humor', 'depth', 'consistency', 'responsiveness', 'pacing', 'language'] as const;
type Criterion = (typeof CRITERIA)[number];
const LABELS: Record<Criterion, string> = { humor: 'Humor', depth: 'Głębia', consistency: 'Spójność', responsiveness: 'Reakcja na gracza', pacing: 'Tempo', language: 'Polszczyzna' };

interface Line {
  turn: string;
  speaker: string;
  name: string;
  text: string;
}
interface Turn {
  id: string;
  lines: Line[];
}
type Score = Record<Criterion, number> & { turn: number; best: string; problem: string; better: string };

function args(): { campaign: string | null; turns: number; batch: number; model: string; effort: string } {
  const a = process.argv.slice(2);
  const get = (k: string) => {
    const i = a.indexOf(`--${k}`);
    return i >= 0 ? a[i + 1] : undefined;
  };
  return { campaign: get('campaign') ?? null, turns: Number(get('turns') ?? 20), batch: Number(get('batch') ?? 5), model: get('model') ?? 'gpt-6.3-astra', effort: get('effort') ?? 'medium' };
}

function key(): string {
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY;
  const file = readFileSync(join(homedir(), '.secrets', 'openai.env'), 'utf8');
  const found = /^(?:export\s+)?(?:OPENAI_API_KEY|TOKEN)\s*=\s*["']?([^"'\s]+)/m.exec(file)?.[1];
  if (!found) throw new Error('No OPENAI_API_KEY or TOKEN in ~/.secrets/openai.env');
  return found;
}

function sql<T>(query: string, ...params: string[]): T {
  // Parameters are passed as psql variables and quoted by psql itself (:'name'), never spliced into the text.
  const vars = params.flatMap((p, i) => ['-v', `p${i + 1}=${p}`]);
  const out = execFileSync('psql', [DB, '-At', '-X', ...vars], { input: query, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(out.trim() || 'null') as T;
}

function load(campaign: string | null) {
  const id =
    campaign ??
    sql<string>(`SELECT to_json(campaign_id) FROM transcript_entries WHERE channel = 'play' ORDER BY id DESC LIMIT 1;`);
  const meta = sql<{ pack: string; summary: string | null }>(`SELECT json_build_object('pack', pack_id, 'summary', summary) FROM campaigns WHERE id = :'p1';`, id);
  const lines = sql<Line[]>(`SELECT coalesce(json_agg(json_build_object('turn', turn_id, 'speaker', speaker, 'name', speaker_name, 'text', text) ORDER BY id), '[]') FROM transcript_entries WHERE campaign_id = :'p1' AND channel = 'play';`, id);
  const turns: Turn[] = [];
  for (const l of lines) {
    const last = turns.at(-1);
    if (last && last.id === l.turn) last.lines.push(l);
    else turns.push({ id: l.turn, lines: [l] });
  }
  return { id, meta, turns };
}

const show = (lines: Line[]) => lines.map((l) => `${l.speaker.startsWith('seat:') ? `[GRACZ/BOHATER] ${l.name}` : l.name}: ${l.text}`).join('\n');

const SYSTEM = `Jesteś doświadczonym mistrzem gry i redaktorem prozy. Oceniasz, jak lokalny model AI prowadzi po polsku grę fabularną fantasy dla dwóch graczy przy jednym stole. Narracja jest czytana na głos, a mistrz gry ma pisać krótko (zwykle 3–6 linii), nie decydować za bohaterów graczy, pamiętać wcześniejsze wydarzenia i reagować na to, co gracz zrobił.
Oceniasz tylko odpowiedzi mistrza gry (narrator i postacie niezależne) w turach oznaczonych [TURA n], w skali 1–5, gdzie 3 to poprawnie, 5 to poziom świetnego ludzkiego mistrza gry:
- humor: dowcip, ironia, zabawne szczegóły i postacie tam, gdzie scena na to pozwala (w scenie poważnej nie karz za brak żartu, oceniaj, czy humor nie był wymuszony)
- depth: żywe, konkretne szczegóły, świat i postacie z charakterem, scena ma ciężar
- consistency: zgodność z tym, co wydarzyło się wcześniej (osoby, miejsca, przedmioty, skutki czynów), brak sprzeczności i postaci znikąd
- responsiveness: odpowiedź na to, co gracz zrobił lub powiedział; nie ignoruje, nie decyduje za bohatera, nie każe czekać bez powodu
- pacing: historia idzie do przodu, bez dreptania w miejscu i bez przeskakiwania ważnych momentów
- language: naturalna polszczyzna, poprawna gramatyka, dobra do czytania na głos
Dla każdej tury podaj: best (najlepszy fragment albo pusty), problem (główna wada jednym zdaniem albo pusty), better (gdy średnia ocen poniżej 3: lepsza wersja tej odpowiedzi mistrza gry w tym samym formacie linii „MÓWIĄCY: tekst”, najwyżej 6 linii; inaczej pusty). Na koniec overall: 3–5 zdań, co ten mistrz gry robi dobrze, a co najbardziej psuje grę i co poprawić w pierwszej kolejności. Pisz po polsku. Bądź surowy i konkretny.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['turns', 'overall'],
  properties: {
    turns: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['turn', ...CRITERIA, 'best', 'problem', 'better'],
        properties: { turn: { type: 'integer' }, ...Object.fromEntries(CRITERIA.map((c) => [c, { type: 'integer', minimum: 1, maximum: 5 }])), best: { type: 'string' }, problem: { type: 'string' }, better: { type: 'string' } },
      },
    },
    overall: { type: 'string' },
  },
};

async function judge(apiKey: string, model: string, effort: string, input: string): Promise<{ result: { turns: Score[]; overall: string }; usage: { input_tokens: number; output_tokens: number } }> {
  const res = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, reasoning: { effort }, input: [{ role: 'system', content: SYSTEM }, { role: 'user', content: input }], text: { format: { type: 'json_schema', name: 'gm_judgement', strict: true, schema: SCHEMA } } }),
  });
  const data = (await res.json()) as { error?: { message: string }; output?: { content?: { type: string; text: string }[] }[]; usage: { input_tokens: number; output_tokens: number } };
  if (!res.ok || data.error) throw new Error(`OpenAI: ${data.error?.message ?? res.status}`);
  const text = data.output!.flatMap((o) => o.content ?? []).find((c) => c.type === 'output_text')?.text;
  if (!text) throw new Error('OpenAI: no text in the answer');
  return { result: JSON.parse(text), usage: data.usage };
}

async function main() {
  const opt = args();
  const apiKey = key();
  const { id, meta, turns } = load(opt.campaign);
  // A turn the GM answered: more than the player's own words. The opening and the last unanswered words are left out.
  const answered = turns.map((t, i) => ({ t, i })).filter(({ t }) => t.lines.some((l) => !l.speaker.startsWith('seat:')) && t.lines.some((l) => l.speaker.startsWith('seat:')));
  const picked = answered.slice(-opt.turns);
  console.log(`campaign ${id} (${meta.pack}): judging ${picked.length} of ${answered.length} answered turns with ${opt.model}`);
  const scores: (Score & { lines: Line[] })[] = [];
  const overalls: string[] = [];
  let tokensIn = 0;
  let tokensOut = 0;
  for (let b = 0; b < picked.length; b += opt.batch) {
    const chunk = picked.slice(b, b + opt.batch);
    const before = turns.slice(Math.max(0, chunk[0]!.i - 8), chunk[0]!.i).flatMap((t) => t.lines);
    const input = [
      meta.summary ? `## Streszczenie kampanii do dziś (może wybiegać w przyszłość względem ocenianych tur; użyj go do oceny spójności)\n${meta.summary}` : '',
      `## Co działo się tuż przed\n${show(before.slice(-40))}`,
      `## Tury do oceny\n${chunk.map(({ t }, n) => `[TURA ${n + 1}]\n${show(t.lines)}`).join('\n\n')}`,
    ]
      .filter(Boolean)
      .join('\n\n');
    const { result, usage } = await judge(apiKey, opt.model, opt.effort, input);
    tokensIn += usage.input_tokens;
    tokensOut += usage.output_tokens;
    overalls.push(result.overall);
    for (const s of result.turns) {
      const turn = chunk[s.turn - 1];
      if (turn) scores.push({ ...s, lines: turn.t.lines });
    }
    console.log(`  batch ${b / opt.batch + 1}: ${result.turns.length} turns scored`);
  }
  const mean = (c: Criterion) => scores.reduce((a, s) => a + s[c], 0) / Math.max(1, scores.length);
  const avg = (s: Score) => CRITERIA.reduce((a, c) => a + s[c], 0) / CRITERIA.length;
  const price = PRICES[opt.model];
  const cost = price ? (tokensIn * price[0] + tokensOut * price[1]) / 1e6 : null;
  const table = `| Kryterium | Średnia |\n|---|---|\n${CRITERIA.map((c) => `| ${LABELS[c]} | ${mean(c).toFixed(2)} |`).join('\n')}\n| **Razem** | **${(CRITERIA.reduce((a, c) => a + mean(c), 0) / CRITERIA.length).toFixed(2)}** |`;
  const worst = [...scores].sort((a, b) => avg(a) - avg(b)).slice(0, 5);
  const report = [
    `# Ocena mistrza gry: ${meta.pack}`,
    `Kampania ${id}, ${scores.length} tur, sędzia ${opt.model} (wysiłek ${opt.effort}), ${new Date().toISOString().slice(0, 16).replace('T', ' ')}. Tokeny: ${tokensIn} wejścia, ${tokensOut} wyjścia${cost !== null ? `, koszt około ${cost.toFixed(2)} $` : ''}.`,
    table,
    `## Wnioski sędziego\n${overalls.map((o) => `- ${o}`).join('\n')}`,
    `## Najsłabsze tury\n${worst.map((s) => `### Średnia ${avg(s).toFixed(1)}\n${s.lines.map((l) => `> ${l.name}: ${l.text}`).join('\n')}\n\n**Problem:** ${s.problem || '-'}\n\n**Najlepsze:** ${s.best || '-'}${s.better ? `\n\n**Lepsza wersja:**\n${s.better.split('\n').map((x) => `> ${x}`).join('\n')}` : ''}`).join('\n\n')}`,
  ].join('\n\n');
  const dir = join(ROOT, 'logs', 'judge');
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const file = join(dir, `${stamp}-${id.slice(0, 8)}.md`);
  writeFileSync(file, report);
  writeFileSync(file.replace(/\.md$/, '.json'), JSON.stringify({ campaign: id, model: opt.model, effort: opt.effort, means: Object.fromEntries(CRITERIA.map((c) => [c, mean(c)])), scores: scores.map(({ lines, ...s }) => ({ ...s, turnId: lines[0]?.turn })), overall: overalls, tokensIn, tokensOut, cost }, null, 2));
  console.log(`\n${table}\n\nreport: ${file}`);
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
