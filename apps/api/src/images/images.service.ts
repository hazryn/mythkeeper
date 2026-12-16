import { Injectable, Logger } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { config } from '../config';
import { GpuGate } from '../llm/gpu-gate';
import { OllamaService } from '../llm/ollama.service';
import { voiceActivity } from '../voice/voice-activity';
import { shutdown } from '../lifecycle';

export class ImageError extends Error {}

/** A scene redraw stopped on ComfyUI because the voices started on the same GPU; it is run again in the next quiet moment. */
export class GaveWay extends ImageError {}

/** How many times a scene redraw gives way to the voices before it is let run to the end anyway. */
const GIVE_WAY = 2;

/** Z-Image Turbo graph (same settings as the local-image tool): 8 steps, about 10 s on an RTX 2080 Ti. */
export function zImageGraph(prompt: string, width: number, height: number, seed: number): Record<string, unknown> {
  return {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'z_image_turbo_int8_convrot.safetensors', weight_dtype: 'default' } },
    '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen_3_4b.safetensors', type: 'lumina2', device: 'default' } },
    '3': { class_type: 'VAELoader', inputs: { vae_name: 'flux_ae.safetensors' } },
    '4': { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['2', 0] } },
    '5': { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['4', 0] } },
    '6': { class_type: 'EmptySD3LatentImage', inputs: { width, height, batch_size: 1 } },
    '7': { class_type: 'ModelSamplingAuraFlow', inputs: { model: ['1', 0], shift: 3 } },
    '8': {
      class_type: 'KSampler',
      inputs: { model: ['7', 0], positive: ['4', 0], negative: ['5', 0], latent_image: ['6', 0], seed, steps: 8, cfg: 1, sampler_name: 'res_multistep', scheduler: 'simple', denoise: 1 },
    },
    '9': { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['3', 0] } },
    '10': { class_type: 'SaveImage', inputs: { images: ['9', 0], filename_prefix: 'mythkeeper/portrait' } },
  };
}

/** Scene pictures are edited at this size: about 50 s with Flux Kontext on the laptop's A5000, half the time of Kontext's own 1.4 MP, and the TV shows them blurred behind the subtitles anyway. */
export const SCENE_SIZE = { width: 1088, height: 608 };

/** Flux Kontext (GGUF) graph: the uploaded picture as the reference, the instruction as the change. 12 steps keep the look of 20 at 60% of the time. */
export function kontextGraph(image: string, instruction: string, seed: number): Record<string, unknown> {
  return {
    '1': { class_type: 'UnetLoaderGGUF', inputs: { unet_name: 'flux1-kontext-dev-Q4_K_S.gguf' } },
    '2': { class_type: 'DualCLIPLoaderGGUF', inputs: { clip_name1: 'clip_l.safetensors', clip_name2: 't5-v1_1-xxl-encoder-Q5_K_M.gguf', type: 'flux' } },
    '3': { class_type: 'VAELoader', inputs: { vae_name: 'flux_ae.safetensors' } },
    '4': { class_type: 'LoadImage', inputs: { image } },
    '5': { class_type: 'ImageScale', inputs: { image: ['4', 0], upscale_method: 'lanczos', width: SCENE_SIZE.width, height: SCENE_SIZE.height, crop: 'center' } },
    '6': { class_type: 'VAEEncode', inputs: { pixels: ['5', 0], vae: ['3', 0] } },
    '7': { class_type: 'CLIPTextEncode', inputs: { text: instruction, clip: ['2', 0] } },
    '8': { class_type: 'ReferenceLatent', inputs: { conditioning: ['7', 0], latent: ['6', 0] } },
    '9': { class_type: 'FluxGuidance', inputs: { conditioning: ['8', 0], guidance: 2.5 } },
    '10': { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['7', 0] } },
    '11': { class_type: 'KSampler', inputs: { model: ['1', 0], positive: ['9', 0], negative: ['10', 0], latent_image: ['6', 0], seed, steps: 12, cfg: 1, sampler_name: 'euler', scheduler: 'simple', denoise: 1 } },
    '12': { class_type: 'VAEDecode', inputs: { samples: ['11', 0], vae: ['3', 0] } },
    '13': { class_type: 'SaveImage', inputs: { images: ['12', 0], filename_prefix: 'mythkeeper/scene' } },
  };
}

/** Renders images on the first reachable ComfyUI. Jobs run one at a time. On a local ComfyUI the job takes the GPU alone: the LLM is unloaded first, because the GM model and Z-Image do not fit in 11 GB together, and warmed up again afterwards. */
@Injectable()
export class ImagesService {
  private readonly log = new Logger(ImagesService.name);
  private chain: Promise<unknown> = Promise.resolve();
  private editChain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly llm: OllamaService,
    private readonly gpu: GpuGate,
  ) {}

  /** Redraws a scene picture with one change, on the ComfyUI with Kontext (config.comfyEditUrl), one job at a time. Never on the GM's own card: that would stop the game for a minute. */
  edit(picture: Buffer, instruction: string): Promise<Buffer> {
    return this.editWith(picture, `${instruction.trim()} Do not change, replace or transform anything already in the picture: every person, animal and object there stays exactly as it is, and anything new is added beside them, small in the scene and seen from a distance, never a close-up or a portrait. Keep the place, the lighting, the camera angle and the painted style exactly the same.`);
  }

  /** Repaints a portrait with what the story changed in the person (fading away, a wound, a hood off), on the same ComfyUI with Kontext: the same face, framing and style. */
  editPortrait(picture: Buffer, instruction: string): Promise<Buffer> {
    return this.editWith(picture, `${instruction.trim()} It is the same person: keep the face, the identity, the head and shoulders framing, the camera angle, the background and the painted style exactly the same; change only what this instruction says.`);
  }

  get canEdit(): boolean {
    return !!config.comfyEditUrl;
  }

  private editWith(picture: Buffer, prompt: string): Promise<Buffer> {
    const host = config.comfyEditUrl;
    if (!host) return Promise.reject(new ImageError('no ComfyUI for scene pictures (COMFY_EDIT_URL)'));
    const job = this.editChain.then(async () => {
      // The painter shares its GPU with the cloned voices: it starts when the GM has finished speaking, and a redraw caught by the next turn stops and starts again later, so the voices never wait for it.
      for (let attempt = 0; ; attempt++) {
        const waited = Date.now();
        // A restart does not wait for a picture: while the table goes on playing, the voices may never fall quiet for it (16.12.2026 a redraw held the restart for two minutes and the turn in play was cut off).
        await voiceActivity.quiet(3000, 180_000, 500, () => shutdown.requested);
        if (shutdown.requested) throw new ImageError('the API is restarting, the scene is not redrawn');
        if (Date.now() - waited > 1000) this.log.log(`scene edit waited ${Math.round((Date.now() - waited) / 1000)}s for the voices to finish`);
        const form = new FormData();
        form.append('image', new Blob([new Uint8Array(picture)]), `mythkeeper-scene-${randomInt(1, 2 ** 31)}.png`);
        form.append('overwrite', 'true');
        const up = await fetch(`${host}/upload/image`, { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) });
        if (!up.ok) throw new ImageError(`upload to ComfyUI failed: ${up.status}`);
        const { name } = (await up.json()) as { name: string };
        const started = Date.now();
        try {
          return await this.run(host, kontextGraph(name, prompt, randomInt(1, 2 ** 31)), attempt < GIVE_WAY ? () => voiceActivity.busy() || shutdown.requested : () => shutdown.requested);
        } catch (e) {
          if (!(e instanceof GaveWay)) throw e;
          this.log.log(`scene edit gave way to the voices after ${Math.round((Date.now() - started) / 1000)}s, it starts again when they are quiet`);
        }
      }
    });
    this.editChain = job.catch(() => undefined);
    return job;
  }

  /** A ComfyUI on another machine is configured: pictures can be painted without taking the GM's card. */
  get hasRemote(): boolean {
    return config.comfyUrls.some((u) => !/127\.0\.0\.1|localhost/.test(u));
  }

  render(prompt: string, width = 832, height = 1040): Promise<Buffer> {
    const job = this.chain.then(() => this.renderNow(prompt, width, height));
    this.chain = job.catch(() => undefined);
    return job;
  }

  private async pickHost(): Promise<string> {
    for (const url of config.comfyUrls) {
      try {
        const r = await fetch(`${url}/system_stats`, { signal: AbortSignal.timeout(2500) });
        if (r.ok) return url;
      } catch {
        /* try the next one */
      }
    }
    throw new ImageError('no ComfyUI is reachable');
  }

  private async renderNow(prompt: string, width: number, height: number): Promise<Buffer> {
    const host = await this.pickHost();
    const local = /127\.0\.0\.1|localhost/.test(host);
    if (!local) return this.renderOn(host, prompt, width, height);
    try {
      return await this.gpu.exclusive(async () => {
        await this.llm.unload();
        try {
          return await this.renderOn(host, prompt, width, height);
        } finally {
          // ComfyUI keeps its models in VRAM after a job; give the memory back before the GM model loads again.
          await fetch(`${host}/free`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ unload_models: true, free_memory: true }) }).catch(() => undefined);
          await new Promise((r) => setTimeout(r, 1500));
        }
      });
    } finally {
      void this.llm.warmup();
    }
  }

  private renderOn(host: string, prompt: string, width: number, height: number): Promise<Buffer> {
    return this.run(host, zImageGraph(prompt, width, height, randomInt(1, 2 ** 31)));
  }

  /** Runs one graph and waits for its picture. With `giveWay`, a job still running when it turns true is taken off ComfyUI (only this one: other jobs on the host go on) and GaveWay is thrown. */
  private async run(host: string, graph: Record<string, unknown>, giveWay?: () => boolean): Promise<Buffer> {
    const t = Date.now();
    const res = await fetch(`${host}/prompt`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: graph, client_id: 'mythkeeper' }),
    });
    const data = (await res.json()) as { prompt_id?: string; error?: unknown };
    if (!data.prompt_id) throw new ImageError(`ComfyUI rejected the job: ${JSON.stringify(data).slice(0, 300)}`);
    const deadline = Date.now() + 240_000;
    for (;;) {
      await new Promise((r) => setTimeout(r, 1000));
      const hist = (await (await fetch(`${host}/history/${data.prompt_id}`)).json()) as Record<string, { outputs?: Record<string, { images?: { filename: string; subfolder: string; type: string }[] }>; status?: { status_str?: string } }>;
      const entry = hist[data.prompt_id];
      if (entry?.status?.status_str === 'error') throw new ImageError('ComfyUI job failed');
      const img = entry?.outputs && Object.values(entry.outputs).flatMap((o) => o.images ?? [])[0];
      if (img) {
        const q = new URLSearchParams({ filename: img.filename, subfolder: img.subfolder, type: img.type });
        const buf = Buffer.from(await (await fetch(`${host}/view?${q}`)).arrayBuffer());
        this.log.log(`image rendered on ${host} in ${((Date.now() - t) / 1000).toFixed(1)}s`);
        return buf;
      }
      if (Date.now() > deadline) throw new ImageError('ComfyUI timeout');
      if (giveWay?.()) {
        await this.drop(host, data.prompt_id);
        throw new GaveWay('the voices started');
      }
    }
  }

  /** Takes one job off a ComfyUI: out of the queue if it waits, interrupted if it runs. */
  private async drop(host: string, promptId: string): Promise<void> {
    const post = (path: string, body: unknown) => fetch(`${host}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) }).catch(() => undefined);
    await post('/queue', { delete: [promptId] });
    await post('/interrupt', { prompt_id: promptId });
  }
}
