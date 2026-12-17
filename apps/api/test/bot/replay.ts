// What the real-model harnesses share (scenes.bot.ts, cases.bot.ts): the live campaign read once, copied into the harness's own database and cut back to a moment of play; the app with fake voices, pictures and screens; waiting until a turn and the work it leaves running are done.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { INestApplication, type LoggerService } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { Broadcaster } from '../../src/game/broadcaster.service';
import { SessionService } from '../../src/game/session.service';
import { ImagesService } from '../../src/images/images.service';
import { VoiceClient } from '../../src/voice/voice.client';
import { FakeImages, FakeVoice, RecordingBroadcaster } from '../fakes';

export const ROOT = join(__dirname, '..', '..', '..', '..');
export const LIVE = process.env.LIVE_DATABASE_URL ?? 'postgres://mythkeeper:mythkeeper@127.0.0.1:5480/mythkeeper';
export const CAMPAIGN = process.env.SCENE_CAMPAIGN ?? '2e2b9729-6694-42b2-b63b-a43a9a4ef70b';
/** The story so far at each cut, see scripts/astra/stage-summaries.mts. */
const SUMMARIES = join(ROOT, 'logs', 'cases', 'stage-summaries.json');

/** Where a replay starts: the place, who is there, the hero's purse and pack (and what became of its things), and the goals the campaign had then (those done after the cut open again). */
export interface Setting {
  location: string;
  present: string[];
  coins: number;
  items: string[];
  states?: Record<string, string>;
  goals?: number[];
}

/** The live campaign's rows, read once: each replay starts from them. */
export type Rows = Record<string, unknown[]>;
const TABLES = ['campaigns', 'characters', 'seats', 'transcript_entries', 'game_events', 'journal_entries', 'npc_states', 'world_places'] as const;

export async function readLive(): Promise<Rows> {
  const live = new DataSource({ type: 'postgres', url: LIVE });
  await live.initialize();
  try {
    const where: Record<(typeof TABLES)[number], string> = {
      campaigns: 'id = $1',
      characters: 'id IN (SELECT character_id FROM seats WHERE campaign_id = $1)',
      seats: 'campaign_id = $1',
      transcript_entries: 'campaign_id = $1',
      game_events: 'campaign_id = $1',
      journal_entries: 'campaign_id = $1',
      npc_states: 'campaign_id = $1',
      world_places: "world_id = (SELECT world_id FROM world_places WHERE campaign_id = $1 LIMIT 1) OR campaign_id = $1",
    };
    const rows: Rows = {};
    for (const t of TABLES) rows[t] = ((await live.query(`SELECT row_to_json(x) AS r FROM ${t} x WHERE ${where[t]}`, [CAMPAIGN])) as { r: unknown }[]).map((r) => r.r);
    return rows;
  } finally {
    await live.destroy();
  }
}

/** The campaign as it was when the player said the line with transcript id `cut`: that line and all after it are gone, and the scene is set as given. */
/** The lives the GM model wrote for the people of the story in earlier cases, as first written: carried into every later case, so each person is written once and not in every case, where the writing takes the GPU from the next turn (BioService). */
const lives = new Map<string, unknown>();

export async function restore(ds: DataSource, rows: Rows, cut: number, set: Setting): Promise<void> {
  for (const r of (await ds.query(`SELECT npc_id, bio FROM npc_states WHERE campaign_id = $1 AND bio IS NOT NULL`, [CAMPAIGN])) as { npc_id: string; bio: unknown }[]) if (!lives.has(r.npc_id)) lives.set(r.npc_id, r.bio);
  await ds.query(`TRUNCATE ${TABLES.join(', ')} CASCADE`);
  for (const t of TABLES) {
    if (!rows[t].length) continue;
    await ds.query(`INSERT INTO ${t} SELECT * FROM json_populate_recordset(null::${t}, $1::json)`, [JSON.stringify(rows[t])]);
    // Serial ids go on after the copied ones, so the replay's own lines and events come after them.
    const [{ seq }] = await ds.query(`SELECT pg_get_serial_sequence($1, 'id') AS seq FROM information_schema.columns WHERE table_name = $1 AND column_name = 'id' AND column_default LIKE 'nextval%'`, [t]).then((r: { seq: string }[]) => (r.length ? r : [{ seq: null }]));
    if (seq) await ds.query(`SELECT setval($1, (SELECT max(id) FROM ${t}))`, [seq]);
  }
  const [{ at }] = await ds.query(`SELECT created_at AS at FROM transcript_entries WHERE id = $1`, [cut]);
  await ds.query(`DELETE FROM transcript_entries WHERE campaign_id = $1 AND id >= $2`, [CAMPAIGN, cut]);
  for (const t of ['game_events', 'journal_entries']) await ds.query(`DELETE FROM ${t} WHERE campaign_id = $1 AND created_at >= $2`, [CAMPAIGN, at]);
  await ds.query(`UPDATE campaigns SET location_id = $2, npcs_present = $3, things = '[]', offers = '[]', encounter = NULL WHERE id = $1`, [CAMPAIGN, set.location, set.present]);
  // The story so far as it stood at the cut, not at the end of play: the end told the GM of the capsule and the sector the hero reaches later, and the GM drifted there from the street and the bar (17.12.2026). Written by scripts/astra/stage-summaries.mts.
  const summary = existsSync(SUMMARIES) ? (JSON.parse(readFileSync(SUMMARIES, 'utf8')) as Record<string, string>)[String(cut)] : undefined;
  if (summary !== undefined) await ds.query(`UPDATE campaigns SET summary = $2 WHERE id = $1`, [CAMPAIGN, summary]);
  else console.warn(`no summary for the cut ${cut} in ${SUMMARIES}: the live one from the end of play stays`);
  if (set.goals) {
    const [{ goals }] = await ds.query(`SELECT goals FROM campaigns WHERE id = $1`, [CAMPAIGN]);
    const then = (goals as { id: number; done: boolean; doneAt: string | null }[]).filter((g) => set.goals!.includes(g.id)).map((g) => (g.doneAt && new Date(g.doneAt) >= new Date(at) ? { ...g, done: false, doneAt: null, lost: undefined } : g));
    await ds.query(`UPDATE campaigns SET goals = $2::jsonb WHERE id = $1`, [CAMPAIGN, JSON.stringify(then)]);
  }
  await ds.query(
    `UPDATE characters SET sheet = jsonb_set(jsonb_set(jsonb_set(sheet, '{coins}', $2::jsonb), '{equipment}', $3::jsonb), '{states}', $4::jsonb) WHERE id IN (SELECT character_id FROM seats WHERE campaign_id = $1 AND seat_no = 1)`,
    [CAMPAIGN, JSON.stringify(set.coins), JSON.stringify(set.items), JSON.stringify(set.states ?? {})],
  );
  for (const [npc, bio] of lives) await ds.query(`INSERT INTO npc_states (campaign_id, npc_id, attitude, bonds, met, bio) VALUES ($1, $2, 0, '{}', false, $3::jsonb) ON CONFLICT (campaign_id, npc_id) DO UPDATE SET bio = COALESCE(npc_states.bio, EXCLUDED.bio)`, [CAMPAIGN, npc, JSON.stringify(bio)]);
  if (!(await ds.query(`SELECT 1 FROM seats s JOIN characters c ON c.id = s.character_id WHERE s.campaign_id = $1 AND s.seat_no = 1`, [CAMPAIGN])).length) throw new Error(`the hero is missing after the restore to ${cut}`);
}

/** One player's turn and what came of it. */
export interface Played {
  said: string;
  lines: { speaker: string; text: string }[];
  coins: [number, number];
  items: [string[], string[]];
  /** What became of the things in the pack, after the turn. */
  states: Record<string, string>;
  clock: [number, number];
  log: string[];
  /** Dice rolled in the turn (check events) and whether a fight is on after it. */
  checks: number;
  fight: boolean;
}

export interface Harness {
  app: INestApplication;
  ds: DataSource;
  /** Says a line for seat 1 and waits for the turn to finish. */
  say: (said: string) => Promise<Played>;
  /** Waits until the work a turn leaves running (the story folded, item descriptions, portraits) stops writing to the campaign: the next replay would write into the restored copy otherwise. */
  settle: () => Promise<void>;
  campaign: () => Promise<{ goals: string; extras: { id: string; name: string; role: string; aliases: string[] }[] }>;
}

export async function startHarness(): Promise<Harness> {
  // The editor's jest watch runs the specs on every save and empties mythkeeper_test under a replay (the hero gone mid-turn, 16.12.2026): the harnesses keep a database of their own (mythkeeper_bot2 and so on for a second run beside the first, as each replay empties its database).
  if (!/\/mythkeeper_bot\d*$/.test(process.env.DATABASE_URL ?? '')) throw new Error('run with TEST_DATABASE_URL=postgres://mythkeeper:mythkeeper@127.0.0.1:5480/mythkeeper_bot (CREATE DATABASE mythkeeper_bot once): the jest watch of the editor empties mythkeeper_test');
  const logged: string[] = [];
  const mod = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(VoiceClient)
    .useValue(new FakeVoice())
    .overrideProvider(ImagesService)
    .useValue(new FakeImages())
    .overrideProvider(Broadcaster)
    .useValue(new RecordingBroadcaster())
    .compile();
  const app = mod.createNestApplication();
  const keep = (level: string) => (message: unknown, context?: string) => logged.push(`${level} [${context ?? ''}] ${String(message)}`);
  const logger: LoggerService = { log: keep('LOG'), warn: keep('WARN'), error: keep('ERROR'), debug: () => undefined, verbose: () => undefined };
  app.useLogger(logger);
  await app.init();
  const session = app.get(SessionService);
  const ds = app.get(DataSource);
  const idle = async () => {
    for (let i = 0; i < 3600; i++) {
      await new Promise((r) => setTimeout(r, 250));
      if (!session.isBusy(CAMPAIGN)) return;
    }
    throw new Error('campaign queue never went idle');
  };
  const settle = async () => {
    let last = '';
    let still = 0;
    for (let i = 0; i < 40 && still < 3; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      const [now] = await ds.query(`SELECT (SELECT count(*) FROM game_events) || ':' || (SELECT count(*) FROM transcript_entries) || ':' || (SELECT max(updated_at) FROM campaigns) || ':' || (SELECT max(updated_at) FROM characters) AS v`);
      still = now.v === last ? still + 1 : 0;
      last = now.v;
    }
  };
  const hero = async () => (await ds.query(`SELECT c.sheet FROM characters c JOIN seats s ON s.character_id = c.id WHERE s.campaign_id = $1 AND s.seat_no = 1`, [CAMPAIGN]))[0]?.sheet as { coins: number; equipment: string[]; states?: Record<string, string> } | undefined;
  const clock = async () => Number((await ds.query(`SELECT clock FROM campaigns WHERE id = $1`, [CAMPAIGN]))[0]?.clock ?? 0);
  const say = async (said: string): Promise<Played> => {
    const before = await hero();
    if (!before) throw new Error('the hero is gone: something else wrote to the harness database');
    const t0 = await clock();
    const [{ max }] = await ds.query(`SELECT coalesce(max(id), 0) AS max FROM transcript_entries`);
    const [{ events }] = await ds.query(`SELECT coalesce(max(id), 0) AS events FROM game_events`);
    const from = logged.length;
    await request(app.getHttpServer()).post(`/api/campaigns/${CAMPAIGN}/seats/1/say`).send({ text: said }).expect(201);
    await idle();
    const lines = (await ds.query(`SELECT speaker, text FROM transcript_entries WHERE campaign_id = $1 AND id > $2 AND speaker NOT LIKE 'seat:%' ORDER BY id`, [CAMPAIGN, max])) as Played['lines'];
    const after = (await hero()) ?? before;
    const [{ checks }] = await ds.query(`SELECT count(*)::int AS checks FROM game_events WHERE campaign_id = $1 AND id > $2 AND type = 'check'`, [CAMPAIGN, events]);
    const [{ fight }] = await ds.query(`SELECT encounter IS NOT NULL AS fight FROM campaigns WHERE id = $1`, [CAMPAIGN]);
    return { said, lines, checks, fight, coins: [before.coins, after.coins], items: [before.equipment, after.equipment], states: after.states ?? {}, clock: [t0, await clock()], log: logged.slice(from).filter((l) => /TurnService|NarratorService|MechanicsService/.test(l)) };
  };
  const campaign = async () => {
    const [{ goals, extras }] = await ds.query(`SELECT goals::text AS goals, extras FROM campaigns WHERE id = $1`, [CAMPAIGN]);
    return { goals, extras: extras ?? [] };
  };
  return { app, ds, say, settle, campaign };
}

/** A played turn written out for a report: the lines, the purse, the pack and the code's log. */
export function report(t: Played): string {
  const out = [`**Gracz:** ${t.said}\n`, ...t.lines.map((l) => `- ${l.speaker}: ${l.text}`)];
  out.push(`\n${t.checks ? `rzutów: ${t.checks}, ` : ''}${t.fight ? 'walka, ' : ''}portfel ${t.coins[0]} → ${t.coins[1]}, zegar +${t.clock[1] - t.clock[0]} min, ekwipunek: ${t.items[1].join(', ')}${Object.keys(t.states).length ? `, stany: ${Object.entries(t.states).map(([k, v]) => `${k} [${v}]`).join(', ')}` : ''}\n`);
  out.push('```\n' + t.log.map((l) => l.slice(0, 400)).join('\n') + '\n```\n');
  return out.join('\n');
}
