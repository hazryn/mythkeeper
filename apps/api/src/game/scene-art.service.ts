import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Repository } from 'typeorm';
import { config } from '../config';
import { ContentService } from '../content/content.service';
import { Campaign } from '../entities';
import type { SceneArt } from '../entities/campaign.entity';
import { ImagesService } from '../images/images.service';
import { MediaService } from '../media/media.service';
import { SceneJobs } from './painting-jobs';
import { PlaceLoreService } from './place-lore.service';
import { SessionService } from './session.service';

/** A change to draw into one place's picture. Lasting ones (a body left in the cellar) become the place's picture for good; a moment (a hand rising from the snow) shows while the heroes stay. */
export interface SceneChange {
  location: string;
  instruction: string;
  lasting: boolean;
}

/** The size the adventures' own place pictures have. */
const PLACE_SIZE = { width: 1344, height: 768 };

interface Queue {
  running: boolean;
  /** Lasting changes all get drawn, in order. */
  lasting: SceneChange[];
  /** Of the moments only the newest is worth drawing: a minute later the older one is over. */
  moment: SceneChange | null;
}

/**
 * Redraws the scene picture as the story goes, on the laptop's Kontext, in the background: the table never waits for it, the picture just changes when it is ready (about a minute later). Each change starts from what the table sees now in that place, so one change builds on the last.
 */
@Injectable()
export class SceneArtService {
  private readonly log = new Logger(SceneArtService.name);
  private readonly queues = new Map<string, Queue>();

  constructor(
    @InjectRepository(Campaign) private readonly campaigns: Repository<Campaign>,
    private readonly images: ImagesService,
    private readonly media: MediaService,
    private readonly session: SessionService,
    private readonly content: ContentService,
    private readonly jobs: SceneJobs,
    private readonly placeLore: PlaceLoreService,
  ) {}

  get enabled(): boolean {
    return !!config.comfyEditUrl;
  }

  /** Queues a change; returns at once. The finished picture reaches the screens with the next state. */
  request(campaignId: string, change: SceneChange): void {
    if (!this.enabled || !change.instruction.trim()) return;
    const q = this.queues.get(campaignId) ?? { running: false, lasting: [], moment: null };
    if (change.lasting) q.lasting.push(change);
    else q.moment = change;
    this.queues.set(campaignId, q);
    // The table shows a loader by the place until the picture is in.
    this.jobs.start(campaignId, change.location);
    if (!q.running) void this.session.track(this.drain(campaignId, q));
  }

  /** Resolves once nothing is queued or being drawn for this campaign (tests, shutdown). */
  async idle(campaignId: string): Promise<void> {
    while (this.queues.get(campaignId)?.running) await new Promise((r) => setTimeout(r, 10));
  }

  /** The heroes left: the moment on screen stays behind with the place it showed. */
  async left(campaignId: string): Promise<void> {
    await this.campaigns.query(`UPDATE campaigns SET scene_art = jsonb_set(scene_art, '{now}', 'null'::jsonb) WHERE id = $1`, [campaignId]);
  }

  private async drain(campaignId: string, q: Queue): Promise<void> {
    q.running = true;
    try {
      for (;;) {
        const next = q.lasting.shift() ?? q.moment;
        if (!next) break;
        if (next === q.moment) q.moment = null;
        await this.draw(campaignId, next);
        if (!q.lasting.some((c) => c.location === next.location) && q.moment?.location !== next.location) this.jobs.done(campaignId, next.location);
      }
    } finally {
      q.running = false;
      this.queues.delete(campaignId);
      await this.session.broadcast(campaignId).catch(() => undefined);
    }
  }

  private async draw(campaignId: string, change: SceneChange): Promise<void> {
    try {
      const l = await this.session.load(campaignId);
      const loc = this.content.location(l.bundle, change.location);
      if (!loc) return;
      const source = await this.picture(l.campaign.sceneArt, change.location, loc.image ? join(l.bundle.campaign.dir, loc.image) : null, change.lasting);
      if (!source) return;
      const t = Date.now();
      const drawn = await this.images.edit(source, change.instruction);
      const url = await this.media.save(`campaigns/${campaignId}/scenes/${change.location}-${Date.now()}.png`, drawn);
      // Set field by field, so a move made meanwhile (which clears "now") or another place's picture is not written over.
      const fresh = await this.campaigns.findOne({ where: { id: campaignId }, select: { id: true, locationId: true } });
      if (change.lasting) await this.campaigns.query(`UPDATE campaigns SET scene_art = jsonb_set(scene_art, ARRAY['base', $2::text], to_jsonb($3::text)) WHERE id = $1`, [campaignId, change.location, url]);
      if (fresh?.locationId === change.location) await this.campaigns.query(`UPDATE campaigns SET scene_art = jsonb_set(scene_art, '{now}', jsonb_build_object('location', $2::text, 'url', $3::text)) WHERE id = $1`, [campaignId, change.location, url]);
      this.log.log(`scene ${change.location} redrawn in ${((Date.now() - t) / 1000).toFixed(0)}s${change.lasting ? ' (lasting)' : ''}: ${change.instruction}`);
      await this.session.broadcast(campaignId);
    } catch (e) {
      this.log.warn(`scene picture not redrawn: ${(e as Error).message}`);
    }
  }

  /** Whether that place's picture is being painted now. */
  painting(campaignId: string, location: string): boolean {
    return this.jobs.painting(campaignId).has(location);
  }

  /** Paints a place the heroes reached that the adventure has no picture for (a town gate), from its English description in the world's style; the screens get it when it is ready. */
  paintPlace(campaignId: string, location: string, prompt: string): void {
    this.jobs.start(campaignId, location);
    void (async () => {
      try {
        const l = await this.session.load(campaignId);
        const t = Date.now();
        const painted = await this.images.render(`${prompt}. Wide establishing view of the place, no close-up figures. ${l.bundle.world.world.artStyle}`, PLACE_SIZE.width, PLACE_SIZE.height);
        const url = await this.media.save(`campaigns/${campaignId}/scenes/${location}-${Date.now()}.png`, painted);
        await this.campaigns.query(`UPDATE campaigns SET scene_art = jsonb_set(scene_art, ARRAY['base', $2::text], to_jsonb($3::text)) WHERE id = $1`, [campaignId, location, url]);
        await this.placeLore.painted(campaignId, location, painted).catch((e: Error) => this.log.warn(`picture of ${location} not kept with the world: ${e.message}`));
        this.log.log(`place ${location} painted in ${((Date.now() - t) / 1000).toFixed(0)}s`);
        await this.session.broadcast(campaignId);
      } catch (e) {
        this.log.warn(`place ${location} not painted: ${(e as Error).message}`);
      } finally {
        this.jobs.done(campaignId, location);
        await this.session.broadcast(campaignId).catch(() => undefined);
      }
    })();
  }

  /** What the table sees in that place now: the moment, else the lasting picture, else the painted background. */
  private async picture(art: SceneArt, location: string, painted: string | null, lasting: boolean): Promise<Buffer | null> {
    // A moment starts from the place as it lastingly is, not from the moment before: edits on edits pile up figures and wear the picture down. A lasting mark builds on the moment on screen (the wolf just killed stays where it fell).
    const url = lasting && art.now?.location === location ? art.now.url : art.base?.[location];
    const file = url ? join(config.storageDir, url.replace(/^\/media\/storage\//, '')) : painted;
    return file ? readFile(file) : null;
  }
}
