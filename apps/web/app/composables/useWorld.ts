import type { CampaignState, TableTerms } from '@mythkeeper/engine';

/** Eryndor's words, for the screens until a campaign's state brings its own. */
const ERYNDOR_TERMS: TableTerms = {
  currency: 'srebrnych koron',
  magicTitle: 'Magia Echa',
  strainShort: 'Napięcie',
  strainShortGen: 'Napięcia',
  spell: 'czar',
  spellGen: 'czaru',
  spellPlural: 'czary',
  spellsGen: 'czarów',
  cast: { me: 'Rzucam', you: 'Rzucasz', they: 'rzuca' },
  tiers: { sztuczka: 'sztuczka', czar: 'czar', rytual: 'rytuał' },
  potionInstr: 'miksturą leczniczą',
  healerInstr: 'mocą uzdrowiciela',
  healerLabel: 'Leczenie dłońmi',
  spellHint: 'Rzucasz czar, mówiąc, co robisz („rozmawiam z krukiem”). Wszystkie czary szkół są w wiki: stuknij szkołę.',
  strain: 'Napięcie Echa',
  elixir: 'eliksir',
  potionShort: 'mikstura',
  school: 'szkoła',
  schoolGen: 'szkoły',
};

export interface WorldLook {
  id: string;
  name: string;
  title: string;
  terms: TableTerms;
}

// The app runs in the browser only (ssr: false), so one shared ref is the whole app's world.
const world = shallowRef<WorldLook>({ id: 'eryndor', name: 'Eryndor', title: 'Kroniki Eryndoru', terms: ERYNDOR_TERMS });

/** The world the screen is in: its name and its words for the hero sheet (money, strain, spells). */
export function useWorld() {
  return readonly(world);
}

/** Puts the screen in a world: its colours and fonts (html data-world, see main.css) and, from a campaign's state, its words. */
export function enterWorld(from: string | Pick<CampaignState, 'worldId' | 'worldName' | 'worldTitle' | 'terms'>) {
  const id = typeof from === 'string' ? from : from.worldId;
  if (typeof from !== 'string' && (world.value.id !== id || JSON.stringify(world.value.terms) !== JSON.stringify(from.terms))) world.value = { id, name: from.worldName, title: from.worldTitle, terms: from.terms };
  document.documentElement.dataset.world = id;
}

/** A word with a capital first letter ("czar" -> "Czar"). */
export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
