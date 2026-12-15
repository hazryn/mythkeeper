import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ContentError, campaignPackFiles, dayOf, gameDate, loadWorldCampaign, type AdventureJobView, type AdventureOptions, type AdventureStage, type LoadedCampaign, type LoadedWorld, type Npc, type WorldMapView } from '@mythkeeper/engine';
import { randomInt, randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { cp, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Repository } from 'typeorm';
import type { z } from 'zod';
import { config } from '../config';
import { ContentService } from '../content/content.service';
import { Campaign } from '../entities';
import { ImagesService } from '../images/images.service';
import {
  adventureCastMessages,
  adventureCastSchema,
  adventureChaptersMessages,
  adventureChaptersSchema,
  adventureConceptMessages,
  adventureConceptSchema,
  adventureFramingMessages,
  adventureFramingSchema,
  adventureLocationsMessages,
  adventureLocationsSchema,
  adventureNpcMessages,
  adventureNpcSchema,
  type AdventureCastMember,
  type AdventureConcept,
  type AdventureSetting,
  type CastLine,
  type LocationLine,
} from '../llm/adventure-prompts';
import { LlmError, OllamaService, type ChatMessage } from '../llm/ollama.service';
import { gatherLore, placeOf, type AdventurePlace } from './adventure-lore';
import { assemblePack, castIds, cleanDeep, locationsOf, noEmDash, npcOf, slugId, soundsPolish, startDateIn, uniqueId } from './adventure-pack';
import { SessionService } from './session.service';

const LABELS: Record<AdventureStage, string> = {
  reading: 'Mistrz Gry czyta o krainie…',
  concept: 'Wymyśla, o czym będzie opowieść…',
  cast: 'Obsadza role…',
  locations: 'Szkicuje miejsca…',
  chapters: 'Układa rozdziały i sekrety…',
  checking: 'Sprawdza, czy wszystko się trzyma…',
  cover: 'Maluje okładkę…',
  places: 'Maluje miejsca…',
  portraits: 'Maluje portrety…',
  saving: 'Odkłada przygodę na półkę…',
  done: 'Przygoda gotowa.',
  failed: 'Nie udało się napisać przygody.',
};

/** Picture sizes: the cover and the places as wide as the TV, the people like the shipped portraits. */
const WIDE = { width: 1344, height: 768 };
const PORTRAIT = { width: 768, height: 960 };

/** A failure with a message meant for the TV. */
class AdventureError extends Error {}

export interface AdventureRequest {
  world?: string;
  /** A place of the great map, or null: "Zaskocz mnie". */
  place: string | null;
  idea?: string;
}

/**
 * "Nowa przygoda": the GM model writes a whole campaign pack from the world wiki around a place of the great map, in short steps, the painter paints it, and the pack lands in the library like a hand-written one. One at a time; the work is written to a draft folder in storage first and moved into the content only when the loader accepts it, so a failure leaves nothing behind.
 */
@Injectable()
export class AdventuresService implements OnModuleInit {
  private readonly log = new Logger(AdventuresService.name);
  private job: AdventureJobView | null = null;

  constructor(
    private readonly content: ContentService,
    private readonly llm: OllamaService,
    private readonly images: ImagesService,
    private readonly session: SessionService,
    @InjectRepository(Campaign) private readonly campaigns: Repository<Campaign>,
  ) {}

  private get draftsDir(): string {
    return join(config.storageDir, 'adventure-drafts');
  }

  /** Drafts of a job cut off by a restart are of no use. */
  async onModuleInit(): Promise<void> {
    await rm(this.draftsDir, { recursive: true, force: true });
  }

  current(): AdventureJobView | null {
    return this.job && { ...this.job };
  }

  private worldOf(id?: string): LoadedWorld {
    const worldId = id ?? this.content.packs()[0]?.worldId;
    if (!worldId) throw new BadRequestException('Nie ma świata, w którym można by pisać.');
    const world = this.content.world(worldId);
    if (!world.world.map?.places.length) throw new BadRequestException('Ten świat nie ma wielkiej mapy.');
    return world;
  }

  /** How many stories of the library already happen at each place of the world. */
  private storiesAt(world: LoadedWorld): Map<string, number> {
    const count = new Map<string, number>();
    for (const p of this.content.packs()) {
      if (p.worldId !== world.world.id) continue;
      const place = this.content.bundle(p.id).campaign.pack.worldPlace;
      if (place) count.set(place, (count.get(place) ?? 0) + 1);
    }
    return count;
  }

  options(worldId?: string): AdventureOptions {
    const world = this.worldOf(worldId);
    const map = world.world.map!;
    const stories = this.storiesAt(world);
    const regionName = (id: string) => map.regions.find((r) => r.id === id)?.name ?? id;
    const url = (file: string) => this.content.assetUrl(world.dir, file)!;
    const t = map.tiles;
    const view: WorldMapView = {
      width: map.width,
      height: map.height,
      levels: map.levels.map((v) => ({ url: url(v.file), width: v.width })),
      tiles: t ? { cols: t.cols, rows: t.rows, urls: Array.from({ length: t.rows }, (_, row) => Array.from({ length: t.cols }, (_, col) => url(t.pattern.replace('{row}', String(row)).replace('{col}', String(col))))) } : null,
      regions: map.regions,
      places: map.places.map((p) => ({ id: p.id, name: p.name, region: p.region, x: p.x, y: p.y, about: p.about, current: false })),
    };
    return {
      worldId: world.world.id,
      worldName: world.world.name,
      places: map.places.map((p) => ({ id: p.id, name: p.name, region: p.region, regionName: regionName(p.region), about: p.about, stories: stories.get(p.id) ?? 0 })),
      map: view,
    };
  }

  /** Starts writing; refuses while another adventure is being written. */
  start(req: AdventureRequest): { jobId: string } {
    if (this.job?.status === 'running') throw new ConflictException('Mistrz Gry już pisze jedną przygodę. Poczekajcie, aż skończy.');
    const world = this.worldOf(req.world);
    const map = world.world.map!;
    let placeId = req.place;
    if (placeId === null) {
      // "Zaskocz mnie": a place with the fewest stories so far.
      const stories = this.storiesAt(world);
      const fewest = Math.min(...map.places.map((p) => stories.get(p.id) ?? 0));
      const pool = map.places.filter((p) => (stories.get(p.id) ?? 0) === fewest);
      placeId = pool[randomInt(pool.length)]!.id;
    }
    const place = placeOf(world, placeId);
    if (!place) throw new BadRequestException(`Na mapie nie ma miejsca ${placeId}.`);
    const idea = req.idea ? noEmDash(req.idea.replace(/\s+/g, ' ')) || null : null;
    const job: AdventureJobView = {
      id: randomUUID(),
      status: 'running',
      stage: 'reading',
      label: LABELS.reading,
      step: null,
      place: { id: place.id, name: place.name, region: place.regionName },
      idea,
      packId: null,
      title: null,
      error: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };
    this.job = job;
    void this.session.track(this.run(job, world, place, idea));
    return { jobId: job.id };
  }

  private stage(job: AdventureJobView, stage: AdventureStage, step: AdventureJobView['step'] = null): void {
    job.stage = stage;
    job.label = LABELS[stage];
    job.step = step;
  }

  private async run(job: AdventureJobView, world: LoadedWorld, place: AdventurePlace, idea: string | null): Promise<void> {
    const draft = join(this.draftsDir, job.id);
    const t = Date.now();
    try {
      const pack = await this.write(job, world, place, idea, draft);
      job.packId = pack.pack.id;
      job.title = pack.pack.title;
      this.stage(job, 'done');
      job.status = 'done';
      this.log.log(`adventure ${pack.pack.id} written at ${place.id} in ${Math.round((Date.now() - t) / 1000)}s`);
    } catch (e) {
      this.log.error(`adventure at ${place.id} failed in stage ${job.stage}: ${(e as Error).message}`);
      job.error = this.reason(e);
      job.status = 'failed';
      job.stage = 'failed';
      job.label = LABELS.failed;
      job.step = null;
    } finally {
      job.finishedAt = new Date().toISOString();
      await rm(draft, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private reason(e: unknown): string {
    if (e instanceof AdventureError) return e.message;
    if (e instanceof LlmError) return 'Model nie dał poprawnej odpowiedzi nawet za drugim razem. Spróbujcie jeszcze raz, może z innym miejscem.';
    if (e instanceof ContentError) return `Przygoda nie przeszła sprawdzenia: ${e.message.split(': ').slice(1).join(': ').slice(0, 200)}`;
    if (e instanceof TypeError && /fetch/i.test(e.message)) return 'Mistrz Gry nie odpowiada (model językowy jest niedostępny).';
    return `Coś poszło nie tak: ${(e as Error).message.slice(0, 200)}`;
  }

  /** One focused step: a schema-checked answer, cleaned of em dashes; a step the model fails twice over (Ollama already retries once inside) is asked once more from scratch. */
  private async ask<T>(schema: z.ZodType<T>, messages: ChatMessage[], maxTokens: number, temperature = 0.75): Promise<T> {
    try {
      return cleanDeep(await this.llm.json(schema, messages, { temperature, maxTokens }));
    } catch (e) {
      if (!(e instanceof LlmError)) throw e;
      this.log.warn(`adventure step retried: ${e.message}`);
      return cleanDeep(await this.llm.json(schema, messages, { temperature, maxTokens }));
    }
  }

  private async write(job: AdventureJobView, world: LoadedWorld, place: AdventurePlace, idea: string | null, draft: string): Promise<LoadedCampaign> {
    this.stage(job, 'reading');
    const lore = gatherLore(world, place);
    const setting: AdventureSetting = { worldName: world.world.name, worldSummary: world.world.summary, place: { name: place.name, regionName: place.regionName, about: place.about }, gm: world.world.gm };
    const calendar = world.world.calendar;

    this.stage(job, 'concept');
    const concept: AdventureConcept = await this.ask(adventureConceptSchema, adventureConceptMessages(setting, lore, idea, calendar?.months ?? []), 1400, 0.9);
    job.title = concept.title;
    // Peoples the world knows how to voice (world.yaml speech) and those with a wiki page: the same set the loader accepts.
    const known = new Set([...Object.keys(world.world.speech), ...world.lore.filter((p) => p.kind === 'people').map((p) => p.id)]);
    const peoples = world.lore.filter((p) => p.kind === 'people' && known.has(p.id));
    const manner = (id: string) => world.world.speech[id]?.manner;
    const peopleLines = peoples.map((p) => ({ id: p.id, title: p.title, summary: p.summary, text: '' }));
    const factions = lore.factions.map((f) => ({ ...f, text: '' }));

    this.stage(job, 'cast');
    let outline = (await this.ask(adventureCastSchema, adventureCastMessages(setting, concept, peopleLines, factions), 1200)).npcs;
    if (outline.some((n) => soundsPolish(`${n.given} ${n.family}`))) {
      const again = await this.ask(adventureCastSchema, adventureCastMessages(setting, concept, peopleLines, factions, `Uwaga: poprzednio część imion brzmiała po polsku. Wszystkie imiona i nazwiska mają brzmieć ${world.world.gm.namesLike}, bez polskich liter.`), 1200);
      outline = again.npcs;
    }
    const members = castIds(outline.map((n) => (soundsPolish(`${n.given} ${n.family}`) ? { ...n, given: asciiName(n.given), family: asciiName(n.family) } : n)));
    const lines: CastLine[] = members.map((m) => ({ id: m.id, name: [m.given, m.family].filter(Boolean).join(' '), stranger: m.stranger, role: m.role, part: m.part }));
    const cast: Npc[] = [];
    for (const [i, m] of members.entries()) {
      this.stage(job, 'cast', { done: i, total: members.length });
      const people = peoples.find((p) => p.id === m.people.trim()) ?? null;
      const speech = people && manner(people.id);
      const detail = await this.ask(adventureNpcSchema, adventureNpcMessages(setting, concept, lines, { ...lines[i]!, gender: m.gender }, people && { id: people.id, title: people.title, summary: speech ? `${people.summary} Jak mówią: ${speech}` : people.summary, text: '' }), 1100);
      cast.push(npcOf({ id: m.id, outline: m as AdventureCastMember, detail }, known));
      lines[i]!.secrets = detail.secrets;
    }

    this.stage(job, 'locations');
    const rules = { creatures: new Set(world.bestiary.map((e) => e.id)), ...this.sounds(world) };
    const locationMessages = adventureLocationsMessages(setting, concept, lines, lore.place, lore.bestiary, rules.ambience, rules.music);
    const placed = locationsOf(await this.ask(adventureLocationsSchema, locationMessages, 2600), rules) ?? locationsOf(await this.ask(adventureLocationsSchema, locationMessages, 2600), rules);
    if (!placed) throw new AdventureError('Mistrz Gry nie umiał rozrysować miejsc tej przygody. Spróbujcie jeszcze raz.');
    const locationLines: LocationLine[] = placed.locations.map((l) => ({ id: l.id, name: l.name, description: l.description }));

    this.stage(job, 'chapters');
    const drawsOn = concept.drawsOn.map((id) => lore.byId.get(id.trim())).filter((p): p is NonNullable<typeof p> => !!p);
    const chapters = await this.ask(adventureChaptersSchema, adventureChaptersMessages(setting, concept, lines, locationLines, drawsOn.length ? drawsOn : [lore.place, lore.region].filter((p): p is NonNullable<typeof p> => !!p)), 2400);
    const start = startDateIn(calendar, concept.month, concept.day);
    const date = calendar && start ? gameDate(calendar, dayOf(calendar, start.month, start.day)).full : 'nieznana';
    const framing = await this.ask(adventureFramingSchema, adventureFramingMessages(setting, concept, lines, locationLines, locationLines.find((l) => l.id === placed.start)!, chapters, date), 2400);

    this.stage(job, 'checking');
    const id = this.freeId(world, concept.title, place);
    const campaign = assemblePack({ id, worldId: world.world.id, worldPlace: place.id, calendar, concept, cast, locations: placed.locations, start: placed.start, chapters, framing });
    const header = `Campaign pack: ${campaign.pack.title}. Written by the Game Master from the world wiki, set at ${place.name} (${place.regionName})${idea ? `, from the players' idea: ${idea}` : ''}.`;
    await this.writeDraft(draft, campaign, header);
    // The loader checks the text before anything is painted for it.
    loadWorldCampaign(draft, world);

    await this.paint(job, world, draft, campaign, framing.coverPrompt);
    await this.writeDraft(draft, campaign, header);

    this.stage(job, 'saving');
    return this.publish(world, draft, campaign);
  }

  /** Ambience and music the world has recordings for (audio/amb-*.ogg, audio/music-*.ogg); the title and fight music are not for places. */
  private sounds(world: LoadedWorld): { ambience: string[]; music: string[] } {
    const dir = join(world.dir, 'audio');
    const files = existsSync(dir) ? readdirSync(dir) : [];
    const of = (prefix: string) => files.filter((f) => f.startsWith(prefix) && f.endsWith('.ogg')).map((f) => f.slice(prefix.length, -4));
    const ambience = [...new Set(['silence', ...of('amb-')])];
    const music = [...new Set(['dread', ...of('music-').filter((m) => m !== 'title' && m !== 'combat')])];
    return { ambience, music };
  }

  /** A pack id from the title that no pack and no folder has yet. */
  private freeId(world: LoadedWorld, title: string, place: AdventurePlace): string {
    const campaignsDir = join(world.dir, 'campaigns');
    const taken = new Set([...this.content.packs().map((p) => p.id), ...(existsSync(campaignsDir) ? readdirSync(campaignsDir) : [])]);
    return uniqueId(title, taken, slugId(`przygoda-${place.id}`), 40);
  }

  private async writeDraft(draft: string, campaign: LoadedCampaign, header: string): Promise<void> {
    await rm(join(draft, 'npcs'), { recursive: true, force: true });
    await rm(join(draft, 'locations'), { recursive: true, force: true });
    for (const f of campaignPackFiles(campaign, header)) {
      await mkdir(dirname(join(draft, f.path)), { recursive: true });
      await writeFile(join(draft, f.path), f.text);
    }
  }

  /** The cover, the places and the people, on the painter of another machine only: the GM's own card is not taken from a game in progress. A picture that fails is left out; the pack works without it. */
  private async paint(job: AdventureJobView, world: LoadedWorld, draft: string, campaign: LoadedCampaign, coverPrompt: string): Promise<void> {
    if (!this.images.hasRemote) return;
    const style = world.world.artStyle;
    await mkdir(join(draft, 'assets'), { recursive: true });
    const one = async (file: string, prompt: string, size: { width: number; height: number }): Promise<string | undefined> => {
      try {
        await writeFile(join(draft, 'assets', file), await this.images.render(prompt, size.width, size.height));
        return `assets/${file}`;
      } catch (e) {
        this.log.warn(`adventure picture ${file} not painted: ${(e as Error).message}`);
        return undefined;
      }
    };
    this.stage(job, 'cover');
    campaign.pack.cover = await one('cover.png', `${coverPrompt}, wide cinematic establishing shot. ${style}`, WIDE);
    for (const [i, l] of campaign.locations.entries()) {
      this.stage(job, 'places', { done: i, total: campaign.locations.length });
      if (l.imagePrompt) l.image = await one(`loc-${l.id}.png`, `${l.imagePrompt}. ${style}`, WIDE);
    }
    for (const [i, n] of campaign.npcs.entries()) {
      this.stage(job, 'portraits', { done: i, total: campaign.npcs.length });
      if (n.portraitPrompt) n.portrait = await one(`npc-${n.id}.png`, `${n.portraitPrompt}, head and shoulders portrait, looking at the viewer. ${style}`, PORTRAIT);
    }
  }

  /** Moves the checked draft into the world's campaigns and into the library; if the library refuses it, the folder goes away again. */
  private async publish(world: LoadedWorld, draft: string, campaign: LoadedCampaign): Promise<LoadedCampaign> {
    const target = join(world.dir, 'campaigns', campaign.pack.id);
    if (existsSync(target)) throw new AdventureError('Na półce stoi już przygoda o tej nazwie. Spróbujcie jeszcze raz.');
    await mkdir(dirname(target), { recursive: true });
    try {
      await rename(draft, target);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e;
      // Storage on another disk than the content: copy, then drop the draft.
      await cp(draft, target, { recursive: true });
    }
    try {
      return this.content.adopt(world.world.id, target);
    } catch (e) {
      await rm(target, { recursive: true, force: true });
      throw e;
    }
  }

  /** Deletes a pack the GM wrote; hand-written packs and packs with chronicles in play stay. */
  async remove(packId: string): Promise<void> {
    const { campaign, world } = this.content.bundle(packId);
    if (!campaign.pack.generated) throw new ForbiddenException('Tę przygodę napisano ręcznie, nie można jej usunąć.');
    const used = await this.campaigns.count({ where: { packId } });
    if (used) throw new ConflictException('Ta przygoda ma rozpoczęte kroniki. Najpierw usuńcie je z listy.');
    const dir = resolve(campaign.dir);
    if (dirname(dir) !== resolve(world.dir, 'campaigns')) throw new ForbiddenException('Ta przygoda leży poza półką świata.');
    this.content.forget(packId);
    await rm(dir, { recursive: true, force: true });
    this.log.log(`adventure ${packId} deleted`);
  }
}

/** A name stripped of Polish letters, as the last resort when the model insists on them. */
function asciiName(name: string): string {
  return name
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}
