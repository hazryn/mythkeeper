import { gmText, plainWiki, playerText, relevantPages, type LoreEntry } from '@mythkeeper/engine';
import type { Loaded } from './session.service';

/** Wiki pages the AI gets at most in one turn: the context has room for summaries, not whole pages. */
export const GM_WIKI_PAGES = 5;
/** Pages added on top of those for the lines that mean a page without naming it ("the wolf people" for the Fenrowie), found by the voice service. */
export const GM_WIKI_MEANT = 2;
/** The lines read for meaning: the newest ones, where a question about the world is asked. */
export const WIKI_MEANT_LINES = 3;

/** The pages the voice service may match a line with, as text: title, aliases and summary. Pages of rules for the GM are left out: no line at the table is about them. */
export function wikiMatchPages(lore: LoreEntry[]): { id: string; text: string }[] {
  return lore
    .filter((p) => p.kind !== 'rules')
    .map((p) => ({ id: p.id, text: `${p.title}${p.aliases.length ? ` (${p.aliases.join(', ')})` : ''}. ${p.summary || firstWords(plainWiki(playerText(p.body)), 320)}` }));
}

/** What the AI should know of the world now: the pages for where the story is and the heroes' peoples, then those named in the last words at the table, then those `meant` by them (page ids, best first). Secrets included: the GM may know them. */
export function gmWiki(l: Loaded, said: string[], meant: string[] = []): { title: string; text: string }[] {
  const world = l.bundle.world;
  const lore = world.lore;
  const titleOf = (id: string) => lore.find((p) => p.id === id)?.title;
  const place = l.bundle.campaign.pack.worldPlace;
  const region = world.world.map?.places.find((p) => p.id === place)?.region;
  const peoples = l.seats.map((s) => s.character?.sheet.ancestry).filter((a): a is string => !!a);
  const always = [place, region, ...peoples].filter((id): id is string => !!id);
  const named = relevantPages(lore, said, always, GM_WIKI_PAGES);
  const extra = meant.map((id) => lore.find((p) => p.id === id)).filter((p): p is LoreEntry => !!p && !named.includes(p)).slice(0, GM_WIKI_MEANT);
  return [...named, ...extra].map((p) => ({ title: p.title, text: p.summary || firstWords(plainWiki(gmText(p.body), titleOf), 320) }));
}

/** The text cut at a sentence end near `max` characters. */
export function firstWords(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return end > max / 2 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
}
