import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpException, Param, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import { config } from '../config';
import { GpuGate } from '../llm/gpu-gate';
import { OllamaService } from '../llm/ollama.service';
import { VoiceClient, VoiceError } from '../voice/voice.client';

const previewSchema = z.object({
  text: z.string().min(1).max(400),
  voice: z.string().min(3),
  speed: z.number().min(0.5).max(2).default(1),
  pitch: z.number().min(-12).max(12).default(0),
  exaggeration: z.number().min(0).max(2).default(0.5),
});

function rethrow(e: unknown): never {
  if (e instanceof VoiceError) throw new HttpException(e.message, e.status >= 400 && e.status < 600 ? e.status : 502);
  throw e;
}

@Controller('api/voices')
export class VoicesController {
  constructor(
    private readonly voice: VoiceClient,
    private readonly llm: OllamaService,
    private readonly gpu: GpuGate,
  ) {}

  @Get()
  list() {
    return this.voice.list().catch(rethrow);
  }

  @Post()
  @UseInterceptors(FileInterceptor('audio', { limits: { fileSize: 12 * 1024 * 1024 } }))
  add(@Body() body: { name?: string }, @UploadedFile() audio?: Express.Multer.File) {
    if (!audio) throw new BadRequestException('Brak nagrania.');
    const name = (body?.name ?? '').trim();
    if (!name) throw new BadRequestException('Podaj nazwę głosu.');
    return this.voice.addClone(name, audio.buffer, audio.mimetype).catch(rethrow);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string) {
    await this.voice.remove(id).catch(rethrow);
  }

  @Post('preview')
  @HttpCode(200)
  async preview(@Body() body: unknown, @Res() res: Response) {
    const r = previewSchema.safeParse(body);
    if (!r.success) throw new BadRequestException(r.error.issues[0]?.message);
    const { wav } = r.data.voice.startsWith('clone:') ? await this.previewClone(r.data).catch(rethrow) : await this.voice.speak(r.data.text, r.data).catch(rethrow);
    res.setHeader('content-type', 'audio/wav');
    res.send(wav);
  }

  /** A clone and the GM model do not fit on one GPU together, so a preview takes the GPU alone: unload the GM, speak, free the clone model, warm the GM up again. With clones on a second GPU there is nothing to make room for. */
  private async previewClone(p: z.infer<typeof previewSchema>) {
    if (config.liveClones) return this.voice.speak(p.text, p);
    try {
      return await this.gpu.exclusive(async () => {
        await this.llm.unload();
        try {
          return await this.voice.speak(p.text, p);
        } finally {
          await this.voice.unloadClones();
        }
      });
    } finally {
      void this.llm.warmup();
    }
  }
}
