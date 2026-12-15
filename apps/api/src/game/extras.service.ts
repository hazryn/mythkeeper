import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { fold, nearWord, type Aftermath, type Npc, type VoiceSetting } from '@mythkeeper/engine';
import { Campaign } from '../entities';
import { ImagesService } from '../images/images.service';
import { MediaService } from '../media/media.service';
import { itemSlug } from './item-art.service';
import { castFor, withExtras } from './cast';
import { Loaded, SessionService } from './session.service';
import { VoiceClient } from '../voice/voice.client';
import { castVoices, libraryVoices, type LibraryVoice } from '../voice/casting';
import { PortraitJobs } from './painting-jobs';

/**
 * What the painter gets for a person the GM brought in: their people's look from the ruleset (a Fenr has a wolf's head whatever the scribe wrote), the scribe's description, and the place where the heroes met them (its light and weather), so the portrait looks like the figure on the scene picture behind it.
 */
export function portraitPrompt(l: Loaded, e: Npc): string {
  const people = e.people ? l.bundle.ruleset.ancestries.find((a) => a.id === e.people)?.look : undefined;
  const here = l.bundle.campaign.locations.find((x) => x.id === l.campaign.locationId);
  const setting = here?.imagePrompt?.split(/(?<=\.)\s/)[0]?.replace(/\.$/, '');
  return [people ? `A ${people}` : '', e.portraitPrompt ?? '', setting ? `Background and light: ${setting}` : '', 'Head and shoulders portrait, looking at the viewer.', l.bundle.world.world.artStyle].filter(Boolean).join('. ').replace(/\.\./g, '.');
}

/** Piper stand-ins for people the GM brings in when the table plays without library voices, by gender; each new extra takes the next one, with its own pitch, so two of them do not sound alike. */
const EXTRA_VOICES = { female: ['piper:pl_PL-gosia-medium'], male: ['piper:pl_PL-darkman-medium', 'piper:pl_PL-mc_speech-medium'] } as const;
const EXTRA_PITCH = [-2, 1, -1, 2, 0];
/** At most this many extras join one story's cast: past it the story is crowded, and the rest stay the narrator's. */
const MAX_EXTRAS = 24;

/** Every way the table may call a person: name, stranger label, aliases. */
/** Labels of a group, not of one person. */
const CROWD = /^(?:ludzie|tłum|goście|kupcy|klienci|wędrowcy|podróżni|strażnicy|żołnierze|grupa|kilku|kilka|paru|parę|dwóch|dwie|trzech|trzy|mieszkańcy|bywalcy|chłopi|wieśniacy|postacie|osoby)(?!\p{L})/iu;

/** Two labels of the same stranger, one shortened from the other ("Dziewczyna z kapsuły" and "Dziewczyna z kapsuły 31-20"): the same words from the start, in any declined form, at least two of them real words. */
/** Words of a stranger label that fit anyone (folded): age, sex, "someone". */
const PLAIN = /^(?:mlod|star|kobiet|mezczyzn|chlop|dziewczyn|dziewczyna|facet|osob|czlowiek|ktos|pan|pani|wysok|nisk|gruby|gruba|chud|dziec|nieznajom|obc)/;

export function sameStranger(label: string, stranger: string | undefined): boolean {
  const words = (x: string) => fold(x).match(/[\p{L}\d]+/gu) ?? [];
  const a = words(label);
  const b = words(stranger ?? '');
  const n = Math.min(a.length, b.length);
  const stem = (w: string) => w.slice(0, Math.max(4, w.length - 2));
  if (a.slice(0, n).filter((w) => w.length >= 3).length < 2) return false;
  // Age and sex say nothing of who it is: "Młoda kobieta" is anyone, "Dziewczynka z latarnią" is the girl with the lantern.
  if (a.slice(0, n).every((w) => w.length < 3 || PLAIN.test(w))) return false;
  return a.slice(0, n).every((w, i) => w === b[i] || nearWord(w, b[i]!) || (w.length >= 4 && b[i]!.length >= 4 && stem(w) === stem(b[i]!)));
}

/** Whether a name is this person's own, not one only like it: the same name, given name or alias, or for a one-word name the first word of theirs. */
function callsExactly(n: Npc, key: string): boolean {
  const one = !key.includes(' ');
  return callsOf(n).some((c) => c === key || (one && c.split(' ')[0] === key));
}

/** Whether the text says this person's own name (given name, first name, a capitalised alias such as "Dess"), in any declined form; a role word ("dozorczyni") is not a name. */
export function saysOwnName(text: string, n: Pick<Npc, 'given' | 'name' | 'aliases'>): boolean {
  const own = [n.given, n.name.split(' ')[0], ...n.aliases.filter((a) => /^\p{Lu}/u.test(a))].filter((x): x is string => !!x).map((x) => fold(x.split(' ')[0]!));
  const words = fold(text).match(/\p{L}+/gu) ?? [];
  // A short name declines by its ending ("Dess", "Dessy"); a longer one may change its last letters ("Mirella", "Mirelli").
  return own.some((w) => words.some((x) => x.startsWith(w.length > 5 ? w.slice(0, w.length - 2) : w)));
}

function callsOf(n: Npc): string[] {
  return [n.name, n.stranger, n.given, ...n.aliases].filter((x): x is string => !!x).map(fold);
}

/** Whether a label the story uses now ("Mężczyzna", misspelt "Mężyczna") calls this person: the same label, a misspelling of it, or, for a one-word label, the first word of theirs ("Mężczyzna przy ogniu"). */
function calls(n: Npc, key: string): boolean {
  const one = !key.includes(' ');
  return callsOf(n).some((c) => c === key || nearWord(c, key) || (one && c.includes(' ') && (c.split(' ')[0] === key || nearWord(c.split(' ')[0]!, key))));
}

/**
 * People the GM invents during play (the old man by the fire who says his name is Vorn). The scribe reports them; they join the campaign's cast with a role, a look, a voice and a portrait painted for them, so the next scene knows who is who.
 */
@Injectable()
export class ExtrasService {
  private readonly log = new Logger(ExtrasService.name);

  constructor(
    private readonly session: SessionService,
    private readonly images: ImagesService,
    private readonly media: MediaService,
    @InjectRepository(Campaign) private readonly campaigns: Repository<Campaign>,
    private readonly voice: VoiceClient,
    private readonly jobs: PortraitJobs,
  ) {}

  /** The library voices nobody in this story speaks with yet, when the cast already speaks with library voices; otherwise none (the extras keep the Piper stand-ins, like everyone else at that table). */
  private async freeLibrary(l: Loaded): Promise<LibraryVoice[]> {
    const taken = new Set(Object.values(l.campaign.voices ?? {}).map((v) => v.voice));
    if (![...taken].some((v) => v.startsWith('clone:lib-'))) return [];
    const library = libraryVoices(await this.voice.list().catch(() => []));
    return library.filter((v) => !taken.has(v.id));
  }

  /**
   * Adds the scribe's new people to the cast (or gives a stranger the name just heard). Returns the ids of those who joined, who are in the scene. A label means someone already known only among those around (in the scene, or known to be where the heroes are); the scribe's pointer means them unless they are known to be somewhere else; a name means them anywhere.
   */
  async register(l: Loaded, reported: Aftermath['extras'], scene: { around: ReadonlySet<string>; elsewhere: ReadonlySet<string>; told?: string }): Promise<string[]> {
    if (!reported.length) return [];
    const extras = [...(l.campaign.extras ?? [])];
    const cast = l.bundle.campaign.npcs;
    const heroes = l.seats.map((s) => s.character?.name).filter((n): n is string => !!n).map(fold);
    const joined: string[] = [];
    // Who joins now stands here too: the innkeeper reported twice in one answer is one person.
    const here = new Set(scene.around);
    let changed = false;
    let library: LibraryVoice[] | undefined;
    for (const r of reported) {
      const label = r.label.trim().replace(/:$/, '');
      const name = r.name?.trim() || null;
      const keys = [label, name].filter((x): x is string => !!x).map(fold);
      if (keys.some((k) => heroes.includes(k))) continue;
      // The scribe points at the person it means; otherwise the same label, or the same word misspelt ("Mężyczna" for "Mężczyzna"), is the same person.
      const everyone = [...cast, ...extras];
      const pointed = r.same && !scene.elsewhere.has(r.same) ? everyone.find((n) => n.id === r.same) : undefined;
      // Someone of the adventure nobody has met yet walks in only by their own name: a name only like it ("Salem" for "Salen") is someone else; a misspelt name of someone known is still them.
      const unseen = (n: Npc) => !n.id.startsWith('x-') && !scene.elsewhere.has(n.id) && !(n.id in (l.campaign.whereabouts ?? {}));
      const named = name ? (everyone.find((n) => callsExactly(n, fold(name))) ?? everyone.find((n) => !unseen(n) && calls(n, fold(name)))) : undefined;
      const known = pointed ?? named ?? everyone.find((n) => here.has(n.id) && calls(n, fold(label)));
      const mine = known && extras.find((e) => e.id === known.id);
      if (mine && name && mine.stranger && !keys.some((k) => heroes.includes(k))) {
        // The stranger said a name: from now on the table calls them by it.
        Object.assign(mine, { name, stranger: undefined, given: name, aliases: [...new Set([...mine.aliases, label, mine.stranger])] });
        changed = true;
        continue;
      }
      // Someone the adventure already has, met for the first time: the GM shows them by their stranger label, shortened or whole ("Dziewczyna z kapsuły" for "Dziewczyna z kapsuły 31-20"), or the scribe hears their name. They walk into the scene as who they are, never as a copy without their story.
      // Someone of the adventure who stayed in another place and now comes after the heroes: the scribe calls them by their role, but the story says their own name ("Dess stoi przy wejściu"). They walk into the scene, never as a copy of them.
      const returning = !known && scene.told ? cast.find((n) => !n.id.startsWith('x-') && scene.elsewhere.has(n.id) && (calls(n, fold(label)) || (!!name && calls(n, fold(name)))) && saysOwnName(scene.told!, n)) : undefined;
      const theirs = known ? (unseen(known) ? known : undefined) : (returning ?? cast.find((n) => unseen(n) && sameStranger(label, n.stranger)));
      if (theirs && !here.has(theirs.id)) {
        joined.push(theirs.id);
        here.add(theirs.id);
        this.log.log(`${theirs.id} walks into the scene, shown as ${label}${name ? ` (${name})` : ''}`);
        continue;
      }
      if (known || extras.length >= MAX_EXTRAS) continue;
      // Someone the story points at in the room (the innkeeper behind the counter, a man by the fire) is on the screen at once; a crowd is not someone.
      if (!name && CROWD.test(label)) {
        this.log.log(`not joining the cast, a crowd is not a person: ${label}`);
        continue;
      }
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
        // "Mężczyzna przy ogniu" also answers to "MĘŻCZYZNA:", the label the GM shortens it to.
        aliases: [...new Set([label, ...(label.includes(' ') ? [label.split(' ')[0]!] : [])])],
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
      here.add(id);
      changed = true;
    }
    if (!changed) return joined;
    l.campaign.extras = extras;
    const pack = this.session.packOf(l.campaign.packId);
    l.bundle = pack ? castFor(pack, l.campaign) : withExtras(l.bundle, extras);
    await this.campaigns.update(l.campaign.id, { extras, voices: l.campaign.voices });
    if (joined.length) this.log.log(`joined the cast: ${joined.join(', ')}`);
    return joined;
  }

  /** Paints a portrait for every extra still without one: on the next turn after they joined, and again after a failure. The screens show a loader on them meanwhile. */
  paintMissing(l: Loaded): void {
    for (const e of l.campaign.extras ?? []) {
      if (e.portrait || !e.portraitPrompt || !this.jobs.start(l.campaign.id, e.id)) continue;
      const prompt = portraitPrompt(l, e);
      void this.session.track(this.paint(l.campaign.id, e.id, prompt)).finally(() => {
        this.jobs.done(l.campaign.id, e.id);
        void this.session.broadcast(l.campaign.id);
      });
    }
  }

  private async paint(campaignId: string, id: string, prompt: string): Promise<void> {
    try {
      const png = await this.images.render(prompt);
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
