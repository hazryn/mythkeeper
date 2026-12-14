import { describe, expect, it } from 'vitest';
import { labelSide, mapRoads, type MapPlace } from '../app/utils/map';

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

describe('labelSide', () => {
  it('puts the label away from the roads', () => {
    const south = [place('a', 50, 40, ['b']), place('b', 50, 80, ['a'])];
    expect(labelSide(south[0], south)).toBe('above');
    const east = [place('a', 40, 50, ['b']), place('b', 60, 52, ['a'])];
    expect(labelSide(east[0], east)).toBe('left');
  });

  it('turns inwards near an edge instead of being cut off', () => {
    const edge = [place('a', 85, 40, ['b']), place('b', 60, 42, ['a'])];
    expect(labelSide(edge[0], edge)).toBe('left');
    const top = [place('a', 50, 8, ['b']), place('b', 50, 40, ['a'])];
    expect(labelSide(top[0], top)).toBe('below');
  });
});
