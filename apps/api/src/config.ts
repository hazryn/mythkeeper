import { config as loadEnv } from 'dotenv';
import { networkInterfaces } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

export const REPO_ROOT = resolve(__dirname, '..', '..', '..');
loadEnv({ path: join(REPO_ROOT, '.env'), quiet: true });

function path(value: string | undefined, fallback: string): string {
  const v = value || fallback;
  return isAbsolute(v) ? v : join(REPO_ROOT, v);
}

function lanIp(): string {
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal && /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(a.address) && !a.address.startsWith('172.17.')) return a.address;
    }
  }
  return 'localhost';
}

export const config = {
  port: Number(process.env.API_PORT ?? 5066),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://mythkeeper:mythkeeper@127.0.0.1:5480/mythkeeper',
  voiceUrl: process.env.VOICE_URL ?? 'http://127.0.0.1:5062',
  /** Cloned voices during play need their own GPU (Chatterbox about 4 GB next to the GM model). Off: clones are heard in the voice workshop only, and speakers with a clone talk with their Piper stand-in at the table. */
  liveClones: process.env.LIVE_CLONES === '1',
  ollamaUrl: process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434',
  llmModel: process.env.LLM_MODEL ?? 'gemma4:12b',
  /** The model that reads what the player said into the turn's form (the interpret step): a small fast one gets the dice and the voice going sooner while the GM model tells the story. Unset: the GM model. Its own name, not the old LLM_FAST_MODEL that .env files still carry for a Bielik nobody called (17.12.2026). */
  llmInterpretModel: process.env.LLM_INTERPRET_MODEL || process.env.LLM_MODEL || 'gemma4:12b',
  llmKeepAlive: process.env.LLM_KEEP_ALIVE ?? '30m',
  comfyUrls: (process.env.COMFY_URLS ?? 'http://127.0.0.1:8188').split(',').map((s) => s.trim()).filter(Boolean),
  contentDir: path(process.env.CONTENT_DIR, 'content'),
  /** ComfyUI with Flux Kontext on a GPU of its own (the laptop): the scene picture follows what happens. Unset: the scenes keep their painted backgrounds. */
  comfyEditUrl: process.env.COMFY_EDIT_URL || null,
  storageDir: path(process.env.STORAGE_DIR, 'storage'),
  /** Where every question about a turn's consequences is kept with its answer (logs/scribe/<campaign>.jsonl), to replay a wrong move later; empty turns it off, and tests run without it. */
  scribeLog: process.env.SCRIBE_LOG ?? (process.env.NODE_ENV === 'test' ? '' : path(undefined, 'logs/scribe')),
  publicOrigin: process.env.PUBLIC_ORIGIN || `https://${lanIp()}:5065`,
};
export type AppConfig = typeof config;
