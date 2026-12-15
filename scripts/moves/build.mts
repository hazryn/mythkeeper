// Builds the test set for the scribe's moves (scripts/moves/cases.json) from the played campaigns in the dev DB: every turn the interpreter read as MOVE, every turn that ended in another place, and a sample of other turns. Each case keeps the exchange as the scribe saw it, where the heroes stood and which places they could go to then.
// The expected answer (stay, a known place or a new one) comes from gpt-6.3-astra (expect.by = "astra"); a person who corrects one sets expect.by = "human". The user allowed these answers as training material for a local fine-tune of the game's own model too (15.12.2026, a private local app).
// Run (from the repo root): node scripts/moves/build.mts [--others 40] [--batch 8] [--model gpt-6.3-astra] [--effort medium] [--keep]
// --keep leaves the answers of cases already in cases.json (by turn id) as they are and labels only new ones. Needs the API built (apps/api/dist) and the DB up; the key is read from ~/.secrets/openai.env.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const ROOT = join(import.meta.dirname, '..', '..');
const API = join(ROOT, 'apps', 'api');
const req = createRequire(join(API, 'package.json'));
const OUT = join(import.meta.dirname, 'cases.json');

interface Place {
  id: string;
  name: string;
  description: string;
}
export interface MoveCase {
  id: string;
  campaign: string;
  turn: string;
  note: string;
  here: string;
  places: string[];
  present: string[];
  exchange: string;
  game: { to: string | null; improvised: boolean };
  expect: { kind: 'stay' | 'known' | 'new'; to: string | null; name: string | null; why: string; by: 'astra' | 'human' };
}

function args(): { others: number; batch: number; model: string; effort: string; keep: boolean } {
  const a = process.argv.slice(2);
  const get = (k: string) => {
    const i = a.indexOf(`--${k}`);
    return i >= 0 ? a[i + 1] : undefined;
  };
  return { others: Number(get('others') ?? 40), batch: Number(get('batch') ?? 8), model: get('model') ?? 'gpt-6.3-astra', effort: get('effort') ?? 'medium', keep: a.includes('--keep') };
}

function apiKey(): string {
  const file = readFileSync(join(homedir(), '.secrets', 'openai.env'), 'utf8');
  const found = /^(?:export\s+)?(?:OPENAI_API_KEY|TOKEN)\s*=\s*["']?([^"'\s]+)/m.exec(file)?.[1];
  if (!found) throw new Error('No OPENAI_API_KEY or TOKEN in ~/.secrets/openai.env');
  return found;
}

/** A fixed shuffle, so the sample of ordinary turns stays the same from run to run. */
function seeded(list: string[], n: number): string[] {
  let s = 20261215;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  return [...list].sort(() => rnd() - 0.5).slice(0, n);
}

const SYSTEM = `Jesteś redaktorem gry fabularnej. Dla każdej wymiany (gracz mówi, co robi, Mistrz Gry opowiada) ustalasz, gdzie bohaterowie są na jej końcu, według tego, co opowieść naprawdę pokazała:
- stay: zostają w obecnym miejscu (także gdy tylko zapowiadają wyjście, rozmawiają o drodze, przechodzą w obrębie tego samego miejsca albo ktoś inny wychodzi).
- known: przeszli do jednego z dozwolonych miejsc z listy; podaj jego identyfikator w to.
- new: doszli do miejsca, którego nie ma na liście (ulica przed lokalem, brama miasta, droga, inna wieś); podaj krótką nazwę w name.
Miejsce sąsiednie na liście to to samo co miejsce opisane w opowieści, gdy pasuje nazwą albo opisem. Gdy opowieść kończy się w drodze (wóz rusza, wychodzą na trakt), miejscem jest droga (new). why: jedno krótkie zdanie po polsku.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['cases'],
  properties: {
    cases: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'kind', 'to', 'name', 'why'],
        properties: { id: { type: 'string' }, kind: { type: 'string', enum: ['stay', 'known', 'new'] }, to: { type: ['string', 'null'] }, name: { type: ['string', 'null'] }, why: { type: 'string' } },
      },
    },
  },
};

async function label(key: string, model: string, effort: string, batch: { c: Omit<MoveCase, 'expect'>; here: Place; allowed: Place[] }[]): Promise<Map<string, MoveCase['expect']>> {
  const input = batch
    .map(({ c, here, allowed }) => `### ${c.id}\nObecne miejsce: ${here.id} (${here.name}): ${here.description}\nDozwolone miejsca: ${allowed.map((p) => `${p.id} (${p.name}): ${p.description}`).join('; ')}\nWymiana:\n${c.exchange}`)
    .join('\n\n');
  const res = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, reasoning: { effort }, input: [{ role: 'system', content: SYSTEM }, { role: 'user', content: input }], text: { format: { type: 'json_schema', name: 'moves', strict: true, schema: SCHEMA } } }),
  });
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { output?: { type: string; content?: { type: string; text?: string }[] }[] };
  const text = data.output?.find((o) => o.type === 'message')?.content?.find((c) => c.type === 'output_text')?.text ?? '';
  const out = JSON.parse(text) as { cases: { id: string; kind: 'stay' | 'known' | 'new'; to: string | null; name: string | null; why: string }[] };
  return new Map(out.cases.map((x) => [x.id, { kind: x.kind, to: x.kind === 'known' ? x.to : null, name: x.kind === 'new' ? x.name : null, why: x.why, by: 'astra' as const }]));
}

async function main(): Promise<void> {
  const opt = args();
  const before: MoveCase[] = opt.keep && existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')) as { cases: MoveCase[] }).cases : [];
  const kept = new Map(before.map((c) => [c.turn, c]));
  const { NestFactory } = req('@nestjs/core');
  const { AppModule } = req('./dist/app.module');
  const { SessionService } = req('./dist/game/session.service');
  const { DataSource } = req('typeorm');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const session = app.get(SessionService);
  const db = app.get(DataSource);
  const rows = (await db.query(`SELECT id FROM campaigns ORDER BY created_at`)) as { id: string }[];
  const found: { c: Omit<MoveCase, 'expect'>; here: Place; allowed: Place[]; pick: 'move' | 'other' }[] = [];
  for (const { id: campaign } of rows) {
    const l = await session.load(campaign);
    const locations = l.bundle.campaign.locations as (Place & { exits: string[] })[];
    const made = new Set(((l.campaign.places ?? []) as Place[]).map((p) => p.id));
    const events = (await db.query(`SELECT id, turn_id, type, payload FROM game_events WHERE campaign_id = $1 AND type IN ('interpret', 'move') ORDER BY id`, [campaign])) as { id: number; turn_id: string; type: string; payload: Record<string, unknown> }[];
    // A place the story made up exists from the turn the heroes first went there: before that, it is not on the list.
    const firstMove = new Map<string, number>();
    for (const e of events) if (e.type === 'move' && !firstMove.has(String(e.payload.to))) firstMove.set(String(e.payload.to), e.id);
    const heroes = new Map(((await db.query(`SELECT s.seat_no, c.name FROM seats s JOIN characters c ON c.id = s.character_id WHERE s.campaign_id = $1`, [campaign])) as { seat_no: number; name: string }[]).map((h) => [h.seat_no, h.name]));
    let at = l.bundle.campaign.pack.startLocation as string;
    for (const e of events) {
      if (e.type === 'move') {
        at = String(e.payload.to);
        continue;
      }
      const p = e.payload as { text: string; action: string; seatNo: number };
      const move = events.find((x) => x.type === 'move' && x.turn_id === e.turn_id && x.id > e.id);
      const lines = (await db.query(`SELECT speaker, text FROM transcript_entries WHERE turn_id = $1 AND channel = 'play' ORDER BY seq`, [e.turn_id])) as { speaker: string; text: string }[];
      const told = lines.filter((x) => !(x.speaker.startsWith('seat:') && x.text.trim() === p.text.trim()));
      if (!told.length) continue;
      l.campaign.locationId = at;
      const places = ((await session.places(l)) as string[]).filter((id) => !made.has(id) || (firstMove.get(id) ?? Infinity) < e.id || id === at);
      const npcIds = new Set([...(l.bundle.campaign.npcs as { id: string }[]).map((n) => n.id), ...((l.campaign.extras ?? []) as { id: string }[]).map((x) => x.id)]);
      const present = [...new Set(told.map((x) => x.speaker).filter((s) => npcIds.has(s)))];
      const here = locations.find((x) => x.id === at);
      if (!here) continue;
      const c = {
        id: `${campaign.slice(0, 8)}-${e.id}`,
        campaign,
        turn: e.turn_id,
        note: p.text.slice(0, 160),
        here: at,
        places,
        present,
        exchange: `${heroes.get(p.seatNo) ?? 'Bohater'}: ${p.text}\n${told.map((x) => `${x.speaker}: ${x.text}`).join('\n')}`,
        game: { to: move ? String(move.payload.to) : null, improvised: !!move && made.has(String(move.payload.to)) && firstMove.get(String(move.payload.to)) === move.id },
      };
      const allowed = places.map((id) => locations.find((x) => x.id === id)).filter((x): x is Place & { exits: string[] } => !!x);
      found.push({ c, here, allowed, pick: p.action === 'MOVE' || move ? 'move' : 'other' });
    }
  }
  await app.close();
  const others = new Set(seeded(found.filter((f) => f.pick === 'other').map((f) => f.c.id), opt.others));
  const picked = found.filter((f) => f.pick === 'move' || others.has(f.c.id));
  console.log(`${found.length} turns in ${rows.length} campaigns, picked ${picked.length} (${picked.length - others.size} with a move or MOVE, ${others.size} others)`);
  const key = apiKey();
  const cases: MoveCase[] = [];
  const todo = picked.filter((f) => !kept.has(f.c.turn));
  for (let i = 0; i < todo.length; i += opt.batch) {
    const batch = todo.slice(i, i + opt.batch);
    const got = await label(key, opt.model, opt.effort, batch);
    for (const f of batch) {
      const e = got.get(f.c.id);
      if (e) cases.push({ ...f.c, expect: e });
      else console.log(`no answer for ${f.c.id}`);
    }
    console.log(`labelled ${Math.min(i + opt.batch, todo.length)}/${todo.length}`);
  }
  for (const f of picked) if (kept.has(f.c.turn)) cases.push(kept.get(f.c.turn)!);
  cases.sort((a, b) => a.id.localeCompare(b.id));
  writeFileSync(OUT, `${JSON.stringify({ built: new Date().toISOString(), labeller: opt.model, cases }, null, 1)}\n`);
  const differ = cases.filter((c) => (c.expect.kind === 'stay' ? c.game.to !== null : c.expect.kind === 'known' ? c.game.to !== c.expect.to : !c.game.improvised));
  console.log(`wrote ${cases.length} cases to ${OUT}; the game decided differently than the label in ${differ.length}`);
  process.exit(0);
}

await main();
