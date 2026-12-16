import { Document } from 'yaml';
import type { CampaignPack, LoadedCampaign, Location, Npc } from './content';

/** One file of a campaign pack, relative to the pack folder. */
export interface PackFile {
  path: string;
  text: string;
}

/** Keys in the order the hand-written packs use, so a written pack reads like one of them. */
const PACK_ORDER: (keyof CampaignPack)[] = [
  'id', 'world', 'title', 'tagline', 'description', 'players', 'evenings', 'premise', 'opening', 'startLocation', 'startDate', 'startTime', 'worldPlace', 'startNpcs', 'cover', 'map', 'bondQuestion', 'chapters', 'gmSecrets', 'generated',
];
const NPC_ORDER: (keyof Npc)[] = ['id', 'name', 'stranger', 'given', 'family', 'aliases', 'role', 'people', 'appearance', 'personality', 'humor', 'knows', 'secrets', 'attitude', 'voice', 'voiceStyle', 'cast', 'portrait', 'portraitPrompt'];
const LOCATION_ORDER: (keyof Location)[] = ['id', 'name', 'description', 'mood', 'timeOfDay', 'weather', 'image', 'imagePrompt', 'ambience', 'music', 'exits', 'features', 'threats', 'safe', 'pin', 'hidden'];

function ordered<T extends object>(value: T, order: readonly (keyof T)[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of order) if (value[key] !== undefined) out[key as string] = value[key];
  for (const [key, v] of Object.entries(value)) if (!(key in out) && v !== undefined) out[key] = v;
  return out;
}

function yamlText(value: Record<string, unknown>, comment?: string): string {
  const doc = new Document(value);
  if (comment) doc.commentBefore = ` ${comment.replace(/\s*\n\s*/g, ' ')}`;
  // No folding: one paragraph stays one line, the way the hand-written packs keep them.
  return doc.toString({ lineWidth: 0, minContentWidth: 0 });
}

/** A campaign pack as the YAML files the loader reads: campaign.yaml, npcs/<id>.yaml and locations/<id>.yaml. Art is not included: it is copied beside them by whoever painted it. */
export function campaignPackFiles(campaign: LoadedCampaign, comment?: string): PackFile[] {
  return [
    { path: 'campaign.yaml', text: yamlText(ordered(campaign.pack, PACK_ORDER), comment) },
    ...campaign.npcs.map((n) => ({ path: `npcs/${n.id}.yaml`, text: yamlText(ordered(n, NPC_ORDER)) })),
    ...campaign.locations.map((l) => ({ path: `locations/${l.id}.yaml`, text: yamlText(ordered(l, LOCATION_ORDER)) })),
  ];
}
