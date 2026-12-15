// Direction review: an outside model (OpenAI, gpt-6.3-astra by default) reads the game's vision, the tone guide, a stretch of real play and the latest judge report, and says where the game should go so that an evening with it is pleasant and funny: what to build next, what to change, what to cut. It only advises; a person decides.
// What is sent: docs/01-wizja.md, docs/05-ux-stol-i-telefon.md, docs/08-ton-narracji.md, the last turns of one campaign's play transcript, and the newest judge report. Nothing from here is ever used to train a model.
// Run: node scripts/astra/direction.mts [--campaign <id>] [--turns 40] [--model gpt-6.3-astra] [--effort high]
// The key is read from ~/.secrets/openai.env (OPENAI_API_KEY or TOKEN); the report goes to logs/astra/ (git-ignored).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DB = process.env.DATABASE_URL ?? 'postgres://mythkeeper:mythkeeper@127.0.0.1:5480/mythkeeper';
const PRICES: Record<string, [number, number]> = { 'gpt-6.3-astra': [8, 40] };
const DOCS = ['docs/01-wizja.md', 'docs/05-ux-stol-i-telefon.md', 'docs/08-ton-narracji.md'];

/** What the game already does, so the advice builds on it instead of proposing it again. */
const FEATURES = `- Stół: telewizor pokazuje malowane tło miejsca (generowane lokalnie), portrety obecnych postaci u góry, towarzyszy drogi małymi portretami na dole, napisy z imieniem mówiącego; narracja i postacie czytane na głos różnymi głosami (lokalne TTS), muzyka i ambient zależne od miejsca, efekty dźwiękowe.
- Telefon gracza: mówi się do niego głosem albo pisze; widać kartę postaci, ekwipunek ze stosami przedmiotów, relacje z postaciami, cele rozdziału.
- Mistrz Gry: lokalny model (Gemma 4 12B) pisze narrację i kwestie postaci; osobny „skryba” zapisuje skutki (przedmioty, pieniądze, rany, relacje, cele, nowe postacie i miejsca); testy d20 rozstrzyga silnik.
- Głos bohatera: krótka parafraza słów gracza czytana głosem bohatera, tylko gdy gracz faktycznie coś mówi w świecie gry.
- Przygody: gotowe pakiety i generator nowych przygód z wiki świata (zarys, obsada, miejsca, rozdziały, otwarcie); kronika sesji i epilog kampanii.
- Gra solo albo dla dwóch osób przy jednym stole; sesje wieczorne, po polsku.`;

const SYSTEM = `Jesteś doświadczonym projektantem gier fabularnych i mistrzem gry, który prowadził setki wieczorów dla znajomych, oraz projektantem gier wideo, który wie, co da się zrobić małym zespołem. Oceniasz grę Mythkeeper: AI prowadzi po polsku fantasy przy stole, na telewizorze i telefonach. Gra ma być przede wszystkim przyjemna i zabawna dla jednej albo dwóch osób w zwykły wieczór; groza i mrok są przyprawą, nie celem.

Dostajesz: wizję gry, opis stołu i telefonu, przewodnik tonu, listę tego, co już działa, fragment prawdziwej rozgrywki i raport sędziego, który ocenił odpowiedzi Mistrza Gry.

Odpowiedz w Markdown, po polsku, konkretnie, bez lania wody. Nigdy nie używaj długiego myślnika (U+2014). Struktura:
## Diagnoza
3–6 zdań: co w tej rozgrywce już bawi i wciąga, a co odbiera przyjemność. Opieraj się na cytatach z rozgrywki.
## Kierunek
5–8 zdań: jaką grą Mythkeeper powinien się stać, żeby ludzie chcieli do niego wracać i śmiali się przy stole. Co ma być jego znakiem rozpoznawczym na tle innych gier z AI.
## Dziesięć zmian
Numerowana lista 10 zmian, od największego zysku dla zabawy do najmniejszego. Każda: **tytuł**, co dokładnie zmienić (zasada dla Mistrza Gry, mechanika, ekran, dźwięk, przebieg sesji), przykład, jak to wygląda w grze (krótka scenka albo kwestia), i ocena pracy (mała, średnia, duża). Uwzględnij ograniczenie: Mistrz Gry to mały lokalny model, który gubi długie listy reguł, więc preferuj zmiany, które działają przez strukturę gry, mechanikę i kod, a nie przez kolejną regułę w prompcie.
## Humor
5–8 konkretnych technik humoru, które pasują do tej gry i do małego modelu (np. powracające gagi, postacie z jedną obsesją, konsekwencje głupich pomysłów gracza), każda z przykładem w świecie gry.
## Czego nie robić
3–5 pułapek: rzeczy, które kuszą, ale zabiją przyjemność albo pochłoną czas bez zysku.
## Najbliższy wieczór
3 rzeczy do zrobienia przed następną sesją, które gracz najbardziej odczuje.`;

function args(): { campaign: string | null; turns: number; model: string; effort: string } {
  const a = process.argv.slice(2);
  const get = (k: string) => {
    const i = a.indexOf(`--${k}`);
    return i >= 0 ? a[i + 1] : undefined;
  };
  return { campaign: get('campaign') ?? null, turns: Number(get('turns') ?? 40), model: get('model') ?? 'gpt-6.3-astra', effort: get('effort') ?? 'high' };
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

/** The last turns of play as plain lines, with the player's own lines marked. */
function play(campaign: string | null, turns: number): { id: string; summary: string | null; text: string } {
  const id = campaign ?? sql<string>(`SELECT to_json(campaign_id) FROM transcript_entries WHERE channel = 'play' ORDER BY id DESC LIMIT 1;`);
  const summary = sql<string | null>(`SELECT to_json(summary) FROM campaigns WHERE id = :'p1';`, id);
  const lines = sql<{ turn: number; speaker: string; name: string; text: string }[]>(
    `SELECT coalesce(json_agg(json_build_object('turn', turn_id, 'speaker', speaker, 'name', speaker_name, 'text', text) ORDER BY id), '[]') FROM transcript_entries WHERE campaign_id = :'p1' AND channel = 'play';`,
    id,
  );
  const ids = [...new Set(lines.map((l) => l.turn))].slice(-turns);
  const keep = new Set(ids);
  let last: number | null = null;
  const out: string[] = [];
  for (const l of lines.filter((l) => keep.has(l.turn))) {
    if (l.turn !== last) out.push(`\n[TURA ${ids.indexOf(l.turn) + 1}]`);
    last = l.turn;
    out.push(`${l.speaker.startsWith('seat:') ? `[GRACZ] ${l.name}` : l.name}: ${l.text}`);
  }
  return { id, summary, text: out.join('\n').trim() };
}

function lastJudgement(): string | null {
  const dir = join(ROOT, 'logs', 'judge');
  try {
    const last = readdirSync(dir).filter((f) => f.endsWith('.md')).sort().at(-1);
    return last ? readFileSync(join(dir, last), 'utf8') : null;
  } catch {
    return null;
  }
}

async function ask(apiKey: string, model: string, effort: string, input: string): Promise<{ text: string; usage: { input_tokens: number; output_tokens: number } }> {
  const res = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, reasoning: { effort }, input: [{ role: 'system', content: SYSTEM }, { role: 'user', content: input }] }),
  });
  const data = (await res.json()) as { error?: { message: string }; output?: { content?: { type: string; text: string }[] }[]; usage: { input_tokens: number; output_tokens: number } };
  if (!res.ok || data.error) throw new Error(`OpenAI: ${data.error?.message ?? res.status}`);
  const text = data.output!.flatMap((o) => o.content ?? []).find((c) => c.type === 'output_text')?.text;
  if (!text) throw new Error('OpenAI: no text in the answer');
  return { text, usage: data.usage };
}

async function main() {
  const { campaign, turns, model, effort } = args();
  const apiKey = key();
  const game = play(campaign, turns);
  const judged = lastJudgement();
  const input = [
    ...DOCS.map((d) => `## ${d}\n${readFileSync(join(ROOT, d), 'utf8')}`),
    `## Co już działa\n${FEATURES}`,
    game.summary ? `## Streszczenie kampanii do tej pory\n${game.summary}` : '',
    `## Rozgrywka (ostatnie ${turns} tur)\n${game.text}`,
    judged ? `## Raport sędziego\n${judged}` : '',
  ].filter(Boolean).join('\n\n');
  console.log(`asking ${model} (${input.length} chars)...`);
  const { text, usage } = await ask(apiKey, model, effort, input);
  const price = PRICES[model];
  const cost = price ? ` · koszt około $${((usage.input_tokens * price[0] + usage.output_tokens * price[1]) / 1e6).toFixed(2)}` : '';
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  mkdirSync(join(ROOT, 'logs', 'astra'), { recursive: true });
  const out = join(ROOT, 'logs', 'astra', `direction-${stamp}.md`);
  writeFileSync(out, [`# Kierunek gry (${model}, ${effort}, kampania ${game.id})`, `Tokeny: ${usage.input_tokens} wejścia, ${usage.output_tokens} wyjścia${cost}`, '', text].join('\n'));
  console.log(out);
}

await main();
