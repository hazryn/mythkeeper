import { gmText, plainWiki, relevantPages } from '@mythkeeper/engine';
import type { Loaded } from './session.service';

/** Wiki pages the AI gets at most in one turn: the context has room for summaries, not whole pages. */
export const GM_WIKI_PAGES = 5;

/** What the AI should know of the world now: the pages for where the story is and the heroes' peoples, then those named in the last words at the table. Secrets included: the GM may know them. */
export function gmWiki(l: Loaded, said: string[]): { title: string; text: string }[] {
  const world = l.bundle.world;
  const lore = world.lore;
  const titleOf = (id: string) => lore.find((p) => p.id === id)?.title;
  const place = l.bundle.campaign.pack.worldPlace;
  const region = world.world.map?.places.find((p) => p.id === place)?.region;
  const peoples = l.seats.map((s) => s.character?.sheet.ancestry).filter((a): a is string => !!a);
  const always = [place, region, ...peoples].filter((id): id is string => !!id);
  return relevantPages(lore, said, always, GM_WIKI_PAGES).map((p) => ({ title: p.title, text: p.summary || firstWords(plainWiki(gmText(p.body), titleOf), 320) }));
}

/** The text cut at a sentence end near `max` characters. */
export function firstWords(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return end > max / 2 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
}
