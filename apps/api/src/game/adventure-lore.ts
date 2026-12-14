import { fold, gmText, plainWiki, wikiLinks, type LoadedWorld, type LoreEntry } from '@mythkeeper/engine';
import type { ConceptLore, LoreSnippet } from '../llm/adventure-prompts';

/** A place of the great map with its region, as a new adventure is set there. */
export interface AdventurePlace {
  id: string;
  name: string;
  region: string;
  regionName: string;
  about: string;
}

/** The wiki around one place of the map: its own page, its region's, and the peoples, factions and creatures tied to them, most closely tied first. */
export interface AdventureLore extends ConceptLore {
  /** Every page above by id, for the pages a concept says it draws on. */
  byId: Map<string, LoreSnippet>;
  /** Creatures of the bestiary a location may name as threats, those of this land first. */
  bestiary: { id: string; name: string; about: string }[];
}

const PER_KIND = 4;
const BESTIARY_MAX = 10;

/** A page as the steps quote it: the GM's text (secrets kept: the pack is GM material), links as plain words, short lines. */
export function loreSnippet(page: LoreEntry, titleOf: (id: string) => string | undefined): LoreSnippet {
  const text = plainWiki(gmText(page.body), titleOf)
    .replace(/^#+\s*/gm, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
  return { id: page.id, title: page.title, summary: page.summary, text };
}

export function placeOf(world: LoadedWorld, placeId: string): AdventurePlace | null {
  const map = world.world.map;
  const p = map?.places.find((x) => x.id === placeId);
  if (!map || !p) return null;
  return { id: p.id, name: p.name, region: p.region, regionName: map.regions.find((r) => r.id === p.region)?.name ?? p.region, about: p.about };
}

function firstSentence(text: string, max = 140): string {
  const s = text.split(/(?<=[.!?])\s/)[0] ?? text;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Word stems of a creature's name ("Wilk z hal" -> "wilk"), to find it mentioned in the lore of a land. */
function stemsOf(text: string): string[] {
  return fold(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4)
    .map((w) => w.slice(0, 5));
}

/**
 * Gathers the lore a new adventure at a place is written from. Pages count as tied to the place when its page or its region's page links to them, or when they link back to the place or the region; links of the place itself weigh most.
 */
export function gatherLore(world: LoadedWorld, place: AdventurePlace): AdventureLore {
  const pages = world.lore.filter((p) => p.kind !== 'rules');
  const byPage = new Map(world.lore.map((p) => [p.id, p]));
  const titleOf = (id: string) => byPage.get(id)?.title;
  const placePage = byPage.get(place.id) ?? null;
  const regionPage = byPage.get(place.region) ?? null;
  const weight = new Map<string, number>();
  const add = (id: string, w: number) => weight.set(id, (weight.get(id) ?? 0) + w);
  for (const id of placePage ? wikiLinks(placePage.body) : []) add(id, 3);
  for (const id of regionPage ? wikiLinks(regionPage.body) : []) add(id, 1);
  for (const p of pages) {
    const links = wikiLinks(p.body);
    if (links.includes(place.id)) add(p.id, 2);
    if (links.includes(place.region)) add(p.id, 1);
  }
  const top = (kind: LoreEntry['kind']) =>
    pages
      .filter((p) => p.kind === kind && (weight.get(p.id) ?? 0) > 0)
      .sort((a, b) => (weight.get(b.id) ?? 0) - (weight.get(a.id) ?? 0) || a.id.localeCompare(b.id))
      .slice(0, PER_KIND)
      .map((p) => loreSnippet(p, titleOf));
  const lore: ConceptLore = {
    place: placePage && loreSnippet(placePage, titleOf),
    region: regionPage && loreSnippet(regionPage, titleOf),
    peoples: top('people'),
    factions: top('faction'),
    creatures: top('creature'),
  };
  const byId = new Map<string, LoreSnippet>();
  for (const s of [lore.place, lore.region, ...lore.peoples, ...lore.factions, ...lore.creatures]) if (s) byId.set(s.id, s);

  // Creatures of this land first: those whose name comes up in the lore of the place, its region and its creatures.
  const land = fold([lore.place, lore.region, ...lore.creatures].map((s) => (s ? `${s.summary} ${s.text}` : '')).join(' '));
  const scored = world.bestiary.map((e, i) => ({ e, i, score: stemsOf(`${e.id} ${e.name}`).filter((s) => land.includes(s)).length }));
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  const bestiary = scored.slice(0, BESTIARY_MAX).map(({ e }) => ({ id: e.id, name: e.name, about: firstSentence(e.description) }));
  return { ...lore, byId, bestiary };
}
