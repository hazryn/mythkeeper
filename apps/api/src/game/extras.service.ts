import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { fold, type Aftermath, type Npc, type VoiceSetting } from '@mythkeeper/engine';
import { Campaign } from '../entities';
import { ImagesService } from '../images/images.service';
import { MediaService } from '../media/media.service';
import { itemSlug } from './item-art.service';
import { withExtras } from './cast';
import { Loaded, SessionService } from './session.service';
import { VoiceClient } from '../voice/voice.client';
import { castVoices, libraryVoices, type LibraryVoice } from '../voice/casting';

/** Piper stand-ins for people the GM brings in when the table plays without library voices, by gender; each new extra takes the next one, with its own pitch, so two of them do not sound alike. */
const EXTRA_VOICES = { female: ['piper:pl_PL-gosia-medium'], male: ['piper:pl_PL-darkman-medium', 'piper:pl_PL-mc_speech-medium'] } as const;
const EXTRA_PITCH = [-2, 1, -1, 2, 0];
/** At most this many extras join one story's cast: past it the story is crowded, and the rest stay the narrator's. */
const MAX_EXTRAS = 12;

/** Every way the table may call a person: name, stranger label, aliases. */
function callsOf(n: Npc): string[] {
  return [n.name, n.stranger, n.given, ...n.aliases].filter((x): x is string => !!x).map(fold);
}

/**
 * People the GM invents during play (the old man by the fire who says his name is Vorn). The scribe reports them; they join the campaign's cast with a role, a look, a voice and a portrait painted for them, so the next scene knows who is who.
 */
@Injectable()
export class ExtrasService {
  private readonly log = new Logger(ExtrasService.name);
  private readonly painting = new Set<string>();

  constructor(
    private readonly session: SessionService,
    private readonly images: ImagesService,
    private readonly media: MediaService,
    @InjectRepository(Campaign) private readonly campaigns: Repository<Campaign>,
    private readonly voice: VoiceClient,
  ) {}

  /** The library voices nobody in this story speaks with yet, when the cast already speaks with library voices; otherwise none (the extras keep the Piper stand-ins, like everyone else at that table). */
  private async freeLibrary(l: Loaded): Promise<LibraryVoice[]> {
    const taken = new Set(Object.values(l.campaign.voices ?? {}).map((v) => v.voice));
    if (![...taken].some((v) => v.startsWith('clone:lib-'))) return [];
    const library = libraryVoices(await this.voice.list().catch(() => []));
    return library.filter((v) => !taken.has(v.id));
  }

  /** Adds the scribe's new people to the cast (or gives a stranger the name just heard). Returns the ids of those who joined, who are in the scene. */
  async register(l: Loaded, reported: Aftermath['extras']): Promise<string[]> {
    if (!reported.length) return [];
    const extras = [...(l.campaign.extras ?? [])];
    const cast = l.bundle.campaign.npcs;
    const heroes = l.seats.map((s) => s.character?.name).filter((n): n is string => !!n).map(fold);
    const joined: string[] = [];
    let changed = false;
    let library: LibraryVoice[] | undefined;
    for (const r of reported) {
      const label = r.label.trim().replace(/:$/, '');
      const name = r.name?.trim() || null;
      const keys = [label, name].filter((x): x is string => !!x).map(fold);
      if (keys.some((k) => heroes.includes(k))) continue;
      const known = cast.find((n) => keys.some((k) => callsOf(n).includes(k)));
      const mine = known && extras.find((e) => e.id === known.id);
      if (mine && name && mine.stranger) {
        // The stranger said a name: from now on the table calls them by it.
        Object.assign(mine, { name, stranger: undefined, given: name, aliases: [...new Set([...mine.aliases, label])] });
        changed = true;
        continue;
      }
      if (known || extras.length >= MAX_EXTRAS) continue;
      let id = `x-${itemSlug(name ?? label).slice(0, 30) || 'ktos'}`;
      while (cast.some((n) => n.id === id) || extras.some((e) => e.id === id)) id = `${id}-2`;
      const n = extras.length;
      const pool = EXTRA_VOICES[r.gender];
      // A library voice of their own, like the rest of the cast, so a newcomer does not sound synthetic next to them.
      library ??= await this.freeLibrary(l);
      const dealt = castVoices([{ id, cast: { gender: r.gender, register: 'mid' } } as Npc], library, id)[id];
      library = library.filter((v) => v.id !== dealt);
      const voice: VoiceSetting = dealt ? { voice: dealt, speed: 1, pitch: 0, exaggeration: 0.5 } : { voice: pool[n % pool.length]!, speed: 1, pitch: EXTRA_PITCH[n % EXTRA_PITCH.length]!, exaggeration: 0.5 };
      extras.push({
        id,
        name: name ?? label,
        stranger: name ? undefined : label,
        given: name ?? undefined,
        family: undefined,
        aliases: [label],
        role: r.role.trim(),
        appearance: r.look.trim(),
        personality: '',
        humor: '',
        knows: [],
        secrets: [],
        attitude: 0,
        voice: voice.voice,
        voiceStyle: { speed: voice.speed, pitch: voice.pitch, exaggeration: voice.exaggeration },
        cast: { gender: r.gender, register: 'mid' },
        people: r.people && l.bundle.world.world.speech[r.people] ? r.people : undefined,
        portrait: undefined,
        portraitPrompt: r.portrait.trim(),
      });
      l.campaign.voices = { ...l.campaign.voices, [id]: voice };
      joined.push(id);
      changed = true;
    }
    if (!changed) return [];
    l.campaign.extras = extras;
    l.bundle = withExtras(this.session.packOf(l.campaign.packId) ?? l.bundle, extras);
    await this.campaigns.update(l.campaign.id, { extras, voices: l.campaign.voices });
    if (joined.length) this.log.log(`joined the cast: ${joined.join(', ')}`);
    return joined;
  }

  /** Paints a portrait for every extra still without one: on the next turn after they joined, and again after a failure. */
  paintMissing(l: Loaded): void {
    for (const e of l.campaign.extras ?? []) {
      const key = `${l.campaign.id}:${e.id}`;
      if (e.portrait || !e.portraitPrompt || this.painting.has(key)) continue;
      this.painting.add(key);
      void this.session.track(this.paint(l.campaign.id, e.id, e.portraitPrompt, l.bundle.world.world.artStyle)).finally(() => this.painting.delete(key));
    }
  }

  private async paint(campaignId: string, id: string, prompt: string, artStyle: string): Promise<void> {
    try {
      const png = await this.images.render(`${prompt}, head and shoulders portrait, looking at the viewer. ${artStyle}`);
      const url = await this.media.save(`campaigns/${campaignId}/extras/${id}-${Date.now()}.png`, png);
      // Read again: the cast may have grown while the painter worked.
      const fresh = await this.campaigns.findOne({ where: { id: campaignId }, select: { id: true, extras: true } });
      const extras = (fresh?.extras ?? []).map((e) => (e.id === id ? { ...e, portrait: url } : e));
      await this.campaigns.update(campaignId, { extras });
      await this.session.broadcast(campaignId);
    } catch (e) {
      this.log.warn(`portrait of ${id} not painted: ${(e as Error).message}`);
    }
  }
}
