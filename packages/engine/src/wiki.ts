import { fold } from './text';

/**
 * The world wiki: Markdown pages of the world's lore, linked with [[page]] or [[page|text]]. A page may hold secrets for the Game Master in `:::gm` ... `:::` blocks: the players never see them, the AI does.
 *
 * Pages are parsed here into plain blocks and inline pieces, so the screens draw them as components and no HTML from a content file ever reaches a page.
 */

export type WikiInline = { t: 'text'; text: string } | { t: 'strong'; text: string } | { t: 'em'; text: string } | { t: 'link'; page: string; text: string };

export type WikiBlock = { t: 'heading'; level: 2 | 3; text: string } | { t: 'paragraph'; inlines: WikiInline[] } | { t: 'list'; items: WikiInline[][] } | { t: 'quote'; inlines: WikiInline[] };

const LINK = /\[\[([a-z0-9-]+)(?:\|([^\]]+))?\]\]/g;
const GM_BLOCK = /^:::gm[^\n]*\n[\s\S]*?^:::\s*$/gm;

/** The page as the players may read it: without the Game Master's secrets. */
export function playerText(body: string): string {
  return body.replace(GM_BLOCK, '').replace(/\n{3,}/g, '\n\n').trim();
}

/** The page as the Game Master reads it: secrets kept, their fences dropped. */
export function gmText(body: string): string {
  return body.replace(/^:::gm[^\n]*\n/gm, '').replace(/^:::\s*$/gm, '').trim();
}

/** Every page a body links to, in order, without repeats. */
export function wikiLinks(body: string): string[] {
  return [...new Set([...body.matchAll(LINK)].map((m) => m[1]!))];
}

/** Text with the link markup replaced by the words shown, for the model and for search. */
export function plainWiki(body: string, titleOf: (id: string) => string | undefined = () => undefined): string {
  return body.replace(LINK, (_, id: string, text?: string) => text ?? titleOf(id) ?? id).replace(/\*\*|__|\*/g, '');
}

function inlines(text: string, titleOf: (id: string) => string | undefined): WikiInline[] {
  const out: WikiInline[] = [];
  const re = /\[\[([a-z0-9-]+)(?:\|([^\]]+))?\]\]|\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > at) out.push({ t: 'text', text: text.slice(at, m.index) });
    if (m[1]) out.push({ t: 'link', page: m[1], text: m[2] ?? titleOf(m[1]) ?? m[1] });
    else if (m[3]) out.push({ t: 'strong', text: m[3] });
    else if (m[4]) out.push({ t: 'em', text: m[4] });
    at = m.index! + m[0].length;
  }
  if (at < text.length) out.push({ t: 'text', text: text.slice(at) });
  return out;
}

/** Parses the Markdown the wiki uses: ## and ### headings, paragraphs, - lists, > quotes, **bold**, *italic* and [[links]]. Anything else is plain text. */
export function parseWiki(body: string, titleOf: (id: string) => string | undefined = () => undefined): WikiBlock[] {
  const blocks: WikiBlock[] = [];
  let para: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ t: 'paragraph', inlines: inlines(para.join(' '), titleOf) });
    if (list.length) blocks.push({ t: 'list', items: list.map((i) => inlines(i, titleOf)) });
    para = [];
    list = [];
  };
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (!line || /^-{3,}$/.test(line)) {
      flush();
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      blocks.push({ t: 'heading', level: h[1]!.length <= 2 ? 2 : 3, text: plainWiki(h[2]!, titleOf) });
      continue;
    }
    const li = /^[-*]\s+(.*)$/.exec(line);
    if (li) {
      if (para.length) flush();
      list.push(li[1]!);
      continue;
    }
    const q = /^>\s?(.*)$/.exec(line);
    if (q) {
      flush();
      blocks.push({ t: 'quote', inlines: inlines(q[1]!, titleOf) });
      continue;
    }
    if (list.length) flush();
    para.push(line);
  }
  flush();
  return blocks;
}

export interface WikiPageRef {
  id: string;
  title: string;
  aliases: string[];
}

/** The word as it may appear declined ("Fenrowie" -> "Fenrów", "Bryndale" -> "Bryndalu"): long words match on their first letters only. */
function stem(word: string): string {
  const w = fold(word.trim());
  return w.length > 5 ? w.slice(0, Math.max(5, w.length - 2)) : w;
}

/**
 * The pages worth the AI's attention now: the ones always in play (where the story is, the heroes' peoples) first, then those whose name or alias comes up in what was just said, most recent mention first. At most `max`.
 */
export function relevantPages<T extends WikiPageRef>(pages: T[], said: string[], always: string[], max: number): T[] {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const picked: T[] = [];
  const add = (p: T | undefined) => {
    if (p && !picked.includes(p) && picked.length < max) picked.push(p);
  };
  always.forEach((id) => add(byId.get(id)));
  const keys = pages.map((p) => ({ p, stems: [p.title, ...p.aliases].filter((n) => n.trim().length >= 3).map(stem) }));
  for (const text of [...said].reverse()) {
    const words = ` ${fold(text).replace(/[^a-z0-9' ]+/g, ' ')} `;
    for (const { p, stems } of keys) if (stems.some((s) => words.includes(` ${s}`))) add(p);
  }
  return picked;
}
