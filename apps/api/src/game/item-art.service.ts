import { Injectable, Logger } from '@nestjs/common';
import { existsSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fold } from '@mythkeeper/engine';
import { z } from 'zod';
import { OllamaService } from '../llm/ollama.service';
import { itemAboutMessages, itemPictureMessages, itemStoryMessages, type ItemStory } from '../llm/prompts';
import { config } from '../config';
import { ImagesService } from '../images/images.service';
import { MediaService } from '../media/media.service';

const ITEM_SIZE = 512;
/** The icon style when the world names none (its `gm.itemStyle`). */
export const ITEM_STYLE = 'Painted fantasy inventory icon: the single object centred on a dark, softly lit charcoal background, seen whole at a slight angle, warm rim light, rich oil-paint texture, muted earthy colours, no text, no frame, no people, no hands.';
const pictureSchema = z.object({ prompt: z.string() });
const aboutSchema = z.object({ about: z.string().min(10).max(400) });

/** File name of an item's picture: "Fokus Echa (stary pierścień)" -> "fokus-echa-stary-pierscien". */
export function itemSlug(item: string): string {
  return fold(item)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

/**
 * Pictures of the heroes' gear, painted once per ruleset and item and kept in storage. Painted only on another machine (the laptop): the GM's own card is not stopped for an icon. A missing picture is queued and the screens get it with the next state.
 */
@Injectable()
export class ItemArtService {
  private readonly log = new Logger(ItemArtService.name);
  private readonly queue: { rel: string; item: string; world: string; style: string }[] = [];
  private readonly waiting = new Map<string, Set<string>>();
  private running = false;
  private ready: (campaignIds: string[]) => void = () => undefined;

  constructor(
    private readonly images: ImagesService,
    private readonly media: MediaService,
    private readonly llm: OllamaService,
  ) {}

  private readonly abouts = new Map<string, string | null>();
  private readonly writing = new Map<string, Promise<string>>();

  /** An item's description when it has been written already (kept in storage beside its picture); null otherwise. */
  knownAbout(rulesetId: string, item: string): string | null {
    const rel = `items/${rulesetId}/${itemSlug(item)}.about.txt`;
    if (!this.abouts.has(rel)) {
      const file = join(config.storageDir, rel);
      this.abouts.set(rel, existsSync(file) ? readFileSync(file, 'utf8').trim() || null : null);
    }
    return this.abouts.get(rel) ?? null;
  }

  /** An item's description: written once by the GM model when a player first asks, then kept. */
  async about(rulesetId: string, item: string, kind: string, mechanics: string | null, worldSummary: string): Promise<string> {
    const known = this.knownAbout(rulesetId, item);
    if (known) return known;
    const rel = `items/${rulesetId}/${itemSlug(item)}.about.txt`;
    const pending = this.writing.get(rel);
    if (pending) return pending;
    const work = this.llm
      .json(aboutSchema, itemAboutMessages(item, kind, mechanics, worldSummary), { temperature: 0.6, maxTokens: 200 })
      .then(async ({ about }) => {
        const text = about.replace(/\s*\u2014\s*/g, ', ').trim();
        await this.media.save(rel, Buffer.from(text, 'utf8'));
        this.abouts.set(rel, text);
        return text;
      })
      .finally(() => this.writing.delete(rel));
    this.writing.set(rel, work);
    return work;
  }

  /** Where a story item's description is kept: with the campaign, since it tells this story (and goes when the campaign is deleted). */
  private storyRel(campaignId: string, item: string): string {
    return `campaigns/${campaignId}/items/${itemSlug(item)}.about.txt`;
  }

  /** A story item's description when written already; null otherwise. */
  knownStoryAbout(campaignId: string, item: string): string | null {
    const rel = this.storyRel(campaignId, item);
    if (!this.abouts.has(rel)) {
      const file = join(config.storageDir, rel);
      this.abouts.set(rel, existsSync(file) ? readFileSync(file, 'utf8').trim() || null : null);
    }
    return this.abouts.get(rel) ?? null;
  }

  /** A description of a thing the hero got in this story (or brought from their own past): written from what the story said about it, then kept until the story speaks of it again. */
  async storyAbout(campaignId: string, story: ItemStory): Promise<string> {
    const known = this.knownStoryAbout(campaignId, story.item);
    if (known) return known;
    const rel = this.storyRel(campaignId, story.item);
    const pending = this.writing.get(rel);
    if (pending) return pending;
    const work = this.llm
      .json(aboutSchema, itemStoryMessages(story), { temperature: 0.3, maxTokens: 260 })
      .then(async ({ about }) => {
        const text = about.replace(/\s*\u2014\s*/g, ', ').trim();
        await this.media.save(rel, Buffer.from(text, 'utf8'));
        this.abouts.set(rel, text);
        return text;
      })
      .finally(() => this.writing.delete(rel));
    this.writing.set(rel, work);
    return work;
  }

  /** The story spoke of these things again: their descriptions are written anew when next asked for. Returns whether any was dropped. */
  async forgetStory(campaignId: string, items: readonly string[]): Promise<boolean> {
    let dropped = false;
    for (const item of items) {
      const rel = this.storyRel(campaignId, item);
      if (!this.knownStoryAbout(campaignId, item)) continue;
      await rm(join(config.storageDir, rel), { force: true });
      this.abouts.set(rel, null);
      dropped = true;
    }
    return dropped;
  }

  /** Called with the campaigns that asked for pictures that are now painted. */
  onReady(fn: (campaignIds: string[]) => void): void {
    this.ready = fn;
  }

  /** The picture's URL when it exists; otherwise null, and it gets painted (described in English first, in the world's icon style) for this campaign. */
  url(campaignId: string, rulesetId: string, item: string, worldSummary: string, style: string = ITEM_STYLE): string | null {
    const rel = `items/${rulesetId}/${itemSlug(item)}.png`;
    if (existsSync(join(config.storageDir, rel))) return `/media/storage/${rel}`;
    if (!this.images.hasRemote) return null;
    const waiting = this.waiting.get(rel);
    if (waiting) {
      waiting.add(campaignId);
      return null;
    }
    this.waiting.set(rel, new Set([campaignId]));
    this.queue.push({ rel, item, world: worldSummary, style });
    if (!this.running) void this.drain();
    return null;
  }

  private async drain(): Promise<void> {
    this.running = true;
    try {
      for (let job = this.queue.shift(); job; job = this.queue.shift()) {
        const campaigns = this.waiting.get(job.rel) ?? new Set<string>();
        try {
          // The image model reads English only; the world's own style paints landscapes, so the icons get their own.
          const { prompt } = await this.llm.json(pictureSchema, itemPictureMessages(job.item, job.world), { temperature: 0.4, maxTokens: 120 });
          await this.media.save(job.rel, await this.images.render(`${prompt} ${job.style}`, ITEM_SIZE, ITEM_SIZE));
          this.ready([...campaigns]);
        } catch (e) {
          this.log.warn(`item picture ${job.rel} not painted: ${(e as Error).message}`);
        } finally {
          this.waiting.delete(job.rel);
        }
      }
    } finally {
      this.running = false;
    }
  }
}
