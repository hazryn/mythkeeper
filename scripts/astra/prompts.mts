// Prompt review: an outside model (OpenAI, gpt-6.3-astra by default) reads the prompts the game gives the local GM model and proposes better ones: clearer, shorter, funnier and deeper narration, fewer known mistakes. It only proposes; a person picks what goes into the game.
// What is sent: the source of the prompt files, the latest judge report, and the list of known mistakes below. Nothing from here is ever used to train a model.
// Run: node scripts/astra/prompts.mts [--model gpt-6.3-astra] [--effort high] [--file apps/api/src/llm/prompts.ts]
// The key is read from ~/.secrets/openai.env (OPENAI_API_KEY or TOKEN); the report goes to logs/astra/ (git-ignored).
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const PRICES: Record<string, [number, number]> = { 'gpt-6.3-astra': [8, 40] };
const FILES = ['apps/api/src/llm/prompts.ts', 'apps/api/src/llm/adventure-prompts.ts'];

/** Mistakes seen in play that the prompts (or guards in code) were changed for; the reviewer keeps them fixed and may find better wording. */
const KNOWN = `- Gemma 4 12B gubi długie listy reguł: im dłuższy prompt, tym więcej reguł przepada. Wiele błędów łatamy dziś w kodzie (strażnicy), bo prompt nie wystarczał.
- Mistrz Gry wkłada słowa postaci w linię NARRATOR albo streszcza je mową zależną („Valerius mówi, że…”) zamiast dać postaci własną linię.
- Mistrz Gry dopisuje kwestie bohatera gracza, powtarza słowa gracza jego głosem albo „mówi” myśli gracza.
- Powtarzające się tiki: drżenie, mrużenie oczu, zaciskanie dłoni, łzy, lodowate spojrzenia, „gwałtownie”, „desperacko”.
- Handel bez zgody gracza: skryba odejmuje pieniądze i daje przedmioty, zanim gracz się zgodził; łączy kilka rzeczy w jeden przedmiot; zmyśla liczbę sztuk; przelicza waluty.
- Cele zamykane za wcześnie albo nie zamykane, gdy już się stały.
- Imię, którego nikt jeszcze nie wypowiedział, pada w narracji; nieznajomy przedstawia się, a skryba tego nie zgłasza.
- Źle odmienione imiona bohaterów („Gwidonemu”).
- Wejście do nowego miejsca bez pokazania gospodarza (karczmarza); od razu cały tłum zamiast odsłaniania ludzi po kolei.
- Narracja zamiera na zamiarze gracza („Przeglądasz księgę…”) bez wyniku; postać, z którą bohater rozmawia, czeka biernie.
- Towarzysz podróży znika ze sceny po przejściu do innego miejsca.`;

const SYSTEM = `Jesteś redaktorem promptów dla małego, lokalnego modelu językowego (Gemma 4 12B, kontekst około 8–12 tys. tokenów), który prowadzi po polsku grę fabularną jako Mistrz Gry i jako skryba zapisuje skutki scen w JSON. Dostajesz kod TypeScript, który składa te prompty (szablony z wstawkami \${...}), raport sędziego z ostatniej gry i listę znanych błędów.

Twoje zadanie: zaproponuj lepsze teksty promptów, tak żeby mały model:
1. częściej trzymał się najważniejszych reguł (krócej, konkretniej, najważniejsze na początku i na końcu, przykład zamiast abstrakcji, bez powtórzeń i bez reguł, które się wykluczają),
2. pisał żywiej: humor sytuacyjny i postacie z charakterem, konkretny szczegół zamiast przymiotników, krótkie zdania, mniej patosu i mniej tików,
3. robił mniej błędów z listy znanych błędów.

Twarde ograniczenia:
- Nie zmieniaj nazw pól JSON, identyfikatorów, etykiet linii (NARRATOR:, ETYKIETA:), formatu odpowiedzi ani wstawek \${...}: kod je parsuje. Możesz przestawiać, skracać, łączyć i przepisywać tekst wokół nich.
- Tekst promptów po polsku, poprawną polszczyzną. Nigdy nie używaj długiego myślnika (U+2014): zamiast niego przecinek, dwukropek albo nowe zdanie.
- Nie dokładaj nowych pól ani nowych kroków; prompt ma być krótszy albo tej samej długości, nie dłuższy.
- Mierz pod mały model: lepiej 8 reguł, których się trzyma, niż 30, z których połowę gubi.

Odpowiedz w Markdown. Dla każdego promptu, który warto zmienić (zacznij od tych, które dają największy zysk: system Mistrza Gry, skryba, interpretacja wypowiedzi):
## <nazwa funkcji lub stałej>
**Problem:** 1–3 zdania, co w obecnym tekście szkodzi małemu modelowi.
**Propozycja:** gotowy tekst do wklejenia w miejsce obecnego (blok kodu, z zachowanymi wstawkami \${...}).
**Dlaczego lepiej:** 1–2 zdania.
Prompty, których nie warto ruszać, pomiń. Na końcu sekcja „## Najważniejsze trzy zmiany” z krótką listą.`;

function args(): { model: string; effort: string; files: string[] } {
  const a = process.argv.slice(2);
  const get = (k: string) => {
    const i = a.indexOf(`--${k}`);
    return i >= 0 ? a[i + 1] : undefined;
  };
  const file = get('file');
  return { model: get('model') ?? 'gpt-6.3-astra', effort: get('effort') ?? 'high', files: file ? [file] : FILES };
}

function key(): string {
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY;
  const file = readFileSync(join(homedir(), '.secrets', 'openai.env'), 'utf8');
  const found = /^(?:export\s+)?(?:OPENAI_API_KEY|TOKEN)\s*=\s*["']?([^"'\s]+)/m.exec(file)?.[1];
  if (!found) throw new Error('No OPENAI_API_KEY or TOKEN in ~/.secrets/openai.env');
  return found;
}

/** The newest judge report, as the reviewer's picture of how the prompts play out; null when there is none. */
function lastJudgement(): string | null {
  const dir = join(ROOT, 'logs', 'judge');
  try {
    const last = readdirSync(dir).filter((f) => f.endsWith('.md')).sort().at(-1);
    return last ? readFileSync(join(dir, last), 'utf8') : null;
  } catch {
    return null;
  }
}

async function review(apiKey: string, model: string, effort: string, input: string): Promise<{ text: string; usage: { input_tokens: number; output_tokens: number } }> {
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
  const { model, effort, files } = args();
  const apiKey = key();
  const judged = lastJudgement();
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  const parts: string[] = [`# Przegląd promptów (${model}, ${effort})`, ''];
  let tokensIn = 0;
  let tokensOut = 0;
  for (const file of files) {
    const source = readFileSync(join(ROOT, file), 'utf8');
    const input = [`## Znane błędy z gry\n${KNOWN}`, judged ? `## Raport sędziego z ostatniej gry\n${judged}` : '', `## Plik ${file}\n\`\`\`ts\n${source}\n\`\`\``].filter(Boolean).join('\n\n');
    console.log(`reviewing ${file} (${source.length} chars)...`);
    const { text, usage } = await review(apiKey, model, effort, input);
    tokensIn += usage.input_tokens;
    tokensOut += usage.output_tokens;
    parts.push(`# ${file}`, '', text, '');
  }
  const price = PRICES[model];
  const cost = price ? ` · koszt około $${((tokensIn * price[0] + tokensOut * price[1]) / 1e6).toFixed(2)}` : '';
  parts.splice(1, 0, `Tokeny: ${tokensIn} wejścia, ${tokensOut} wyjścia${cost}`);
  mkdirSync(join(ROOT, 'logs', 'astra'), { recursive: true });
  const out = join(ROOT, 'logs', 'astra', `prompts-${stamp}.md`);
  writeFileSync(out, parts.join('\n'));
  console.log(`${out}\n${parts[1]}`);
}

await main();
