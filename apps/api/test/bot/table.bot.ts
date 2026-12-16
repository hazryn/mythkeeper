// A bot table: two seats play a real session with the real local model (Ollama), on the test database, with fake voices, pictures and screens. Every request to the model is saved with its answer, so other models can later be tried on exactly the prompts the game builds (scripts/models/replay.mts).
// Run (Ollama up, nobody playing, about 15–25 min): cd apps/api && BOT_PACK=zamiec-pod-zdechlym-koniem BOT_TURNS=12 npx jest --testMatch '**/test/bot/*.bot.ts' --testTimeout 7200000
// Writes logs/models/capture-<pack>-<time>.jsonl (git-ignored).
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import * as engine from '@mythkeeper/engine';
import type { CampaignState } from '@mythkeeper/engine';
import type { z } from 'zod';
import { AppModule } from '../../src/app.module';
import { Broadcaster } from '../../src/game/broadcaster.service';
import { SessionService } from '../../src/game/session.service';
import { ImagesService } from '../../src/images/images.service';
import { OllamaService, type ChatMessage, type ChatOptions } from '../../src/llm/ollama.service';
import { VoiceClient } from '../../src/voice/voice.client';
import { FakeImages, FakeVoice, RecordingBroadcaster } from '../fakes';

const ROOT = join(__dirname, '..', '..', '..', '..');
const PACK = process.env.BOT_PACK ?? 'zamiec-pod-zdechlym-koniem';
const TURNS = Number(process.env.BOT_TURNS ?? 12);
const OUT = join(ROOT, 'logs', 'models', `capture-${PACK}-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);

/** Things players say that no suggestion covers: questions, odd ideas, jokes, a fight. Mixed in between the table's own suggestions. */
const FREE = [
  'Rozglądam się uważnie i szukam czegoś, co tu nie pasuje.',
  'Pytam najbliższą osobę, co tu się właściwie stało, i patrzę jej w oczy, czy nie kłamie.',
  'Częstuję wszystkich resztką suszonego mięsa i próbuję rozładować atmosferę jakimś żartem.',
  'Mówię towarzyszowi szeptem, że coś mi tu śmierdzi i żeby miał oczy dookoła głowy.',
  'Próbuję przekonać ich, że jesteśmy po ich stronie i chcemy tylko pomóc.',
  'Dobywam broni i rzucam się na najbliższego wroga.',
  'Co wiemy o tym miejscu? Kto tu rządzi?',
  'Sprawdzam, czy da się stąd wymknąć tylnym wyjściem, zanim zrobi się gorąco.',
];

function schemaName(schema: unknown): string {
  for (const [name, value] of Object.entries(engine)) if (value === schema) return name;
  return 'unknown';
}

describe('bot table (real model, capture)', () => {
  let app: INestApplication;
  let session: SessionService;
  let id: string;
  let seq = 0;
  const http = () => request(app.getHttpServer());
  const state = async (): Promise<CampaignState> => (await http().get(`/api/campaigns/${id}`).expect(200)).body as CampaignState;
  const idle = async () => {
    for (let i = 0; i < 3600; i++) {
      await new Promise((r) => setTimeout(r, 250));
      if (!session.isBusy(id)) return;
    }
    throw new Error('campaign queue never went idle');
  };
  const say = async (seat: number, body: Record<string, string>) => {
    await http().post(`/api/campaigns/${id}/seats/${seat}/say`).send(body).expect(201);
    await idle();
  };
  const record = (entry: Record<string, unknown>) => appendFileSync(OUT, JSON.stringify({ seq: seq++, at: new Date().toISOString(), ...entry }) + '\n');

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'logs', 'models'), { recursive: true });
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(VoiceClient)
      .useValue(new FakeVoice())
      .overrideProvider(ImagesService)
      .useValue(new FakeImages())
      .overrideProvider(Broadcaster)
      .useValue(new RecordingBroadcaster())
      .compile();
    app = mod.createNestApplication();
    await app.init();
    session = app.get(SessionService);
    // Every call to the model is written down with its answer and timing.
    const llm = app.get(OllamaService);
    const stream = llm.stream.bind(llm);
    const json = llm.json.bind(llm);
    llm.stream = async function* (messages: ChatMessage[], opts: ChatOptions = {}) {
      const t = Date.now();
      let out = '';
      for await (const chunk of stream(messages, opts)) {
        out += chunk;
        yield chunk;
      }
      record({ kind: 'stream', messages, temperature: opts.temperature, maxTokens: opts.maxTokens, output: out, ms: Date.now() - t });
    };
    llm.json = async <T>(schema: z.ZodType<T>, messages: ChatMessage[], opts: ChatOptions = {}) => {
      const t = Date.now();
      try {
        const out = await json(schema, messages, opts);
        record({ kind: 'json', schema: schemaName(schema), messages, temperature: opts.temperature, maxTokens: opts.maxTokens, output: out, ms: Date.now() - t });
        return out;
      } catch (e) {
        record({ kind: 'json', schema: schemaName(schema), messages, temperature: opts.temperature, maxTokens: opts.maxTokens, error: String(e), ms: Date.now() - t });
        throw e;
      }
    };
    await app.get(DataSource).query('TRUNCATE campaigns, seats, characters, transcript_entries, game_events, journal_entries, npc_states, world_places CASCADE');
  });

  afterAll(async () => {
    await app?.close();
  });

  it('plays a session', async () => {
    id = (await http().post('/api/campaigns').send({ packId: PACK }).expect(201)).body.id;
    await http().post(`/api/campaigns/${id}/seats/1/join`).send({ playerName: 'Borys' }).expect(204);
    await http().post(`/api/campaigns/${id}/seats/2/join`).send({ playerName: 'Jagna' }).expect(204);
    await http().post(`/api/campaigns/${id}/start`).expect(204);
    await idle();

    if (process.env.BOT_DEBUG) console.error(JSON.stringify((await state()).seats.map((x) => ({ seat: x.seatNo, creator: x.creator ? { stage: x.creator.stage, ready: x.creator.ready, options: x.creator.options?.map((o) => o.id) } : null }))));
    // The creator: surprises all the way, then yes and ready.
    for (const seat of [1, 2]) {
      for (let step = 0; step < 20; step++) {
        const c = (await state()).seats[seat - 1].creator;
        // `ready` means something only for a finished hero.
        if (!c || (c.stage === 'done' && c.ready)) break;
        const ids = c.options.map((o) => o.id);
        const pick = c.stage === 'done' ? 'ready' : ids.includes('yes') ? 'yes' : ids.includes('surprise') ? 'surprise' : ids[0];
        if (process.env.BOT_DEBUG) console.error(`seat ${seat} stage ${c.stage} options ${ids.join(',')} -> ${pick} | ${c.say?.slice(0, 80)}`);
        await say(seat, { option: pick });
      }
    }
    let s = await state();
    expect(s.phase).toBe('bond');
    await say(1, { text: 'Kiedyś wyciągnęliśmy się nawzajem z zawalonej kopalni i od tamtej pory jedno nie zostawia drugiego.' });
    s = await state();
    expect(s.phase).toBe('playing');

    for (let turn = 0; turn < TURNS; turn++) {
      const seat = (turn % 2) + 1;
      s = await state();
      if (s.phase !== 'playing') break;
      const offered = s.suggestions?.[String(seat)] ?? [];
      const text = turn % 3 === 2 || !offered.length ? FREE[turn % FREE.length] : offered[turn % offered.length];
      record({ kind: 'bot', seat, said: text });
      await say(seat, { text });
    }
  });
});
