import { Injectable, Logger } from '@nestjs/common';
import { GpuGate } from './gpu-gate';
import { extractJson, toJsonSchema } from '@mythkeeper/engine';
import type { z } from 'zod';
import { config } from '../config';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  /** Told when a streamed answer ends; `cut` when it stopped at maxTokens, mid-sentence. */
  onEnd?: (info: { cut: boolean }) => void;
  signal?: AbortSignal;
}

export class LlmError extends Error {}

/** Must be identical in every request (warm-up included, scripts/ledger/eval.mts too), otherwise Ollama reloads the model. 16384 still fits wholly on the 2080 Ti (10.4 of 11 GB, checked 15.12.2026): at 12288 a long adventure's GM prompt (12.1k tokens) left the narrator room for one sentence. */
const NUM_CTX = 16384;
/** Room an answer needs: a prompt closer to the window than this is logged as a warning. */
const ANSWER_ROOM = 2000;

/** The only place that talks to Ollama. Everything else depends on this class, so tests replace it with a fake. */
interface OllamaChunk {
  message?: { content?: string };
  error?: string;
  done?: boolean;
  done_reason?: string;
  prompt_eval_count?: number;
  prompt_eval_duration?: number;
  eval_count?: number;
  eval_duration?: number;
  load_duration?: number;
  total_duration?: number;
}

@Injectable()
export class OllamaService {
  private readonly log = new Logger(OllamaService.name);

  constructor(private readonly gpu: GpuGate) {}

  private body(messages: ChatMessage[], opts: ChatOptions, extra: Record<string, unknown>) {
    return {
      model: opts.model ?? config.llmModel,
      messages,
      think: false,
      keep_alive: config.llmKeepAlive,
      options: { temperature: opts.temperature ?? 0.8, num_predict: opts.maxTokens ?? 500, num_ctx: NUM_CTX },
      ...extra,
    };
  }

  private async post(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
    const res = await fetch(`${config.ollamaUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
    if (!res.ok) throw new LlmError(`ollama ${path} ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return res;
  }

  /** Streams assistant text chunks. */
  async *stream(messages: ChatMessage[], opts: ChatOptions = {}): AsyncGenerator<string> {
    const release = await this.gpu.lease();
    try {
      yield* this.streamNow(messages, opts);
    } finally {
      release();
    }
  }

  private async *streamNow(messages: ChatMessage[], opts: ChatOptions): AsyncGenerator<string> {
    const res = await this.post('/api/chat', this.body(messages, opts, { stream: true }), opts.signal);
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const msg = JSON.parse(line) as OllamaChunk;
          if (msg.error) throw new LlmError(msg.error);
          if (msg.message?.content) yield msg.message.content;
          if (msg.done) {
            this.stats('stream', msg);
            opts.onEnd?.({ cut: msg.done_reason === 'length' });
          }
        }
      }
    } finally {
      // A reader that stops early (the narrator cut a long answer short) closes the connection, so the model stops writing instead of holding the GPU for words nobody reads.
      await reader.cancel().catch(() => undefined);
    }
  }

  async complete(messages: ChatMessage[], opts: ChatOptions = {}): Promise<string> {
    let out = '';
    for await (const chunk of this.stream(messages, opts)) out += chunk;
    return out;
  }

  /** Structured output: Ollama constrains generation to the JSON schema, zod validates, one retry with the validation error. */
  json<T>(schema: z.ZodType<T>, messages: ChatMessage[], opts: ChatOptions = {}): Promise<T> {
    return this.gpu.shared(() => this.jsonNow(schema, messages, opts));
  }

  private async jsonNow<T>(schema: z.ZodType<T>, messages: ChatMessage[], opts: ChatOptions): Promise<T> {
    const format = toJsonSchema(schema);
    let lastError = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      const msgs = attempt === 0 ? messages : [...messages, { role: 'user' as const, content: `Poprzednia odpowiedź była niepoprawna (${lastError}). Zwróć wyłącznie poprawny JSON zgodny ze schematem.` }];
      const res = await this.post('/api/chat', this.body(msgs, { temperature: 0.3, ...opts }, { stream: false, format }), opts.signal);
      const data = (await res.json()) as OllamaChunk;
      this.stats('json', data);
      const parsed = schema.safeParse(extractJson(data.message?.content ?? ''));
      if (parsed.success) return parsed.data;
      lastError = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      this.log.warn(`invalid structured output (attempt ${attempt + 1}, ${data.done_reason ?? '?'}): ${lastError}; ends with: ${(data.message?.content ?? '').slice(-160).replace(/\s+/g, ' ')}`);
    }
    throw new LlmError(`model did not return valid JSON: ${lastError}`);
  }

  /** Prompt size and where the time went, for tuning latency: prefill (prompt_eval) is what a reused prefix saves. */
  private stats(kind: string, m: OllamaChunk) {
    const s = (ns?: number) => `${((ns ?? 0) / 1e9).toFixed(2)}s`;
    this.log.log(`${kind}: prompt ${m.prompt_eval_count ?? 0} tok in ${s(m.prompt_eval_duration)}, output ${m.eval_count ?? 0} tok in ${s(m.eval_duration)}, load ${s(m.load_duration)}, total ${s(m.total_duration)}`);
    const used = (m.prompt_eval_count ?? 0) + (m.eval_count ?? 0);
    // An answer cut by the window looks like one cut at maxTokens, only far shorter: the narrator said one sentence and fell silent.
    if (used >= NUM_CTX - 8) this.log.warn(`${kind}: the context window (${NUM_CTX}) filled up, the answer was cut by the window, not by maxTokens`);
    else if ((m.prompt_eval_count ?? 0) > NUM_CTX - ANSWER_ROOM) this.log.warn(`${kind}: prompt ${m.prompt_eval_count} tok leaves less than ${ANSWER_ROOM} for the answer (window ${NUM_CTX})`);
  }

  /** Reads each system prompt and writes one token, so Ollama saves a checkpoint near its end: a later prompt that starts the same way resumes from there instead of reading everything again (see contextLayers). Stops quietly when the signal fires: the next turn needs the GPU more. */
  async prime(systems: string[], signal?: AbortSignal): Promise<void> {
    for (const system of systems) {
      if (signal?.aborted) return;
      try {
        await this.gpu.shared(async () => {
          const res = await this.post('/api/chat', this.body([{ role: 'system', content: system }, { role: 'user', content: '.' }], { temperature: 0, maxTokens: 1 }, { stream: false }), signal);
          this.stats('prime', (await res.json()) as OllamaChunk);
        });
      } catch (e) {
        if ((e as Error).name !== 'AbortError') this.log.warn(`prime failed: ${(e as Error).message}`);
        return;
      }
    }
  }

  /** Frees VRAM before an image job on the same GPU. Call it only while holding the exclusive GPU lease. */
  async unload(model = config.llmModel): Promise<void> {
    try {
      await this.post('/api/generate', { model, keep_alive: 0 });
    } catch (e) {
      this.log.warn(`unload failed: ${(e as Error).message}`);
    }
  }

  /** Loads the model in the background so the first narration is fast. */
  async warmup(model = config.llmModel): Promise<void> {
    try {
      await this.gpu.shared(() => this.post('/api/generate', { model, prompt: '', keep_alive: config.llmKeepAlive, options: { num_ctx: NUM_CTX } }));
    } catch (e) {
      this.log.warn(`warmup failed: ${(e as Error).message}`);
    }
  }
}
