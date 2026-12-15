import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { ContentLibrary, LoadedWorld, Ruleset, loadLibrary, loadWorldCampaign, type CampaignPackSummary, type LoadedCampaignPack, type WorldSummary, type Npc, type Location } from '@mythkeeper/engine';
import { relative } from 'node:path';
import { config } from '../config';

export type CampaignContent = LoadedCampaignPack & { worldId: string };

export interface PackBundle {
  campaign: CampaignContent;
  world: LoadedWorld;
  ruleset: Ruleset;
}

/** Content packs are read once at start-up. A broken pack stops the API with a precise error, which is what you want when writing content. */
@Injectable()
export class ContentService implements OnModuleInit {
  private readonly log = new Logger(ContentService.name);
  private lib!: ContentLibrary;

  onModuleInit(): void {
    this.reload();
  }

  reload(): void {
    this.lib = loadLibrary(config.contentDir);
    this.log.log(`content: ${this.lib.rulesets.size} rulesets, ${this.lib.worlds.size} worlds, ${this.lib.campaigns.size} campaigns`);
  }

  /** Adds one campaign pack of a loaded world without reading the whole library again (other content may be half-edited right now). The pack is checked against its world exactly as at start-up; a broken pack throws and changes nothing. */
  adopt(worldId: string, dir: string): CampaignContent {
    const camp = loadWorldCampaign(dir, this.world(worldId));
    const other = this.lib.campaigns.get(camp.pack.id);
    if (other && other.dir !== dir) throw new Error(`campaign id ${camp.pack.id} is taken by ${other.dir}`);
    this.lib.campaigns.set(camp.pack.id, camp);
    return camp;
  }

  /** Drops a campaign pack from the library; its folder is the caller's business. */
  forget(packId: string): void {
    this.lib.campaigns.delete(packId);
  }

  /** Public URL of a file inside a pack directory, e.g. assets/cover.jpg -> /media/content/worlds/eryndor/... */
  assetUrl(dir: string, file: string | undefined | null): string | null {
    if (!file) return null;
    // Painted during play (people the GM brought in): already a public URL in storage.
    if (file.startsWith('/media/')) return file;
    return `/media/content/${relative(config.contentDir, dir)}/${file}`.replace(/\\/g, '/');
  }

  packs(): CampaignPackSummary[] {
    return [...this.lib.campaigns.values()].map((c) => {
      const world = this.lib.worlds.get(c.worldId)!;
      return {
        id: c.pack.id,
        worldId: c.worldId,
        worldName: world.world.name,
        title: c.pack.title,
        tagline: c.pack.tagline,
        description: c.pack.description,
        cover: this.assetUrl(c.dir, c.pack.cover),
        players: c.pack.players,
        evenings: c.pack.evenings,
        generated: c.pack.generated ?? false,
      };
    });
  }

  /** The worlds of the library, for the home page's switch: each with the cover of its first story. */
  worlds(): WorldSummary[] {
    const packs = this.packs();
    return [...this.lib.worlds.values()].map(({ world }) => {
      const mine = packs.filter((p) => p.worldId === world.id);
      return { id: world.id, name: world.name, title: world.title, tagline: world.tagline ?? null, cover: mine.find((p) => !p.generated)?.cover ?? mine[0]?.cover ?? null, stories: mine.length };
    });
  }

  bundle(packId: string): PackBundle {
    const campaign = this.lib.campaigns.get(packId);
    if (!campaign) throw new NotFoundException(`unknown campaign pack ${packId}`);
    const world = this.lib.worlds.get(campaign.worldId)!;
    const ruleset = this.lib.rulesets.get(world.world.ruleset)!;
    return { campaign, world, ruleset };
  }

  /** A world pack: its lore (the wiki), bestiary and great map. */
  world(id: string): LoadedWorld {
    const w = this.lib.worlds.get(id);
    if (!w) throw new NotFoundException(`unknown world ${id}`);
    return w;
  }

  ruleset(id: string): Ruleset {
    const r = this.lib.rulesets.get(id);
    if (!r) throw new NotFoundException(`unknown ruleset ${id}`);
    return r;
  }

  rulesetDir(id: string): string {
    return `${config.contentDir}/rulesets/${id}`;
  }

  npc(bundle: PackBundle, id: string): Npc | undefined {
    return bundle.campaign.npcs.find((n) => n.id === id);
  }

  location(bundle: PackBundle, id: string | null): Location | undefined {
    return id ? bundle.campaign.locations.find((l) => l.id === id) : undefined;
  }
}
