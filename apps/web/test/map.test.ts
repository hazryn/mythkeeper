import { describe, expect, it } from 'vitest';
import { gapTo, leaderTo, mapRoads, placeLabels, type LabelBox, type MapPlace } from '../app/utils/map';

const place = (id: string, x: number, y: number, exits: string[], visited = true): MapPlace => ({ id, name: id, x, y, exits, visited, current: false, notes: [] });

describe('mapRoads', () => {
  it('draws each road once and marks the walked ones', () => {
    const roads = mapRoads([place('a', 10, 10, ['b']), place('b', 50, 10, ['a', 'c']), place('c', 90, 10, ['b'], false)]);
    expect(roads).toEqual([
      { a: { x: 10, y: 10 }, b: { x: 50, y: 10 }, walked: true },
      { a: { x: 50, y: 10 }, b: { x: 90, y: 10 }, walked: false },
    ]);
  });

  it('leaves out roads between two rumours and roads to places off the map', () => {
    expect(mapRoads([place('a', 10, 10, ['b', 'x'], false), place('b', 50, 10, ['a'], false)])).toEqual([]);
  });
});

describe('placeLabels', () => {
  const overlap = (a: LabelBox, b: LabelBox) => Math.max(0, Math.min(a.left + a.w, b.left + b.w) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.top + a.h, b.top + b.h) - Math.max(a.top, b.top));
  const opts = { width: 350, height: 262, pin: 9 };

  it('keeps every name clear of the others and inside the map on a crowded platform (16.12.2026)', () => {
    const pins = [
      { id: 'kawiarnia', x: 35, y: 80, w: 140, h: 20 },
      { id: 'hala', x: 93, y: 80, w: 85, h: 20 },
      { id: 'perony', x: 152, y: 80, w: 150, h: 20 },
      { id: 'kladka', x: 194, y: 122, w: 105, h: 20 },
      { id: 'nabrzeze', x: 253, y: 122, w: 70, h: 20 },
      { id: 'brama', x: 312, y: 122, w: 147, h: 36 },
      { id: 'boczna', x: 235, y: 163, w: 95, h: 20 },
      { id: 'zaplecze', x: 194, y: 181, w: 110, h: 20 },
      { id: 'magazyn', x: 294, y: 163, w: 147, h: 36 },
    ];
    const boxes = placeLabels(pins, opts);
    const all = pins.map((p) => boxes[p.id]!);
    for (const b of all) {
      expect(b.left).toBeGreaterThanOrEqual(0);
      expect(b.top).toBeGreaterThanOrEqual(0);
      expect(b.left + b.w).toBeLessThanOrEqual(opts.width);
      expect(b.top + b.h).toBeLessThanOrEqual(opts.height);
    }
    for (let i = 0; i < all.length; i++) for (let k = i + 1; k < all.length; k++) expect(overlap(all[i]!, all[k]!), `${pins[i]!.id} / ${pins[k]!.id}`).toBe(0);
    // No name lies over another place's pin.
    for (const p of pins) for (const q of pins) if (p.id !== q.id) expect(overlap(boxes[p.id]!, { left: q.x - 9, top: q.y - 9, w: 18, h: 18 }), `${p.id} over ${q.id}`).toBe(0);
    // A name nearer another place's pin than its own gets a line to its pin; most names need none.
    for (const p of pins) for (const q of pins) if (p.id !== q.id && gapTo(boxes[p.id]!, q) < gapTo(boxes[p.id]!, p)) expect(leaderTo(boxes[p.id]!, p, 9), `${p.id} nearer ${q.id}`).not.toBeNull();
    expect(pins.filter((p) => leaderTo(boxes[p.id]!, p, 9)).length).toBeLessThanOrEqual(3);
  });

  it('puts a lone name right under its pin, and a long one by the edge where it fits whole', () => {
    expect(placeLabels([{ id: 'a', x: 175, y: 100, w: 60, h: 20 }], opts).a).toMatchObject({ left: 145, top: 100 + 9 + 4 });
    const edge = placeLabels([{ id: 'a', x: 10, y: 100, w: 140, h: 20 }], opts).a!;
    expect(edge.left).toBeGreaterThanOrEqual(0);
    expect(overlap(edge, { left: 1, top: 91, w: 18, h: 18 })).toBe(0);
  });

  it('serves the most important names first: where the heroes are keeps the best spot', () => {
    const pins = [
      { id: 'a', x: 150, y: 100, w: 100, h: 20 },
      { id: 'b', x: 170, y: 100, w: 100, h: 20 },
    ];
    const here = placeLabels(pins, { ...opts, order: ['b', 'a'] });
    expect(here.b).toMatchObject({ left: 120, top: 113 });
  });
});
