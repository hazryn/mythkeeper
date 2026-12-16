import { describe, expect, it } from 'vitest';
import { fitSchematic, knownPlaces, placePins } from '../src';

const loc = (id: string, exits: string[], pin?: { x: number; y: number }) => ({ id, name: id, description: '', mood: '', timeOfDay: '', weather: '', ambience: 'silence', music: 'dread', exits, features: [], threats: [], safe: false, hidden: false, ...(pin ? { pin } : {}) });

describe('placePins', () => {
  const station = [loc('hala', ['kawiarnia', 'perony']), loc('kawiarnia', ['hala']), loc('perony', ['hala', 'strefa']), loc('strefa', ['perony'])];

  it('lays out a map without a drawing from the start, every place apart from the others', () => {
    const laid = placePins(station, 'hala');
    expect(laid.every((l) => l.pin)).toBe(true);
    const pins = laid.map((l) => l.pin!);
    for (let i = 0; i < pins.length; i++) for (let k = i + 1; k < pins.length; k++) expect(Math.hypot(pins[i]!.x - pins[k]!.x, pins[i]!.y - pins[k]!.y)).toBeGreaterThan(5);
  });

  it('keeps the places already laid out where they were when a new one is found', () => {
    const before = placePins(station, 'hala');
    const after = placePins([...station, loc('p-schody', ['strefa'])], 'hala');
    expect(after.slice(0, 4).map((l) => l.pin)).toEqual(before.map((l) => l.pin));
    expect(after[4]!.pin).toBeDefined();
  });

  it('puts a place found on a drawn map next to the place it was found from, inside the map', () => {
    const drawn = [loc('gospoda', ['plac'], { x: 20, y: 30 }), loc('plac', ['gospoda'], { x: 50, y: 50 }), loc('p-brama', ['plac'])];
    const laid = placePins(drawn, 'gospoda');
    expect(laid.slice(0, 2).map((l) => l.pin)).toEqual([{ x: 20, y: 30 }, { x: 50, y: 50 }]);
    const gate = laid[2]!.pin!;
    expect(Math.hypot(gate.x - 50, gate.y - 50)).toBeLessThan(25);
    expect(gate.x).toBeGreaterThanOrEqual(4);
    expect(gate.x).toBeLessThanOrEqual(96);
  });

  it('shows a place found during play on the map from the place it was found at, by the road back', () => {
    const laid = placePins([...station, loc('p-zaplecze', ['kawiarnia'])], 'hala');
    const map = knownPlaces(laid, ['hala'], 'kawiarnia');
    expect(map.map((p) => p.id)).toContain('p-zaplecze');
    expect(map.find((p) => p.id === 'kawiarnia')!.exits).toContain('p-zaplecze');
  });
});

describe('fitSchematic', () => {
  it('centres the known places in the frame and keeps them inside it', () => {
    const fitted = fitSchematic([{ x: -30, y: 0 }, { x: 0, y: 0 }, { x: 9, y: 12 }]);
    for (const p of fitted) {
      expect(p.x).toBeGreaterThanOrEqual(5);
      expect(p.x).toBeLessThanOrEqual(95);
      expect(p.y).toBeGreaterThanOrEqual(5);
      expect(p.y).toBeLessThanOrEqual(95);
    }
  });
  it('puts a lone place in the middle', () => {
    expect(fitSchematic([{ x: 7, y: -3 }])).toEqual([{ x: 50, y: 50 }]);
  });
});
