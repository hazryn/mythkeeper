import { fold, type Calendar, type CampaignPack, type LoadedCampaign, type Location, type Npc } from '@mythkeeper/engine';
import type { AdventureCastMember, AdventureChapters, AdventureConcept, AdventureFraming, AdventureLocations, AdventureNpcDetail } from '../llm/adventure-prompts';

/**
 * Deterministic half of writing an adventure: whatever the model answered is turned into a pack the loader accepts. Ids become ascii slugs, voices come from the Piper voices the shipped packs use, dates fall in the calendar, roads lead to real places and threats to real creatures.
 */

/** Piper voices used by the hand-written packs: one woman, a low man and a man. */
export const PACK_VOICES = { female: 'piper:pl_PL-gosia-medium', maleLow: 'piper:pl_PL-darkman-medium', male: 'piper:pl_PL-mc_speech-medium' } as const;

const EM_DASH = /\s*\u2014\s*/g;

/** Text without the em dash (the house style forbids it): a pause becomes a comma. */
export function noEmDash(text: string): string {
  return text
    .replace(EM_DASH, ', ')
    .replace(/^,\s*/, '')
    .replace(/,\s*([,.!?])/g, '$1')
    .trim();
}

/** Every string in a model's answer cleaned of em dashes, the shape kept. */
export function cleanDeep<T>(value: T): T {
  if (typeof value === 'string') return noEmDash(value) as T;
  if (Array.isArray(value)) return value.map((v) => cleanDeep(v)) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cleanDeep(v)])) as T;
  return value;
}

/** An ascii id for a file and a reference: "Ósmy gość" -> "osmy-gosc". */
export function slugId(text: string, max = 40): string {
  return fold(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}

/** A slug not taken yet: the base, then base-2, base-3... The fallback stands in for a base with no ascii letters at all. */
export function uniqueId(text: string, taken: Set<string>, fallback: string, max = 40): string {
  const base = slugId(text, max) || fallback;
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

/** True for a name that looks Polish (Polish letters), which the world's names never do. */
export function soundsPolish(name: string): boolean {
  return /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(name);
}

/** The Piper stand-in and how it speaks, from who the person is and how they sound. */
export function voiceFor(gender: 'female' | 'male', register: 'low' | 'mid' | 'high'): Pick<Npc, 'voice' | 'voiceStyle' | 'cast'> {
  const voice = gender === 'female' ? PACK_VOICES.female : register === 'low' ? PACK_VOICES.maleLow : PACK_VOICES.male;
  const pitch = register === 'low' ? -2 : register === 'high' ? 2 : 0;
  const speed = register === 'low' ? 0.95 : register === 'high' ? 1.05 : 1;
  return { voice, voiceStyle: { speed, pitch, exaggeration: 0.5 }, cast: { gender, register } };
}

/** The start day in the world's calendar: the month by name (case and Polish letters aside), else the first month; the day within the month. */
export function startDateIn(calendar: Calendar | undefined, month: string, day: number): CampaignPack['startDate'] {
  if (!calendar) return undefined;
  const wanted = fold(month.trim());
  const found = calendar.months.find((m) => fold(m.name) === wanted) ?? calendar.months.find((m) => wanted.length >= 3 && fold(m.name).startsWith(wanted.slice(0, 4)));
  return { month: (found ?? calendar.months[0]!).name, day: Math.min(Math.max(1, Math.round(day)), calendar.monthDays) };
}

/** "I. Ósmy" style chapter titles: the model's own numbering is dropped and ours put in. */
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
export function chapterTitle(title: string, i: number): string {
  const bare = title.replace(/^\s*(rozdział\s+)?([ivx]+|\d+)[.):]?\s+/i, '').replace(/^["„]|["”]$/g, '').trim();
  return `${ROMAN[i] ?? i + 1}. ${bare || 'Rozdział'}`;
}

export interface CastEntry {
  id: string;
  outline: AdventureCastMember;
  detail: AdventureNpcDetail;
}

/** Ids for the cast, from their given names, unique in the pack. */
export function castIds(outline: AdventureCastMember[]): (AdventureCastMember & { id: string })[] {
  const taken = new Set<string>();
  return outline.map((m, i) => ({ ...m, id: uniqueId(m.given, taken, `postac-${i + 1}`, 24) }));
}

/** The person with their people (an ancestry id the world knows how they speak), or none when the model named a people the world has not. */
export function npcOf(e: CastEntry, peoples: ReadonlySet<string> = new Set()): Npc {
  const given = e.outline.given.trim();
  const family = e.outline.family.trim() || undefined;
  const name = [given, family].filter(Boolean).join(' ');
  const aliases = [...new Set([given, ...(family ? [family] : []), ...e.detail.aliases.map((a) => a.trim())].filter((a) => a && a !== name))];
  return {
    id: e.id,
    name,
    stranger: e.outline.stranger.trim(),
    given,
    family,
    aliases,
    role: e.outline.role,
    people: peoples.has(e.outline.people.trim()) ? e.outline.people.trim() : undefined,
    appearance: e.detail.appearance,
    personality: e.detail.personality,
    humor: e.detail.humor,
    knows: e.detail.knows,
    secrets: e.detail.secrets,
    attitude: Math.max(-5, Math.min(5, e.detail.attitude)),
    ...voiceFor(e.outline.gender, e.detail.register),
    portraitPrompt: e.detail.portraitPrompt,
  };
}

export interface LocationRules {
  creatures: Set<string>;
  ambience: string[];
  music: string[];
}

/**
 * The model's places as loader-ready locations: unique ascii ids, roads only to places that exist and both ways, every place reachable from the start, threats only from the bestiary, sounds only from the world's audio. Null when fewer than three distinct places are left.
 */
export function locationsOf(answer: AdventureLocations, rules: LocationRules): { locations: Location[]; start: string } | null {
  const taken = new Set<string>();
  const byKey = new Map<string, string>();
  const drafts = answer.locations.map((l, i) => {
    const id = uniqueId(l.key || l.name, taken, `miejsce-${i + 1}`, 24);
    byKey.set(fold(l.key.trim()), id);
    byKey.set(fold(l.name.trim()), id);
    byKey.set(id, id);
    return { id, l };
  });
  if (drafts.length < 3) return null;
  const resolve = (ref: string) => byKey.get(fold(ref.trim())) ?? byKey.get(slugId(ref));
  const exits = new Map<string, Set<string>>(drafts.map((d) => [d.id, new Set<string>()]));
  for (const d of drafts) {
    for (const ref of d.l.exits) {
      const to = resolve(ref);
      if (!to || to === d.id) continue;
      exits.get(d.id)!.add(to);
      exits.get(to)!.add(d.id);
    }
  }
  const start = resolve(answer.start) ?? drafts[0]!.id;
  // Places nobody can walk to get a road from the start.
  const reached = new Set([start]);
  const queue = [start];
  while (queue.length) {
    for (const next of exits.get(queue.shift()!)!) {
      if (reached.has(next)) continue;
      reached.add(next);
      queue.push(next);
    }
  }
  for (const d of drafts) {
    if (reached.has(d.id)) continue;
    exits.get(start)!.add(d.id);
    exits.get(d.id)!.add(start);
    reached.add(d.id);
  }
  let hidden = false;
  const locations = drafts.map(({ id, l }): Location => {
    const secret = l.hidden && !hidden && id !== start;
    hidden ||= secret;
    return {
      id,
      name: l.name.trim(),
      description: l.description,
      mood: l.mood,
      timeOfDay: l.timeOfDay.trim() || 'wieczór',
      weather: l.weather.trim(),
      imagePrompt: l.imagePrompt,
      ambience: rules.ambience.includes(l.ambience.trim()) ? l.ambience.trim() : 'silence',
      music: rules.music.includes(l.music.trim()) ? l.music.trim() : 'dread',
      exits: [...exits.get(id)!],
      features: l.features.map((f) => f.trim()).filter(Boolean),
      threats: [...new Set(l.threats.map((t) => t.trim()).filter((t) => rules.creatures.has(t)))],
      safe: l.safe,
      hidden: secret,
    };
  });
  return { locations, start };
}

export interface PackParts {
  id: string;
  worldId: string;
  worldPlace: string;
  calendar: Calendar | undefined;
  concept: AdventureConcept;
  cast: Npc[];
  locations: Location[];
  start: string;
  chapters: AdventureChapters;
  framing: AdventureFraming;
}

/** The whole pack from its parts: chapter ids and titles, start NPCs that exist (else the first two of the cast), the date in the calendar. */
export function assemblePack(p: PackParts): LoadedCampaign {
  const npcIds = new Set(p.cast.map((n) => n.id));
  const byName = new Map(p.cast.flatMap((n) => [[fold(n.name), n.id], [fold(n.given ?? n.name), n.id]] as [string, string][]));
  const startNpcs = [...new Set(p.framing.startNpcs.map((s) => (npcIds.has(s.trim()) ? s.trim() : byName.get(fold(s.trim())))).filter((s): s is string => !!s))];
  const chapterIds = new Set<string>();
  const pack: CampaignPack = {
    id: p.id,
    world: p.worldId,
    title: p.concept.title.trim(),
    tagline: p.concept.tagline,
    description: p.framing.description,
    players: { min: 1, max: 2 },
    evenings: { min: 1, max: 1 },
    premise: p.concept.premise,
    opening: p.framing.opening,
    startLocation: p.start,
    startDate: startDateIn(p.calendar, p.concept.month, p.concept.day),
    worldPlace: p.worldPlace,
    startNpcs: startNpcs.length ? startNpcs : p.cast.slice(0, 2).map((n) => n.id),
    bondQuestion: p.framing.bondQuestion,
    chapters: p.chapters.chapters.map((c, i) => {
      const title = chapterTitle(c.title, i);
      return { id: uniqueId(title.replace(/^[IVX\d]+\.\s*/, ''), chapterIds, `rozdzial-${i + 1}`, 24), title, goal: c.goal, objective: c.objective, beats: c.beats, secrets: c.secrets };
    }),
    gmSecrets: [p.concept.truth, ...p.framing.gmSecrets],
    generated: true,
  };
  return { pack, npcs: p.cast, locations: p.locations };
}
