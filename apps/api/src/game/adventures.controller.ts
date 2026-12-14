import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { AdventuresService } from './adventures.service';

const startSchema = z.object({
  world: z.string().regex(/^[a-z0-9-]+$/).optional(),
  /** A place of the great map, or null for "Zaskocz mnie". */
  place: z.string().regex(/^[a-z0-9-]+$/).nullable(),
  idea: z.string().trim().max(300).optional(),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  return r.data;
}

/** "Nowa przygoda": the GM writes a campaign pack from the world wiki; the TV starts it, watches it and may delete what the GM wrote. */
@Controller('api/adventures')
export class AdventuresController {
  constructor(private readonly adventures: AdventuresService) {}

  @Get('options')
  options(@Query('world') world?: string) {
    return this.adventures.options(world || undefined);
  }

  @Get('job')
  job() {
    return { job: this.adventures.current() };
  }

  @Post()
  @HttpCode(202)
  start(@Body() body: unknown) {
    return this.adventures.start(parse(startSchema, body ?? {}));
  }

  @Delete(':packId')
  @HttpCode(204)
  async remove(@Param('packId') packId: string) {
    if (!/^[a-z0-9-]+$/.test(packId)) throw new BadRequestException('bad pack id');
    await this.adventures.remove(packId);
  }
}
