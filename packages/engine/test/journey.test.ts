import { describe, expect, it } from 'vitest';
import { worldMapSchema } from '../src/content';
import { journey } from '../src/journey';

const map = worldMapSchema.parse({
  width: 1000,
  height: 500,
  levels: [{ file: 'm.webp', width: 1000 }],
  kmWide: 1000,
  kmPerDay: 26,
  regions: [{ id: 'west', name: 'Zachód', x: 0.1, y: 0.5 }, { id: 'mid', name: 'Środek', x: 0.5, y: 0.5 }, { id: 'east', name: 'Wschód', x: 0.9, y: 0.5 }],
  places: [
    { id: 'port', name: 'Port', region: 'west', x: 0.1, y: 0.5 },
    { id: 'grod', name: 'Gród', region: 'mid', x: 0.5, y: 0.5 },
    { id: 'bor', name: 'Bór', region: 'east', x: 0.9, y: 0.5 },
    { id: 'wies', name: 'Wieś', region: 'west', x: 0.12, y: 0.5 },
  ],
});

describe('journey', () => {
  it('counts the days on the road and the regions crossed, in order', () => {
    // 800 km as the crow flies, 1040 km of road, 40 days at 26 km a day.
    expect(journey(map, 'port', 'bor')).toEqual({ from: 'port', to: 'bor', days: 40, regions: ['west', 'mid', 'east'] });
  });

  it('a short walk is at least a day, within one region', () => {
    expect(journey(map, 'port', 'wies')).toEqual({ from: 'port', to: 'wies', days: 1, regions: ['west'] });
    expect(journey(map, 'port', 'nigdzie')).toBeNull();
  });
});
