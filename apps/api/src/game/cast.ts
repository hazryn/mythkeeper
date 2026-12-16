import type { Location, Npc } from '@mythkeeper/engine';
import type { PackBundle } from '../content/content.service';
import type { CastLook } from '../entities/campaign.entity';

/** Labels of a group, not of one person. */
export const CROWD = /^(?:ludzie|tłum|goście|kupcy|klienci|wędrowcy|podróżni|strażnicy|żołnierze|grupa|kilku|kilka|paru|parę|dwóch|dwaj|dwie|obaj|obie|trzech|trzy|czterech|mieszkańcy|bywalcy|chłopi|wieśniacy|postacie|osoby|kobiety|dziewczyny|dziewczęta|dzieci|bracia|siostry|panie|panowie)(?!\p{L})/iu;
/** The first word of a label in the plural of men or of mixed company: "Pracownicy", "Mężczyźni", "Panowie", "Młodzi". "Obcy" and "pani" are one person. */
const PLURAL_HEAD = /(?:cy|owie|źni|zni|ani|ści|dzi|rzy)$/u;
const ONE = new Set(['obcy', 'pani']);

/** Tells whether a label names a group ("Mężczyźni w kapturach", "Pracownicy logistyczni"), not one person. */
export function crowdLabel(label: string): boolean {
  const head = (label.trim().match(/\p{L}+/u)?.[0] ?? '').toLowerCase();
  return CROWD.test(label.trim()) || (head.length >= 4 && PLURAL_HEAD.test(head) && !ONE.has(head));
}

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

/** The cast as the story changed it: a new look for the GM and, once painted, a new portrait. */
export function withLooks(bundle: PackBundle, looks: Record<string, CastLook> | null | undefined): PackBundle {
  if (!looks || !Object.keys(looks).length) return bundle;
  const npcs = bundle.campaign.npcs.map((n) => {
    const now = looks[n.id];
    return now ? { ...n, appearance: now.look || n.appearance, portrait: now.portrait ?? n.portrait } : n;
  });
  return { ...bundle, campaign: { ...bundle.campaign, npcs } };
}

/** A pack as one campaign plays it: its own extras, their changed looks and the places it added. */
export function castFor(pack: PackBundle, c: { extras?: Npc[] | null; looks?: Record<string, CastLook> | null; places?: Location[] | null }): PackBundle {
  return withPlaces(withLooks(withExtras(pack, c.extras), c.looks), c.places);
}
