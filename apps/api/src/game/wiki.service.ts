import { Injectable, NotFoundException } from '@nestjs/common';
import { parseWiki, playerText, wikiLinks, type LoadedWorld, type LoreEntry, type WikiIndex, type WikiInline, type WikiPageSummary, type WikiPageView } from '@mythkeeper/engine';
import { ContentService } from '../content/content.service';
import { SessionService } from './session.service';
import { firstWords } from './wiki-gm';

/** A page as the wiki serves it: a lore page, or one made from a story's person or place the heroes have met. */
interface Page {
  id: string;
  title: string;
  kind: WikiPageSummary['kind'];
  summary: string;
  image: string | null;
  /** What the players may read. */
  body: string;
}

/**
 * The world wiki. Players read the world's public lore and, inside a story, the people and places their heroes have met (by the names the heroes know). The Game Master's pages and the `:::gm` secrets of the others stay with the AI (see wiki-gm.ts).
 */
@Injectable()
export class WikiService {
  constructor(
    private readonly content: ContentService,
    private readonly session: SessionService,
  ) {}

  async index(worldId: string, campaignId?: string): Promise<WikiIndex> {
    const world = this.content.world(worldId);
    const pages = await this.visible(world, campaignId);
    // The map as this reader knows it: one table's fog from its phone, every story of the world from the home screen.
    const map = campaignId ? await this.campaignMap(world, campaignId) : await this.session.worldMapOfAll(world);
    return { world: { id: world.world.id, title: world.world.title, summary: world.world.summary }, pages: pages.map(({ body: _, ...p }) => p), map };
  }

  async page(worldId: string, pageId: string, campaignId?: string): Promise<WikiPageView> {
    const world = this.content.world(worldId);
    const pages = await this.visible(world, campaignId);
    const page = pages.find((p) => p.id === pageId);
    if (!page) throw new NotFoundException('Tej strony nie ma w wiki albo jeszcze jej nie odkryliście.');
    const byId = new Map(pages.map((p) => [p.id, p]));
    // A link to a page the players may not see (a GM page, someone not met yet) reads as plain words.
    const visibleLink = (i: WikiInline): WikiInline => (i.t === 'link' && !byId.has(i.page) ? { t: 'text', text: i.text } : i);
    const blocks = parseWiki(page.body, (id) => byId.get(id)?.title).map((b) =>
      b.t === 'paragraph' || b.t === 'quote' ? { ...b, inlines: b.inlines.map(visibleLink) } : b.t === 'list' ? { ...b, items: b.items.map((it) => it.map(visibleLink)) } : b,
    );
    const linkedFrom = pages.filter((p) => p.id !== page.id && wikiLinks(p.body).includes(page.id)).map((p) => ({ id: p.id, title: p.title }));
    const { body: _, ...summary } = page;
    return { ...summary, blocks, linkedFrom };
  }

  private async campaignMap(world: LoadedWorld, campaignId: string) {
    const l = await this.session.load(campaignId);
    return l.bundle.world.world.id === world.world.id ? this.session.worldMapView(l) : this.session.worldMapOfAll(world);
  }

  private async visible(world: LoadedWorld, campaignId?: string): Promise<Page[]> {
    const lore = world.lore.filter((p) => p.access !== 'gm').map((p) => this.lorePage(world, p));
    if (!campaignId) return lore;
    const l = await this.session.load(campaignId);
    if (l.bundle.world.world.id !== world.world.id) return lore;
    const state = await this.session.state(campaignId);
    const { campaign } = l.bundle;
    const people: Page[] = state.npcs
      .filter((n) => n.met)
      .map((n) => {
        const npc = campaign.npcs.find((x) => x.id === n.id)!;
        return { id: `postac-${n.id}`, title: n.name, kind: 'person', summary: n.role, image: n.portrait, body: `${npc.appearance}\n\n*${campaign.pack.title}*` };
      });
    // A place the heroes have been to, in this story or an earlier one here: its longer story once written, else what it looks like.
    const places: Page[] = await Promise.all(
      (state.map?.places ?? [])
        .filter((p) => p.visited || p.remembered)
        .map(async (p) => {
          const loc = campaign.locations.find((x) => x.id === p.id)!;
          const story = await this.session.placeStory(l, loc.name);
          const changes = p.notes.length ? `\n\n## Co tu zostawiliście\n${p.notes.map((n) => `- ${n}`).join('\n')}` : '';
          const history = p.history.length ? `\n\n## Co się tu wydarzyło\n${p.history.map((e) => `- ${e.kind === 'milestone' ? `**${e.text}**` : e.text}`).join('\n')}` : '';
          // The page opens with what the place looks like: the body goes on with the rest of it, whole sentences, and only then the story.
          const summary = firstWords(loc.description, 160);
          const rest = summary.endsWith('…') ? loc.description : loc.description.slice(summary.length).trim();
          const body = [rest, story ?? ''].filter(Boolean).join('\n\n');
          return { id: `miejsce-${p.id}`, title: p.name, kind: 'place' as const, summary, image: this.content.assetUrl(campaign.dir, loc.image) ?? this.session.sceneImage(l, loc.id), body: `${body}${changes}${history}\n\n*${campaign.pack.title}*`.trimStart() };
        }),
    );
    return [...lore, ...places, ...people];
  }

  private lorePage(world: LoadedWorld, p: LoreEntry): Page {
    return { id: p.id, title: p.title, kind: p.kind, summary: p.summary, image: this.content.assetUrl(world.dir, p.image), body: playerText(p.body) };
  }
}

