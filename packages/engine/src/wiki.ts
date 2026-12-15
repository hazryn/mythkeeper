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

/** Letters a declined form may add after a name's stem: "Nahl" -> "Nahlu", "Durn" -> "Durnowie". */
const MAX_ENDING = 4;
const WORD = /[\p{L}\p{N}']+/gu;
const DIACRITIC = /[ąćęłńóśźż]/;

interface NameWord {
  /** The stem the said word must start with, folded and, when the name keeps its diacritics, as written. */
  folded: string;
  exact: string | null;
  /** Written with a capital: a proper name, so the lower-case common word ("Żar" and "żar", "Ludzie" and "ludzi") does not count. */
  proper: boolean;
}

/** The part of a word that stays when it is declined: long words lose their last letters ("Fenrowie" -> "Fenro", "Bryndale" -> "Brynda"). */
function stemOf(word: string): string {
  return word.length > 5 ? word.slice(0, Math.max(5, word.length - 2)) : word;
}

function nameWords(name: string): NameWord[] {
  return (name.match(WORD) ?? []).map((w) => {
    const lower = w.toLowerCase();
    const folded = stemOf(fold(w));
    // A short name with Polish letters is told from a common word by them: "Nić" is not "nic", "Żar" is not "zaraza".
    const exact = folded.length <= 4 && DIACRITIC.test(lower) ? stemOf(lower) : null;
    return { folded, exact, proper: w[0] !== w[0]!.toLowerCase() };
  });
}

interface SaidWord {
  folded: string;
  lower: string;
  proper: boolean;
}

function wordMatches(n: NameWord, w: SaidWord, caseless: boolean, plain: boolean): boolean {
  if (n.proper && !caseless && !w.proper) return false;
  const stem = n.exact && !plain ? n.exact : n.folded;
  const word = n.exact && !plain ? w.lower : w.folded;
  return word.startsWith(stem) && word.length - stem.length <= MAX_ENDING;
}

/** True when the name, declined or not, is said in the text. A text typed all in lower case, or without Polish letters, is read more leniently. */
function mentions(name: NameWord[], said: SaidWord[], caseless: boolean, plain: boolean): boolean {
  for (let i = 0; i + name.length <= said.length; i++) {
    if (name.every((n, j) => wordMatches(n, said[i + j]!, caseless, plain))) return true;
  }
  return false;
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
  const keys = pages.map((p) => ({ p, names: [p.title, ...p.aliases].filter((n) => n.trim().length >= 3).map(nameWords) }));
  for (const text of [...said].reverse()) {
    const words = (text.match(WORD) ?? []).map((w) => ({ folded: fold(w), lower: w.toLowerCase(), proper: w[0] !== w[0]!.toLowerCase() }));
    const caseless = text === text.toLowerCase();
    const plain = !DIACRITIC.test(text.toLowerCase());
    for (const { p, names } of keys) if (names.some((n) => mentions(n, words, caseless, plain))) add(p);
  }
  return picked;
}
