import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadCampaign, loadLibrary, loadWorldCampaign } from '../src/loader';
import { campaignPackFiles } from '../src/pack-writer';
import { CONTENT_ROOT } from './helpers';

function writePack(dir: string, files: { path: string; text: string }[]) {
  for (const f of files) {
    mkdirSync(dirname(join(dir, f.path)), { recursive: true });
    writeFileSync(join(dir, f.path), f.text);
  }
}

describe('campaign pack writer', () => {
  const lib = loadLibrary(CONTENT_ROOT);
  const world = lib.worlds.get('eryndor')!;
  const shipped = lib.campaigns.get('stypa-w-zatoce')!;

  it('marks hand-written packs as not generated', () => {
    for (const c of lib.campaigns.values()) expect(c.pack.generated).toBe(false);
  });

  it('writes a pack that loads back the same, against its world too', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mk-writer-'));
    const campaign = { pack: { ...shipped.pack, id: 'kopia', generated: true }, npcs: shipped.npcs, locations: shipped.locations };
    writePack(dir, campaignPackFiles(campaign, 'Campaign pack: a copy.'));
    const back = loadWorldCampaign(dir, world);
    expect(back.pack).toEqual(campaign.pack);
    expect(back.npcs).toEqual(shipped.npcs);
    expect(back.locations).toEqual(shipped.locations);
    expect(back.worldId).toBe('eryndor');
    const text = readFileSync(join(dir, 'campaign.yaml'), 'utf8');
    expect(text.startsWith('# Campaign pack: a copy.\n')).toBe(true);
    // Keys in the hand-written order, and long paragraphs on one line each.
    expect(text.indexOf('id:')).toBeLessThan(text.indexOf('title:'));
    expect(text.split('\n').find((l) => l.startsWith('premise:'))!.length).toBeGreaterThan(200);
  });

  it('checks a pack against the world: place on the map, month in the calendar, threats in the bestiary', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mk-writer-'));
    writePack(dir, campaignPackFiles({ pack: { ...shipped.pack, worldPlace: 'atlantyda' }, npcs: shipped.npcs, locations: shipped.locations }));
    expect(() => loadWorldCampaign(dir, world)).toThrow(/worldPlace atlantyda is not on the map/);
    writePack(dir, campaignPackFiles({ pack: { ...shipped.pack, startDate: { month: 'Luty', day: 3 } }, npcs: shipped.npcs, locations: shipped.locations }));
    expect(() => loadWorldCampaign(dir, world)).toThrow(/startDate month Luty/);
    writePack(dir, campaignPackFiles({ pack: shipped.pack, npcs: shipped.npcs, locations: shipped.locations.map((l, i) => (i ? l : { ...l, threats: ['smok'] })) }));
    expect(() => loadWorldCampaign(dir, world)).toThrow(/unknown threat smok/);
    // The plain loader knows nothing of the world.
    expect(loadCampaign(dir).pack.id).toBe(shipped.pack.id);
  });
});
