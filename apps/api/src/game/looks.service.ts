import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config';
import { Campaign } from '../entities';
import { ImagesService } from '../images/images.service';
import { MediaService } from '../media/media.service';
import { castFor } from './cast';
import { PortraitJobs } from './painting-jobs';
import { Loaded, SessionService } from './session.service';

/**
 * People change in the story (the boy nobody remembers fades away, a guard takes a wound, a stranger drops her hood). The GM hears the new look at once; the portrait is repainted from the old one, so the screens show the same person as the story tells them now.
 */
@Injectable()
export class LooksService {
  private readonly log = new Logger(LooksService.name);
  /** One repaint after another for the same person: the second starts from the first one's picture. */
  private readonly queue = new Map<string, Promise<void>>();

  constructor(
    private readonly session: SessionService,
    private readonly images: ImagesService,
    private readonly media: MediaService,
    private readonly jobs: PortraitJobs,
    @InjectRepository(Campaign) private readonly campaigns: Repository<Campaign>,
  ) {}

  /** `look` is the new look in Polish for the GM, `instruction` the change in English for the painter. */
  async change(l: Loaded, npcId: string, look: string, instruction: string): Promise<void> {
    const npc = l.bundle.campaign.npcs.find((n) => n.id === npcId);
    if (!npc || !look.trim() || !instruction.trim()) return;
    const before = l.campaign.looks?.[npcId];
    l.campaign.looks = { ...(l.campaign.looks ?? {}), [npcId]: { look: look.trim(), portrait: before?.portrait ?? null } };
    await this.campaigns.update(l.campaign.id, { looks: l.campaign.looks });
    const pack = this.session.packOf(l.campaign.packId);
    if (pack) l.bundle = castFor(pack, l.campaign);
    const campaignId = l.campaign.id;
    const source = this.fileOf(l.bundle.campaign.dir, npc.portrait);
    const prompt = npc.portraitPrompt ?? null;
    const artStyle = l.bundle.world.world.artStyle;
    const key = `${campaignId}:${npcId}`;
    const next = (this.queue.get(key) ?? Promise.resolve()).then(() => this.repaint(campaignId, npcId, source, instruction.trim(), prompt, artStyle));
    this.queue.set(key, next);
    void this.session.track(next).finally(() => {
      if (this.queue.get(key) === next) this.queue.delete(key);
    });
  }

  private fileOf(dir: string, portrait: string | undefined): string | null {
    if (!portrait) return null;
    if (portrait.startsWith('/media/storage/')) return join(config.storageDir, portrait.replace(/^\/media\/storage\//, ''));
    if (portrait.startsWith('/media/')) return null;
    return join(dir, portrait);
  }

  private async repaint(campaignId: string, npcId: string, source: string | null, instruction: string, prompt: string | null, artStyle: string): Promise<void> {
    if (!this.jobs.start(campaignId, npcId)) return;
    await this.session.broadcast(campaignId);
    try {
      // Start from the newest picture of them: an earlier repaint may have finished since the change was asked for.
      const fresh = await this.campaigns.findOne({ where: { id: campaignId }, select: { id: true, looks: true } });
      const latest = fresh?.looks?.[npcId]?.portrait;
      const from = latest ? this.fileOf('', latest) : source;
      let png: Buffer;
      if (from && this.images.canEdit) png = await this.images.editPortrait(await readFile(from), instruction);
      else if (prompt) png = await this.images.render(`${prompt}. ${instruction}. Head and shoulders portrait, looking at the viewer. ${artStyle}`);
      else return;
      const url = await this.media.save(`campaigns/${campaignId}/looks/${npcId}-${Date.now()}.png`, png);
      const now = await this.campaigns.findOne({ where: { id: campaignId }, select: { id: true, looks: true } });
      const looks = { ...(now?.looks ?? {}) };
      looks[npcId] = { look: looks[npcId]?.look ?? '', portrait: url };
      await this.campaigns.update(campaignId, { looks });
      this.log.log(`portrait of ${npcId} repainted: ${instruction}`);
    } catch (e) {
      this.log.warn(`portrait of ${npcId} not repainted: ${(e as Error).message}`);
    } finally {
      this.jobs.done(campaignId, npcId);
      await this.session.broadcast(campaignId);
    }
  }
}
