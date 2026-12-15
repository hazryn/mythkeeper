// Measures where the scribe puts the heroes after a turn: the game's own scribe prompt (aftermathMessages) on the cases in scripts/moves/cases.json (built by build.mts), read the way TurnService reads it (moveTo, the neighbour check, newPlace), against the expected answer.
// Run (from the repo root): node scripts/moves/eval.mts [--model gemma4-heretic:12b] [--runs 1] [--only id1,id2] [--limit 20] [--wrong-only]
// The context is the campaign as it is now in the DB with the case's place, people present and allowed places put in; the journal and goals are today's, which may say a little more than the scribe knew then. Who was present is not stored per turn: the case has only those who spoke, and MOVES_PARTY=1 adds today's companions to them. The scribe's move flips with who is listed (the bar exit of 15.12.2026: 6/6 with the real list, 0/4 with this one), so the results are a rough measure until the game stores each scribe request. Needs the API built (apps/api/dist), the DB and Ollama; the report goes to logs/moves/ (git-ignored).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import type { MoveCase } from './build.mts';

const ROOT = join(import.meta.dirname, '..', '..');
const API = join(ROOT, 'apps', 'api');
const req = createRequire(join(API, 'package.json'));
const OLLAMA = process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434';
/** The same as the game's requests, so the model is not reloaded and the timing is the game's. */
const NUM_CTX = 16384;

type Got = { kind: 'stay' | 'known' | 'new'; to: string | null; name: string | null };

function args(): { model: string | null; runs: number; only: string[] | null; limit: number; wrongOnly: boolean } {
  const a = process.argv.slice(2);
  const get = (k: string) => {
    const i = a.indexOf(`--${k}`);
    return i >= 0 ? a[i + 1] : undefined;
  };
  return { model: get('model') ?? null, runs: Number(get('runs') ?? 1), only: get('only')?.split(',') ?? null, limit: Number(get('limit') ?? Infinity), wrongOnly: a.includes('--wrong-only') };
}

/** What TurnService does with the scribe's answer, without the side effects: a known place it may go to, a new one, or staying put. */
function decide(a: { moveTo: string | null; newPlace: { name: string }[] }, c: MoveCase, locations: { id: string; name: string; exits: string[] }[], fold: (x: string) => string, callsPlace: (t: string, n: string) => boolean): Got {
  let to = a.moveTo && a.moveTo !== c.here && c.places.includes(a.moveTo) ? a.moveTo : null;
  if (to) {
    const from = locations.find((x) => x.id === c.here);
    const target = locations.find((x) => x.id === to);
    if (from && target && !from.exits.includes(target.id) && !target.exits.includes(from.id) && !callsPlace(c.exchange, target.name)) to = null;
  }
  if (to) return { kind: 'known', to, name: null };
  const name = a.newPlace[0]?.name.trim().replace(/[.!]+$/, '');
  if (!name) return { kind: 'stay', to: null, name: null };
  const known = locations.find((x) => fold(x.name) === fold(name) && c.places.includes(x.id));
  if (known) return known.id === c.here ? { kind: 'stay', to: null, name: null } : { kind: 'known', to: known.id, name: null };
  return { kind: 'new', to: null, name };
}

function show(g: Got | MoveCase['expect']): string {
  return g.kind === 'stay' ? 'zostają' : g.kind === 'known' ? `do ${g.to}` : `nowe: ${g.name}`;
}

async function main(): Promise<void> {
  const opt = args();
  const file = JSON.parse(readFileSync(join(import.meta.dirname, 'cases.json'), 'utf8')) as { labeller: string; cases: MoveCase[] };
  let cases = file.cases.filter((c) => !opt.only || opt.only.includes(c.id));
  if (opt.wrongOnly) cases = cases.filter((c) => (c.expect.kind === 'stay' ? c.game.to !== null : c.expect.kind === 'known' ? c.game.to !== c.expect.to : !c.game.improvised));
  cases = cases.slice(0, opt.limit);
  const { NestFactory } = req('@nestjs/core');
  const { AppModule } = req('./dist/app.module');
  const { SessionService } = req('./dist/game/session.service');
  const { callsPlace } = req('./dist/game/turn.service');
  const { aftermathMessages } = req('./dist/llm/prompts');
  const { config } = req('./dist/config');
  const engine = req('@mythkeeper/engine');
  const model = opt.model ?? config.llmModel;
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const session = app.get(SessionService);
  const loaded = new Map<string, unknown>();
  const lines: string[] = [`# Ruchy skryby na ${model}: ${new Date().toISOString()}`, '', `Przypadków: ${cases.length}, powtórzeń: ${opt.runs}, oczekiwane odpowiedzi: ${file.labeller}.`, ''];
  const tally = { ok: 0, total: 0, byKind: {} as Record<string, { ok: number; total: number }> };
  const times: number[] = [];
  for (const c of cases) {
    if (!loaded.has(c.campaign)) {
      const fresh = (await session.load(c.campaign)) as { campaign: Record<string, unknown> };
      loaded.set(c.campaign, { l: fresh, party: (fresh.campaign.companions ?? []) as string[] });
    }
    const { l, party } = loaded.get(c.campaign) as { l: { campaign: Record<string, unknown>; bundle: { campaign: { locations: { id: string; name: string; exits: string[] }[] } } }; party: string[] };
    const companions = process.env.MOVES_PARTY ? party : [];
    l.campaign.locationId = c.here;
    l.campaign.npcsPresent = [...new Set([...c.present, ...companions])];
    l.campaign.companions = companions;
    const ctx = { ...(await session.context(l)), places: c.places };
    const messages = aftermathMessages(ctx, c.exchange);
    for (let r = 0; r < opt.runs; r++) {
      tally.total++;
      const k = (tally.byKind[c.expect.kind] ??= { ok: 0, total: 0 });
      k.total++;
      let got: Got | null = null;
      let raw = '';
      try {
        const t0 = Date.now();
        const res = await fetch(`${OLLAMA}/api/chat`, { method: 'POST', body: JSON.stringify({ model, messages, stream: false, think: false, keep_alive: '30m', format: engine.toJsonSchema(engine.aftermathSchema), options: { temperature: 0.2, num_predict: 1200, num_ctx: NUM_CTX } }) });
        const data = (await res.json()) as { message?: { content?: string } };
        times.push((Date.now() - t0) / 1000);
        const a = engine.aftermathSchema.parse(engine.extractJson(data.message?.content ?? ''));
        raw = `moveTo ${a.moveTo ?? 'null'}, newPlace ${a.newPlace.map((p: { name: string }) => p.name).join(' | ') || '-'}`;
        got = decide(a, c, l.bundle.campaign.locations, engine.fold, callsPlace);
      } catch (e) {
        raw = `błąd: ${(e as Error).message.slice(0, 200)}`;
      }
      const ok = !!got && got.kind === c.expect.kind && (got.kind !== 'known' || got.to === c.expect.to);
      if (ok) {
        tally.ok++;
        k.ok++;
      }
      const head = `${ok ? 'OK ' : 'ŹLE'} ${c.id}${opt.runs > 1 ? ` #${r + 1}` : ''}: ${c.note}`;
      const detail = `oczekiwane ${show(c.expect)} (${c.expect.why}), model ${got ? show(got) : '-'} [${raw}], w grze ${c.game.to ?? 'zostali'}`;
      console.log(`${head}\n  ${detail}`);
      lines.push(`- **${head}**\n  ${detail}`);
    }
  }
  await app.close();
  const avg = times.reduce((a, b) => a + b, 0) / Math.max(1, times.length);
  const kinds = Object.entries(tally.byKind).map(([k, v]) => `${k} ${v.ok}/${v.total}`).join(', ');
  const summary = `Zgodnych: ${tally.ok}/${tally.total} (${kinds}). Średni czas: ${avg.toFixed(1)} s.`;
  console.log(summary);
  lines.splice(3, 0, summary, '');
  const dir = join(ROOT, 'logs', 'moves');
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `eval-${model.replace(/[/:]/g, '_')}-${new Date().toISOString().replace(/[:.]/g, '-')}.md`);
  writeFileSync(out, `${lines.join('\n')}\n`);
  console.log(`Raport: ${out}`);
  process.exit(0);
}

await main();
