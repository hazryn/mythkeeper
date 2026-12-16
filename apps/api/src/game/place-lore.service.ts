import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { plainWiki, playerText, type Location } from '@mythkeeper/engine';
import { Campaign, GameEvent, WorldPlace } from '../entities';
import { OllamaService } from '../llm/ollama.service';
import { placeLoreMessages } from '../llm/prompts';
import { MediaService } from '../media/media.service';
import { placeOf } from './adventure-lore';
import { itemSlug } from './item-art.service';
import { Loaded, SessionService } from './session.service';
import { areaOf, keptLocation, placeKey } from './world-places';

/** How much of a lore page goes into a place's story: the start of it, where the page says what the spot is. */
const PAGE_CHARS = 900;

/**
 * Places kept with the world. The first visit to a place writes its longer story for the wiki, so the world grows richer as the heroes walk it; places found during play are kept with their pictures and the places next door, so a later story at the same spot of the great map has them on its map, and the GM picks them before making up new ones.
 */
@Injectable()
export class PlaceLoreService {
  private readonly log = new Logger(PlaceLoreService.name);
  private readonly filling = new Set<string>();

  constructor(
    private readonly llm: OllamaService,
    private readonly session: SessionService,
    private readonly media: MediaService,
    @InjectRepository(WorldPlace) private readonly places: Repository<WorldPlace>,
    @InjectRepository(GameEvent) private readonly events: Repository<GameEvent>,
    @InjectRepository(Campaign) private readonly campaigns: Repository<Campaign>,
  ) {}

  /** Every place kept at the story's spot of the world. */
  kept(l: Loaded): Promise<WorldPlace[]> {
    return this.places.find({ where: areaOf(l.bundle), order: { createdAt: 'ASC' } });
  }

  /** Places earlier stories found at this spot of the world that this story does not have yet. */
  async elsewhere(l: Loaded): Promise<WorldPlace[]> {
    const here = new Set(l.bundle.campaign.locations.map((x) => placeKey(x.name)));
    return (await this.kept(l)).filter((k) => k.found && !here.has(k.key));
  }

  /** Keeps a place of the story with the world: one found during play with the places next door to it. A story and a picture once written are never written over. */
  async remember(l: Loaded, loc: Location, near: string[], found: boolean): Promise<void> {
    const where = { ...areaOf(l.bundle), key: placeKey(loc.name) };
    const { id: _id, exits: _exits, pin: _pin, ...location } = loc;
    await this.places.createQueryBuilder().insert().into(WorldPlace).values({ ...where, name: loc.name, location, near, found, campaignId: l.campaign.id }).orIgnore().execute();
    if (!near.length) return;
    const old = await this.places.findOne({ where });
    const merged = [...new Set([...(old?.near ?? []), ...near])];
    if (old && merged.length !== old.near.length) await this.places.update(old.id, { near: merged });
  }

  /** Places earlier stories found here that lie next door to one of this story's places, and those next door to them: a new story starts with them on its map, as places the heroes remember, with their pictures. */
  async takeIn(l: Loaded): Promise<Location[]> {
    const kept = await this.elsewhere(l);
    const added: Location[] = [];
    for (let grew = true; grew; ) {
      grew = false;
      for (const k of kept) {
        if (added.some((a) => placeKey(a.name) === k.key)) continue;
        const all = [...l.bundle.campaign.locations, ...added];
        const exits = all.filter((x) => k.near.some((n) => placeKey(n) === placeKey(x.name))).map((x) => x.id);
        if (!exits.length) continue;
        added.push(keptLocation(k, exits, this.freeId(k.name, all)));
        grew = true;
      }
    }
    return added;
  }

  /** An id for a place that the story does not use yet. */
  freeId(name: string, taken: readonly { id: string }[]): string {
    const base = `p-${itemSlug(name).slice(0, 30) || 'miejsce'}`;
    let id = base;
    for (let k = 2; taken.some((x) => x.id === id); k++) id = `${base}-${k}`;
    return id;
  }

  /** Shows a kept picture as a place's own in this story, so it is not painted again. */
  async showPicture(campaignId: string, location: string, url: string): Promise<void> {
    await this.campaigns.query(`UPDATE campaigns SET scene_art = jsonb_set(coalesce(scene_art, '{}'::jsonb), '{base}', coalesce(scene_art->'base', '{}'::jsonb) || jsonb_build_object($2::text, $3::text)) WHERE id = $1`, [campaignId, location, url]);
  }

  /** The picture painted for a place found during play, copied to the world so it outlives the story it was painted in. */
  async painted(campaignId: string, location: string, picture: Buffer): Promise<void> {
    const l = await this.session.load(campaignId);
    const loc = l.bundle.campaign.locations.find((x) => x.id === location);
    if (!loc || !location.startsWith('p-')) return;
    const { worldId, area } = areaOf(l.bundle);
    const key = placeKey(loc.name);
    const kept = await this.places.findOne({ where: { worldId, area, key } });
    if (!kept || kept.image) return;
    const url = await this.media.save(`worlds/${worldId}/places/${area}/${itemSlug(loc.name) || 'miejsce'}-${Date.now()}.png`, picture);
    await this.places.update(kept.id, { image: url });
  }

  /** Writes the stories of the places the heroes have been to that have none yet, one by one: a place just reached, and places visited before there were stories. Stops between places once the signal aborts (the next turn has started); one call at a time per story. */
  async fill(campaignId: string, signal?: AbortSignal): Promise<void> {
    if (this.filling.has(campaignId)) return;
    this.filling.add(campaignId);
    try {
      for (let round = 0; round < 30 && !signal?.aborted; round++) {
        const l = await this.session.load(campaignId);
        if (l.campaign.phase !== 'playing') break;
        const been = await this.visited(l);
        const kept = await this.kept(l);
        const next = l.bundle.campaign.locations.find((x) => been.has(x.id) && !kept.find((k) => k.key === placeKey(x.name))?.lore);
        if (!next) break;
        await this.write(l, next);
        await this.session.broadcast(campaignId);
      }
    } catch (e) {
      this.log.warn(`place stories not written: ${(e as Error).message}`);
    } finally {
      this.filling.delete(campaignId);
    }
  }

  /** Where the heroes of this story have been: the start, every place they moved to, and where they are. */
  async visited(l: Loaded): Promise<Set<string>> {
    const moves = await this.events.find({ where: { campaignId: l.campaign.id, type: 'move' }, select: { payload: true } });
    return new Set([l.bundle.campaign.pack.startLocation, l.campaign.locationId ?? '', ...moves.map((m) => (m.payload as { to?: string }).to ?? '')].filter(Boolean));
  }

  private async write(l: Loaded, loc: Location): Promise<void> {
    const world = l.bundle.world;
    const titleOf = (id: string) => world.lore.find((x) => x.id === id)?.title;
    const page = (id: string | undefined) => {
      const p = id ? world.lore.find((x) => x.id === id && x.access !== 'gm') : undefined;
      return p ? `${p.title}: ${plainWiki(playerText(p.body), titleOf).replace(/\s+/g, ' ').slice(0, PAGE_CHARS)}` : null;
    };
    const spot = l.bundle.campaign.pack.worldPlace ? placeOf(world, l.bundle.campaign.pack.worldPlace) : null;
    const t = Date.now();
    const raw = await this.llm.complete(
      placeLoreMessages({
        world: world.world.name,
        area: spot ? (page(spot.id) ?? `${spot.name}: ${spot.about}`) : null,
        region: spot ? page(spot.region) : null,
        place: { name: loc.name, description: loc.description, features: loc.features },
        happened: (l.campaign.placeLog?.[loc.id] ?? []).map((e) => e.text).slice(-8),
      }),
      { temperature: 0.8, maxTokens: 700 },
    );
    // A dash the model likes stands for a pause: the table writes a plain one.
    const lore = raw.trim().replace(/^["„]|["”]$/g, '').replace(/\s*—\s*/g, ' - ').trim();
    if (lore.length < 80) throw new Error(`the story of ${loc.id} came out too short`);
    const found = loc.id.startsWith('p-');
    const near = found ? loc.exits.map((e) => l.bundle.campaign.locations.find((x) => x.id === e)?.name).filter((n): n is string => !!n) : [];
    await this.remember(l, loc, near, found);
    await this.places.update({ ...areaOf(l.bundle), key: placeKey(loc.name) }, { lore });
    this.log.log(`story of ${loc.id} written in ${((Date.now() - t) / 1000).toFixed(0)}s (${lore.length} chars)`);
  }
}
