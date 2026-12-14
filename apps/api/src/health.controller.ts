import { Controller, Get } from '@nestjs/common';
import { config } from './config';
import { VoiceClient } from './voice/voice.client';

@Controller('api/health')
export class HealthController {
  constructor(private readonly voice: VoiceClient) {}

  @Get()
  async health() {
    const ollama = await fetch(`${config.ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(2000) })
      .then((r) => r.ok)
      .catch(() => false);
    return { ok: true, voice: await this.voice.healthy(), ollama, model: config.llmModel, publicOrigin: config.publicOrigin };
  }
}
