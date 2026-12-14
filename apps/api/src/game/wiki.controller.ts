import { Controller, Get, Param, Query } from '@nestjs/common';
import { WikiService } from './wiki.service';

/** The world wiki for phones and the home screen. With `campaign` it also shows the people and places that table has met. */
@Controller('api/wiki')
export class WikiController {
  constructor(private readonly wiki: WikiService) {}

  @Get(':world')
  index(@Param('world') world: string, @Query('campaign') campaign?: string) {
    return this.wiki.index(world, uuidOrNothing(campaign));
  }

  @Get(':world/:page')
  page(@Param('world') world: string, @Param('page') page: string, @Query('campaign') campaign?: string) {
    return this.wiki.page(world, page, uuidOrNothing(campaign));
  }
}

/** A malformed campaign id just means the public wiki. */
function uuidOrNothing(id?: string): string | undefined {
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id : undefined;
}
