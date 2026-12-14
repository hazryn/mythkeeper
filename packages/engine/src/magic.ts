import type { CharacterSheet } from './character';
import { HEALING_ELIXIR, SPELL_TIERS, type Elixir, type Ruleset, type Spell, type SpellTier } from './ruleset';
import type { LoreEntry } from './content';
import { potionCount } from './combat';

/** Level points a spell costs to learn, by tier. */
export const SPELL_COST: Record<SpellTier, number> = { sztuczka: 1, czar: 2, rytual: 3 };

export const SPELL_TIER_LABEL: Record<SpellTier, string> = { sztuczka: 'sztuczka', czar: 'czar', rytual: 'rytuał' };

/** The spells the hero knows, in the spell book's order. */
export function knownSpells(ruleset: Ruleset, sheet: Pick<CharacterSheet, 'spells'>): Spell[] {
  const known = new Set(sheet.spells ?? []);
  return ruleset.spells.filter((s) => known.has(s.id));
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

/** How many of an elixir the hero carries; the healing potion keeps its own counter. */
export function elixirCount(sheet: Pick<CharacterSheet, 'elixirs' | 'potions' | 'equipment'>, id: string): number {
  return id === HEALING_ELIXIR ? potionCount(sheet) : (sheet.elixirs?.[id] ?? 0);
}

/** Adds (or with a negative count takes) elixirs, never below zero. */
export function giveElixir(sheet: Pick<CharacterSheet, 'elixirs' | 'potions' | 'equipment'>, id: string, count = 1): number {
  const next = Math.max(0, elixirCount(sheet, id) + count);
  if (id === HEALING_ELIXIR) sheet.potions = next;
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
  return ruleset.elixirs.map((elixir) => ({ elixir, count: elixirCount(sheet, elixir.id) })).filter((e) => e.count > 0);
}

const TIER_HEADINGS: Record<SpellTier, string> = { sztuczka: 'Sztuczki', czar: 'Czary', rytual: 'Rytuały' };
const RARITY_HEADINGS: Record<Elixir['rarity'], string> = { pospolity: 'Pospolite', rzadki: 'Rzadkie', legendarny: 'Legendarne' };

function spellLine(s: Spell): string {
  const bits = [`poziom ${s.level}`, s.strain ? `Napięcie ${s.strain}` : 'bez Napięcia', s.damage ? `${s.damage} obrażeń` : '', s.heal ? `leczy ${s.heal}` : '', s.dc ? `test Wiedzy tajemnej ${s.dc}` : ''].filter(Boolean);
  return `- **${s.name}** (${bits.join(', ')}): ${s.effect}`;
}

/**
 * Wiki pages made from the ruleset itself: a spell book per school of the Art of Echo (`ksiega-<school>`) and the list of elixirs (`eliksiry`). They always say what the game really does, so nobody writes them twice.
 */
export function rulesetWikiPages(ruleset: Ruleset): LoreEntry[] {
  const books: LoreEntry[] = ruleset.schools
    .map((school) => {
      const spells = ruleset.spells.filter((s) => s.school === school.id);
      const body = SPELL_TIERS.map((tier) => {
        const list = spells.filter((s) => s.tier === tier).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, 'pl'));
        return list.length ? `## ${TIER_HEADINGS[tier]}\n\n${list.map(spellLine).join('\n')}` : '';
      })
        .filter(Boolean)
        .join('\n\n');
      return { id: `ksiega-${school.id}`, title: `Księga szkoły ${school.name}`, access: 'public' as const, kind: 'magic' as const, summary: `Czary szkoły ${school.name}: ${school.domain}`, aliases: [], allies: [], foes: [], body: `Sztuczki nie kosztują Napięcia Echa, czary kosztują trochę, rytuały dużo i trwają. Nowych czarów bohater uczy się za punkty z poziomów: sztuczka kosztuje ${SPELL_COST.sztuczka}, czar ${SPELL_COST.czar}, rytuał ${SPELL_COST.rytual}.\n\n${body}`, count: spells.length };
    })
    .filter((b) => b.count > 0)
    .map(({ count: _, ...b }) => b);
  if (!ruleset.elixirs.length) return books;
  const body = (['pospolity', 'rzadki', 'legendarny'] as const)
    .map((rarity) => {
      const list = ruleset.elixirs.filter((e) => e.rarity === rarity);
      return list.length ? `## ${RARITY_HEADINGS[rarity]}\n\n${list.map((e) => `- **${e.name}**${e.price ? ` (około ${e.price} srebrnych koron)` : ''}: ${e.effect}`).join('\n')}` : '';
    })
    .filter(Boolean)
    .join('\n\n');
  return [...books, { id: 'eliksiry', title: 'Eliksiry', access: 'public', kind: 'magic', summary: 'Mikstury i eliksiry, które można kupić, znaleźć albo uwarzyć, i co robią.', aliases: ['mikstury', 'eliksir', 'mikstura'], allies: [], foes: [], body: `Pospolite eliksiry sprzedaje zielarz w każdym większym miasteczku, rzadkie trzeba znaleźć albo zamówić u mistrza alchemii, legendarnych nie da się kupić.\n\n${body}` }];
}

/** What the purse holds now, in silver crowns. */
export function purse(sheet: Pick<CharacterSheet, 'coins'>): number {
  return Math.max(0, sheet.coins ?? 0);
}

/**
 * One hero's share of what changed hands in an exchange: coins and elixirs together. A payment the purse cannot cover fails whole, and so does whatever it would have bought (no free elixirs on credit). Returns what really happened.
 */
export function settleTrade(sheet: Pick<CharacterSheet, 'coins' | 'elixirs' | 'potions' | 'equipment'>, coins: number[], elixirs: { id: string; count: number }[]): { paid: boolean; coins: number; elixirs: { id: string; count: number; left: number }[]; short: number } {
  const total = coins.reduce((a, b) => a + b, 0);
  const have = purse(sheet);
  if (total < 0 && have + total < 0) return { paid: false, coins: 0, elixirs: [], short: -(have + total) };
  sheet.coins = have + total;
  const got = elixirs.map((e) => ({ ...e, left: giveElixir(sheet, e.id, e.count) }));
  return { paid: true, coins: total, elixirs: got, short: 0 };
}
