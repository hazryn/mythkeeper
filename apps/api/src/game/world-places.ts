import { fold, type Location } from '@mythkeeper/engine';
import type { PackBundle } from '../content/content.service';
import type { WorldPlace } from '../entities';

/** A place's name as it is kept with the world: folded, the words only ("Kawiarnia 'Przystanek'" is "kawiarnia przystanek"). */
export function placeKey(name: string): string {
  return fold(name)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 80);
}

/** The spot of the world a story's places belong to: its place on the great map, or the adventure itself when it has none. */
export function areaOf(bundle: PackBundle): { worldId: string; area: string } {
  return { worldId: bundle.world.world.id, area: bundle.campaign.pack.worldPlace ?? `pack-${bundle.campaign.pack.id}` };
}

/** A kept place as a story plays it, under an id of its own, with roads to the given places. */
export function keptLocation(k: Pick<WorldPlace, 'name' | 'location'>, exits: string[], id: string): Location {
  return { ...k.location, id, name: k.name, exits, features: k.location.features ?? [], threats: [], hidden: false };
}
