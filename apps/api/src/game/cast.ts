import type { Location, Npc } from '@mythkeeper/engine';
import type { PackBundle } from '../content/content.service';

/** The pack's cast with the people the GM brought into this story; they then speak, show and remember like anyone else in it. */
export function withExtras(bundle: PackBundle, extras: Npc[] | null | undefined): PackBundle {
  if (!extras?.length) return bundle;
  return { ...bundle, campaign: { ...bundle.campaign, npcs: [...bundle.campaign.npcs, ...extras] } };
}

/** The adventure's places with those the heroes reached during play that it does not have; the story then moves, shows and remembers them like any other. */
export function withPlaces(bundle: PackBundle, places: Location[] | null | undefined): PackBundle {
  if (!places?.length) return bundle;
  return { ...bundle, campaign: { ...bundle.campaign, locations: [...bundle.campaign.locations, ...places] } };
}
