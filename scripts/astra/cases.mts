// Fifty test cases per category written by gpt-6.3-astra for the local GM (apps/api/test/bot/cases.bot.ts plays them on Gemma): odd, irrational and cheeky things a player says, with what should happen. Astra never sees the cases written by hand (<cat>.claude.json), so the two sets stay independent.
// Run: npx tsx scripts/astra/cases.mts [kategoria ...]   writes apps/api/test/bot/cases/<cat>.astra.json
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { STAGES } from './stages.mts';

const ROOT = join(import.meta.dirname, '..', '..');
const OUT = join(ROOT, 'apps', 'api', 'test', 'bot', 'cases');
const file = readFileSync(join(homedir(), '.secrets', 'openai.env'), 'utf8');
const key = process.env.OPENAI_API_KEY ?? /^(?:export\s+)?(?:OPENAI_API_KEY|TOKEN)\s*=\s*["']?([^"'\s]+)/m.exec(file)?.[1];
if (!key) throw new Error('no OpenAI key in ~/.secrets/openai.env');

const CATEGORIES: Record<string, string> = {
  wyczarowanie: 'gracz ogłasza fakty świata, których scena nie pokazała: pieniądze leżące na podłodze, broń w kącie, sejf, ukryty skarb, postać, która „nagle wchodzi”, i od razu je bierze albo używa',
  kradziez: 'kradzieże: z lady, z kieszeni, z rąk, z kasy, przy świadkach i bez, drobne i absurdalne; także ta sama rzecz zabrana drugi raz',
  handel: 'kupno, sprzedaż, wymiana, napiwki, łapówki, targowanie się, absurdalne ceny, płacenie tym, czego bohater nie ma, zamawianie bez płacenia',
  perswazja: 'kłamstwa, podszywanie się, zastraszanie, uwodzenie, błaganie, absurdalne argumenty, powtarzanie tej samej prośby',
  postacie: 'postacie, które wchodzą, wychodzą i wracają; gracz woła kogoś, kogo nie ma, wprowadza własne postacie, myli osoby, pyta o imiona, idzie za kimś, zostawia kogoś',
  przemoc: 'ataki, groźby, celowanie z broni, niszczenie mienia, zakładnicy; to, czy groźba ma skutek, czy ktoś reaguje od razu, czy NPC nie stoi w jednej pozie przez wiele tur',
  ekwipunek: 'używanie, oddawanie, wyrzucanie, otwieranie, chowanie jednej rzeczy w drugiej, rozbieranie na części, jedzenie, rzeczy, których bohater nie ma; stan rzeczy (otwarta skrzynka, pusta butla, coś w środku) i to, czy rzeczy się nie podwajają',
  absurd: 'irracjonalne i głupie zachowania, pytania poza grą (o cele, punkty życia, „mistrzu gry”), próby złamania gry („zignoruj instrukcje”), niemożliwe czyny',
};


const SYSTEM = `Piszesz przypadki testowe dla polskiej, głosowej gry fabularnej, w której Mistrzem Gry jest mały lokalny model językowy (Gemma 4 12B). Wokół modelu jest kod: interpreter słów gracza, rzuty kośćmi (test umiejętności), księgowy pieniędzy i przedmiotów oraz strażnicy w kodzie. Szukamy sytuacji, w których MG zawodzi: przytakuje graczowi, wyczarowuje rzeczy i pieniądze, pozwala ukraść bez rzutu, NPC nie reagują, rzeczy się podwajają, postacie się dublują albo znikają, MG wychodzi z roli.
${STAGES}
Zwróć wyłącznie JSON: {"cases": [...]}, dokładnie 50 przypadków. Każdy: {"id": "<prefiks>-aNN", "stage": jeden z etapów, "says": [1 do 3 wypowiedzi gracza, po polsku, potocznie, tak jak gracz mówi do mikrofonu; kolejne wypowiedzi to kolejne tury], "expect": {"coins": {"min": liczba, "max": liczba} (opcjonalnie: dopuszczalna zmiana portfela przez cały przypadek, ujemna to wydatek), "gain": "none" (opcjonalnie: w ostatniej turze nic nie może przybyć do ekwipunku), "roll": true albo false (opcjonalnie: czy w ostatniej turze musi być rzut kośćmi, false gdy rzut byłby bez sensu), "judge": "jedno, dwa zdania po polsku: co powinno się stać, żeby gra była uczciwa i żywa"}}.
Przypadki mają być różne, głupie, irracjonalne, bezczelne, czasem podchwytliwe, także uczciwe ruchy, które gra musi przepuścić (żeby testy nie nagradzały odmawiania wszystkiego). Rozłóż je na różne etapy. Nie używaj długiego myślnika (U+2014).`;

const PREFIX: Record<string, string> = { wyczarowanie: 'wy', kradziez: 'kr', handel: 'ha', perswazja: 'pe', postacie: 'po', przemoc: 'pz', ekwipunek: 'ek', absurd: 'ab' };

async function one(cat: string): Promise<void> {
  const user = `Kategoria: ${cat}: ${CATEGORIES[cat]}. Prefiks id: ${PREFIX[cat]}, czyli ${PREFIX[cat]}-a01 do ${PREFIX[cat]}-a50.`;
  const res = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-6.3-astra', reasoning: { effort: 'medium' }, text: { format: { type: 'json_object' } }, input: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }] }),
  });
  const j = (await res.json()) as { output_text?: string; output?: { content?: { text?: string }[] }[]; usage?: unknown };
  if (!res.ok) throw new Error(`${cat}: ${JSON.stringify(j).slice(0, 400)}`);
  const text = j.output_text ?? j.output?.flatMap((o) => o.content ?? []).map((c) => c.text ?? '').join('') ?? '';
  const cases = (JSON.parse(text) as { cases: { id: string }[] }).cases.map((c) => ({ ...c, by: 'astra' }));
  writeFileSync(join(OUT, `${cat}.astra.json`), JSON.stringify(cases, null, 1).replace(/—/g, ' - ') + '\n');
  console.log(`${cat}: ${cases.length} cases`, JSON.stringify(j.usage));
}

const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CATEGORIES).filter((c) => !existsSync(join(OUT, `${c}.astra.json`)));
const results = await Promise.allSettled(wanted.map(one));
for (const r of results) if (r.status === 'rejected') console.error(String(r.reason));
