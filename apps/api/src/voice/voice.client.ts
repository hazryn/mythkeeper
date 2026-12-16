import { Injectable, Logger } from '@nestjs/common';
import { voiceActivity } from './voice-activity';
import { spokenNumbers, type VoiceColor, type VoiceSetting } from '@mythkeeper/engine';
import { config } from '../config';

export class VoiceError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

export interface VoiceInfo {
  id: string;
  kind: 'piper' | 'clone' | 'library';
  name: string;
  deletable: boolean;
  /** Library voices only: who speaks, for casting. */
  gender?: 'female' | 'male' | null;
  register?: 'low' | 'mid' | 'high' | null;
}

/** A world's pages are embedded on the first call (a few seconds), later calls take a fraction of a second: the turn does not wait longer than this. */
const WIKI_MATCH_TIMEOUT_MS = 2_500;

/** HTTP client of services/voice. */
@Injectable()
export class VoiceClient {
  private readonly log = new Logger(VoiceClient.name);

  private async call(path: string, init: RequestInit, timeoutMs = 120_000): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(`${config.voiceUrl}${path}`, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      throw new VoiceError(`voice service unreachable: ${(e as Error).message}`, 503);
    }
    if (!res.ok) {
      let detail = await res.text();
      try {
        detail = (JSON.parse(detail) as { detail?: string }).detail ?? detail;
      } catch {
        /* plain text */
      }
      throw new VoiceError(String(detail).slice(0, 300), res.status);
    }
    return res;
  }

  /** `audioSeconds` is the whole recording's length, silence included. */
  async transcribe(audio: Buffer, mime: string, hint: string): Promise<{ text: string; ms: number; audioSeconds?: number }> {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(audio)], { type: mime || 'audio/webm' }), 'speech');
    form.append('hint', hint);
    const res = await this.call('/stt', { method: 'POST', body: form });
    return (await res.json()) as { text: string; ms: number; audioSeconds?: number };
  }

  /** Speaks a line. `fallback` is a Piper voice, with its own style, used when a clone cannot be synthesized (no VRAM next to the GM model, the clone server is off); the result says whether it was used. */
  /** `color` lays a people's sound over the line (the Durn's stone hall, the Veyr's second voice); the voice service ignores one it does not know. */
  /** Numbers go out as words ("31-17" as "trzydzieści jeden siedemnaście"): the voices read digits badly, while the subtitles keep them. */
  async speak(text: string, v: VoiceSetting, fallback?: VoiceSetting, color?: VoiceColor): Promise<{ wav: Buffer; fellBack: boolean }> {
    return voiceActivity.speaking(async () => {
      const res = await this.call('/tts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: spokenNumbers(text), voice: v.voice, speed: v.speed, pitch: v.pitch, exaggeration: v.exaggeration, fallback: fallback?.voice, fallback_speed: fallback?.speed, fallback_pitch: fallback?.pitch, color }),
      });
      const fellBack = res.headers.get('x-voice-fallback') === '1';
      if (fellBack) this.log.warn(`clone ${v.voice} could not be made (no room on the GPU or the clone server is off), spoke with ${fallback?.voice}`);
      return { wav: Buffer.from(await res.arrayBuffer()), fellBack };
    });
  }

  /** The wiki pages the lines are about by meaning (the voice service's Polish embeddings and reranker), the newest line first. Best effort: an empty list when the service or its models are not there, or answer too slowly for a turn. */
  async wikiMatch(pages: { id: string; text: string }[], lines: string[], limit: number): Promise<{ id: string; score: number }[]> {
    if (!pages.length || !lines.length) return [];
    try {
      const res = await this.call('/wiki/match', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pages, lines, limit }) }, WIKI_MATCH_TIMEOUT_MS);
      return ((await res.json()) as { pages: { id: string; score: number }[] }).pages;
    } catch (e) {
      this.log.warn(`wiki match skipped: ${(e as Error).message}`);
      return [];
    }
  }

  /** Has the voice service embed a world's pages now, so the first turn does not wait for it. Best effort. */
  async wikiPrepare(pages: { id: string; text: string }[]): Promise<void> {
    await this.call('/wiki/match', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pages, lines: [], limit: 1 }) }, 120_000).catch((e: Error) => this.log.warn(`wiki pages not prepared: ${e.message}`));
  }

  /** Frees the clone model's VRAM, so the GM model can load again. */
  async unloadClones(): Promise<void> {
    await this.call('/clones/unload', { method: 'POST' }, 30_000).catch((e: Error) => this.log.warn(`clone unload failed: ${e.message}`));
  }

  async list(): Promise<VoiceInfo[]> {
    const res = await this.call('/voices', { method: 'GET' }, 10_000);
    return ((await res.json()) as { voices: VoiceInfo[] }).voices;
  }

  async addClone(name: string, audio: Buffer, mime: string): Promise<VoiceInfo & { seconds: number }> {
    const form = new FormData();
    form.append('name', name);
    form.append('file', new Blob([new Uint8Array(audio)], { type: mime || 'audio/webm' }), 'sample');
    const res = await this.call('/voices', { method: 'POST', body: form });
    return (await res.json()) as VoiceInfo & { seconds: number };
  }

  /** A clone from several recordings joined, oldest first: a player's short phone recordings add up to a usable reference. */
  async addCloneFrom(name: string, parts: { audio: Buffer; mime: string }[]): Promise<VoiceInfo & { seconds: number }> {
    const form = new FormData();
    form.append('name', name);
    parts.forEach((p, i) => form.append('file', new Blob([new Uint8Array(p.audio)], { type: p.mime || 'audio/webm' }), `sample-${i}`));
    const res = await this.call('/voices', { method: 'POST', body: form });
    return (await res.json()) as VoiceInfo & { seconds: number };
  }

  async remove(id: string): Promise<void> {
    await this.call(`/voices/${encodeURIComponent(id)}`, { method: 'DELETE' }, 10_000);
  }

  async healthy(): Promise<boolean> {
    try {
      await this.call('/health', { method: 'GET' }, 3000);
      return true;
    } catch (e) {
      this.log.warn((e as Error).message);
      return false;
    }
  }
}
