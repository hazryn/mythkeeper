import { Controller, Get, Param } from '@nestjs/common';
import { ContentService } from './content.service';

@Controller('api/content')
export class ContentController {
  constructor(private readonly content: ContentService) {}

  @Get('campaigns')
  campaigns() {
    return this.content.packs();
  }

  @Get('worlds')
  worlds() {
    return this.content.worlds();
  }

  @Get('rulesets/:id')
  ruleset(@Param('id') id: string) {
    const r = this.content.ruleset(id);
    const dir = this.content.rulesetDir(id);
    return { ...r, archetypes: r.archetypes.map((a) => ({ ...a, art: this.content.assetUrl(dir, a.art) })) };
  }
}
