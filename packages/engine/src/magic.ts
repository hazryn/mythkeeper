import type { CharacterSheet } from './character';
import { HEALING_ELIXIR, SPELL_TIERS, fillTerm, type Elixir, type Ruleset, type Spell, type SpellTier } from './ruleset';
import type { LoreEntry } from './content';
import { OFFENSIVE_SCHOOLS, potionCount } from './combat';
import { fold } from './text';

/** Level points a spell costs to learn, by tier. */
export const SPELL_COST: Record<SpellTier, number> = { sztuczka: 1, czar: 2, rytual: 3 };

export const SPELL_TIER_LABEL: Record<SpellTier, string> = { sztuczka: 'sztuczka', czar: 'czar', rytual: 'rytuał' };

/** The spells the hero knows, in the spell book's order. */
export function knownSpells(ruleset: Ruleset, sheet: Pick<CharacterSheet, 'spells'>): Spell[] {
  const known = new Set(sheet.spells ?? []);
  return ruleset.spells.filter((s) => known.has(s.id));
}

/** Four-letter word starts too common in Polish to tie a sentence to a spell ("przez", "wszystkie", "twoja"). */
const COMMON_STEMS = new Set(['prze', 'przy', 'wszy', 'ktor', 'tylk', 'jesz', 'kied', 'jesl', 'pote', 'nawe', 'bard', 'twoj', 'swoj', 'moje', 'moja', 'mozn', 'jest', 'beda', 'kazd', 'zaws', 'tego', 'teraz', 'tera', 'albo', 'dopo', 'okol', 'kilk', 'chwi', 'ktos', 'cos']);

function stems(text: string): Set<string> {
  return new Set((fold(text).match(/\p{L}{5,}/gu) ?? []).map((w) => w.slice(0, 4)).filter((w) => !COMMON_STEMS.has(w)));
}

/** Does what the player said fit this spell at all? The interpreter picks a hero's only spell for anything technical ("I plug the scanner into the intercom" cast as a blur), so a known spell counts only when the words touch its name or effect, or the player says they cast. Lenient on purpose: one shared word start is enough. */
export function fitsSpell(ruleset: Pick<Ruleset, 'terms'>, said: string, spell: Pick<Spell, 'name' | 'effect'>): boolean {
  const casting = [ruleset.terms.cast.me, ruleset.terms.spell, 'czar', 'zaklęcie', 'rzucam'];
  const words = stems(said);
  if (casting.some((c) => [...stems(c.length >= 5 ? c : `${c}xx`)].some((x) => words.has(x)))) return true;
  const own = stems(`${spell.name} ${spell.effect}`);
  return [...words].some((w) => own.has(w));
}

/** Above this level a side school teaches nothing more; its rituals never. */
export const MINOR_SCHOOL_MAX_LEVEL = 10;

/** Every school the hero can draw on: the path's own and its side school. */
export function allSchools(sheet: Pick<CharacterSheet, 'schools' | 'minorSchools'>): string[] {
  return [...sheet.schools, ...(sheet.minorSchools ?? [])];
}

/** Why the hero's path can never learn this spell, or null when it may (now or at a higher level). */
export function spellOutOfReach(ruleset: Ruleset, sheet: Pick<CharacterSheet, 'schools' | 'minorSchools'>, spell: Spell): string | null {
  const name = ruleset.schools.find((s) => s.id === spell.school)?.name ?? spell.school;
  if (sheet.schools.includes(spell.school)) return null;
  if (!(sheet.minorSchools ?? []).includes(spell.school)) return `Twoja ścieżka nie zna szkoły ${name}.`;
  if (spell.tier === 'rytual') return `Rytuały szkoły ${name} zna tylko ten, dla kogo to główna szkoła.`;
  if (spell.level > MINOR_SCHOOL_MAX_LEVEL) return `Poza główną szkołą tylko czary do poziomu ${MINOR_SCHOOL_MAX_LEVEL}.`;
  return null;
}

/** Spells of the hero's schools not learned yet and within the path's reach: what the phone offers for level points. */
export function learnableSpells(ruleset: Ruleset, sheet: Pick<CharacterSheet, 'spells' | 'schools' | 'minorSchools'>): Spell[] {
  const known = new Set(sheet.spells ?? []);
  return ruleset.spells.filter((s) => !known.has(s.id) && allSchools(sheet).includes(s.school) && !spellOutOfReach(ruleset, sheet, s));
}

/** A known spell named by id or by name (the interpreter may give either), or null. */
export function findKnownSpell(ruleset: Ruleset, sheet: Pick<CharacterSheet, 'spells'>, ref: string | null | undefined): Spell | null {
  if (!ref) return null;
  const want = ref.trim().toLowerCase();
  return knownSpells(ruleset, sheet).find((s) => s.id === want || s.name.toLowerCase() === want) ?? null;
}

/** How many of an elixir the hero carries; the healing potion (the ruleset's `terms.healingElixir`) keeps its own counter. */
export function elixirCount(sheet: Pick<CharacterSheet, 'elixirs' | 'potions' | 'equipment'>, id: string, healing: string = HEALING_ELIXIR): number {
  return id === healing ? potionCount(sheet) : (sheet.elixirs?.[id] ?? 0);
}

/** Adds (or with a negative count takes) elixirs, never below zero. */
export function giveElixir(sheet: Pick<CharacterSheet, 'elixirs' | 'potions' | 'equipment'>, id: string, count = 1, healing: string = HEALING_ELIXIR): number {
  const next = Math.max(0, elixirCount(sheet, id, healing) + count);
  if (id === healing) sheet.potions = next;
  else {
    const all = { ...(sheet.elixirs ?? {}) };
    if (next) all[id] = next;
    else delete all[id];
    sheet.elixirs = all;
  }
  return next;
}

/** Everything the hero carries from the elixir list, the healing potion included, with counts. */
export function carriedElixirs(ruleset: Ruleset, sheet: Pick<CharacterSheet, 'elixirs' | 'potions' | 'equipment'>): { elixir: Elixir; count: number }[] {
  return ruleset.elixirs.map((elixir) => ({ elixir, count: elixirCount(sheet, elixir.id, ruleset.terms.healingElixir) })).filter((e) => e.count > 0);
}

const RARITY_HEADINGS: Record<Elixir['rarity'], string> = { pospolity: 'Pospolite', rzadki: 'Rzadkie', legendarny: 'Legendarne' };

function spellLine(ruleset: Ruleset, s: Spell): string {
  const t = ruleset.terms;
  const bits = [`poziom ${s.level}`, s.strain ? `${t.strainShort} ${s.strain}` : `bez ${t.strainShortGen}`, s.damage ? `${s.damage} obrażeń` : '', s.heal ? `leczy ${s.heal}` : '', s.dc ? `${t.spellCheck} ${s.dc}` : ''].filter(Boolean);
  return `- **${s.name}** (${bits.join(', ')}): ${s.effect}`;
}

/**
 * Wiki pages made from the ruleset itself: a spell book per school (`ksiega-<school>`) and the list of elixirs (the ruleset's `terms.elixirPage`, `eliksiry` in Eryndor). They always say what the game really does, so nobody writes them twice. Titles and intros come from the ruleset's terms: a world without magic calls them program catalogues.
 */
export function rulesetWikiPages(ruleset: Ruleset): LoreEntry[] {
  const t = ruleset.terms;
  const books: LoreEntry[] = ruleset.schools
    .map((school) => {
      const spells = ruleset.spells.filter((s) => s.school === school.id);
      const body = SPELL_TIERS.map((tier) => {
        const list = spells.filter((s) => s.tier === tier).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, 'pl'));
        return list.length ? `## ${t.tierPlural[tier]}\n\n${list.map((s) => spellLine(ruleset, s)).join('\n')}` : '';
      })
        .filter(Boolean)
        .join('\n\n');
      const vars = { name: school.name, domain: school.domain, ...SPELL_COST };
      return { id: `ksiega-${school.id}`, title: fillTerm(t.book.title, vars), access: 'public' as const, kind: 'magic' as const, summary: fillTerm(t.book.summary, vars), aliases: [], allies: [], foes: [], body: `${fillTerm(t.book.intro, vars)}\n\n${body}`, count: spells.length };
    })
    .filter((b) => b.count > 0)
    .map(({ count: _, ...b }) => b);
  if (!ruleset.elixirs.length) return books;
  const body = (['pospolity', 'rzadki', 'legendarny'] as const)
    .map((rarity) => {
      const list = ruleset.elixirs.filter((e) => e.rarity === rarity);
      return list.length ? `## ${RARITY_HEADINGS[rarity]}\n\n${list.map((e) => `- **${e.name}**${e.price ? ` (około ${e.price} ${t.currency})` : ''}: ${e.effect}`).join('\n')}` : '';
    })
    .filter(Boolean)
    .join('\n\n');
  const page = t.elixirPage;
  return [...books, { id: page.id, title: page.title, access: 'public', kind: 'magic', summary: page.summary, aliases: page.aliases, allies: [], foes: [], body: `${page.intro}\n\n${body}` }];
}

/** Whether a school can hurt in a fight even with an improvised spell: the ruleset says so, or it is one of the d20 Mythkeeper schools of fire, ash and whisper. */
export function isOffensiveSchool(ruleset: Pick<Ruleset, 'schools'>, id: string): boolean {
  return ruleset.schools.find((s) => s.id === id)?.offensive ?? id in OFFENSIVE_SCHOOLS;
}

/** What the purse holds now, in the ruleset's money. */
export function purse(sheet: Pick<CharacterSheet, 'coins'>): number {
  return Math.max(0, sheet.coins ?? 0);
}

/**
 * One hero's share of what changed hands in an exchange: coins and elixirs together. A payment the purse cannot cover fails whole, and so does whatever it would have bought (no free elixirs on credit). Returns what really happened.
 */
export function settleTrade(sheet: Pick<CharacterSheet, 'coins' | 'elixirs' | 'potions' | 'equipment'>, coins: number[], elixirs: { id: string; count: number }[], healing: string = HEALING_ELIXIR): { paid: boolean; coins: number; elixirs: { id: string; count: number; left: number }[]; short: number } {
  const total = coins.reduce((a, b) => a + b, 0);
  const have = purse(sheet);
  if (total < 0 && have + total < 0) return { paid: false, coins: 0, elixirs: [], short: -(have + total) };
  sheet.coins = have + total;
  const got = elixirs.map((e) => ({ ...e, left: giveElixir(sheet, e.id, e.count, healing) }));
  return { paid: true, coins: total, elixirs: got, short: 0 };
}
