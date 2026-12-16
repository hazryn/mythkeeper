import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import type { Purchase, SeatNo } from '@mythkeeper/engine';
import { CampaignsService } from './campaigns.service';
import { SessionService } from './session.service';

const voiceSettingSchema = z.object({ voice: z.string().min(3), speed: z.number().min(0.5).max(2), pitch: z.number().min(-12).max(12), exaggeration: z.number().min(0).max(2) });

function seatNo(n: number): SeatNo {
  if (n !== 1 && n !== 2) throw new BadRequestException('seat must be 1 or 2');
  return n;
}

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  return r.data;
}

const MAX_AUDIO = 8 * 1024 * 1024;

@Controller('api/campaigns')
export class CampaignsController {
  constructor(
    private readonly campaigns: CampaignsService,
    private readonly session: SessionService,
  ) {}

  @Get()
  list() {
    return this.session.summaries();
  }

  @Post()
  create(@Body() body: unknown) {
    const b = parse(z.object({ packId: z.string().min(1), sequelOf: z.string().uuid().optional() }), body);
    return this.campaigns.create(b.packId, b.sequelOf);
  }

  @Get(':id')
  state(@Param('id', ParseUUIDPipe) id: string) {
    return this.session.state(id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.campaigns.remove(id);
  }

  @Get(':id/seats/:n/items/about')
  itemAbout(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Query('name') name: string) {
    if (!name?.trim() || name.length > 120) throw new BadRequestException('name is required');
    return this.session.itemAbout(id, seatNo(n), name);
  }

  @Post(':id/seats/:n/join')
  @HttpCode(204)
  async join(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Body() body: unknown) {
    await this.campaigns.join(id, seatNo(n), parse(z.object({ playerName: z.string().min(1).max(40) }), body).playerName);
  }

  @Post(':id/voices/cast')
  @HttpCode(200)
  async recast(@Param('id', ParseUUIDPipe) id: string) {
    return this.campaigns.recast(id);
  }

  @Put(':id/voices/:speaker')
  @HttpCode(204)
  async voice(@Param('id', ParseUUIDPipe) id: string, @Param('speaker') speaker: string, @Body() body: unknown) {
    await this.campaigns.setVoice(id, speaker, parse(voiceSettingSchema, body));
  }

  @Post(':id/start')
  @HttpCode(204)
  async start(@Param('id', ParseUUIDPipe) id: string) {
    await this.campaigns.start(id);
  }

  /** Multipart with an `audio` file (push to talk) or JSON { text } / { option }. */
  @Post(':id/seats/:n/say')
  @UseInterceptors(FileInterceptor('audio', { limits: { fileSize: MAX_AUDIO } }))
  say(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Body() body: Record<string, unknown>, @UploadedFile() audio?: Express.Multer.File) {
    // Multipart fields arrive as strings: handsFree "1", level "-31.5".
    const input = parse(
      z.object({
        text: z.string().max(1000).optional(),
        option: z.string().max(80).optional(),
        handsFree: z.preprocess((v) => v === true || v === '1' || v === 'true', z.boolean()).optional(),
        // The player asks the GM out of the story (the "Pytanie do MG" switch): no action, no time passing.
        ask: z.preprocess((v) => v === true || v === '1' || v === 'true', z.boolean()).optional(),
        level: z.coerce.number().min(-120).max(0).optional(),
      }),
      body ?? {},
    );
    return this.campaigns.say(id, seatNo(n), { ...input, audio: audio ? { buffer: audio.buffer, mimetype: audio.mimetype } : undefined });
  }

  /** The table takes a hero out of the story for now, or brings them back. */
  @Put(':id/seats/:n/away')
  @HttpCode(204)
  async away(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Body() body: unknown) {
    const { away } = parse(z.object({ away: z.boolean() }), body);
    await this.campaigns.stepOut(id, seatNo(n), away);
  }

  @Post(':id/seats/:n/portrait')
  @HttpCode(204)
  async portrait(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number) {
    await this.campaigns.rerollPortrait(id, seatNo(n));
  }

  @Post(':id/seats/:n/spend')
  @HttpCode(204)
  async spend(@Param('id', ParseUUIDPipe) id: string, @Param('n', ParseIntPipe) n: number, @Body() body: unknown) {
    const p = parse(z.object({ kind: z.enum(['attribute', 'train', 'master', 'spell']), key: z.string().min(1).max(40) }), body ?? {});
    await this.campaigns.spendPoints(id, seatNo(n), p as Purchase);
  }

  @Post(':id/replay')
  @HttpCode(204)
  async replay(@Param('id', ParseUUIDPipe) id: string) {
    await this.campaigns.replay(id);
  }

  @Post(':id/recap')
  @HttpCode(204)
  async recap(@Param('id', ParseUUIDPipe) id: string, @Query('auto') auto?: string) {
    await this.campaigns.recap(id, auto === '1');
  }

  @Post(':id/session/end')
  @HttpCode(204)
  async endSession(@Param('id', ParseUUIDPipe) id: string) {
    await this.campaigns.endSession(id);
  }

  @Post(':id/linger')
  @HttpCode(204)
  async linger(@Param('id', ParseUUIDPipe) id: string) {
    await this.campaigns.linger(id);
  }

  @Post(':id/finale')
  @HttpCode(204)
  async finale(@Param('id', ParseUUIDPipe) id: string) {
    await this.campaigns.finale(id);
  }

  @Post(':id/stop-scene')
  @HttpCode(204)
  async stop(@Param('id', ParseUUIDPipe) id: string, @Body() body: { seatNo?: number }) {
    await this.campaigns.stopScene(id, body?.seatNo === 1 || body?.seatNo === 2 ? body.seatNo : null);
  }
}
