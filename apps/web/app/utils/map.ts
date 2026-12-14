import type { MapView } from '@mythkeeper/engine';

export type MapPlace = MapView['places'][number];
export type LabelSide = 'above' | 'below' | 'left' | 'right';
export interface MapRoad {
  a: { x: number; y: number };
  b: { x: number; y: number };
  /** Both ends visited: the heroes walked it, or could have. */
  walked: boolean;
}

/** Each known road once, drawn only when at least one end has been visited: a road between two places known only by rumour is not known. */
export function mapRoads(places: readonly MapPlace[]): MapRoad[] {
  const byId = new Map(places.map((p) => [p.id, p]));
  const seen = new Set<string>();
  const out: MapRoad[] = [];
  for (const p of places) {
    for (const e of p.exits) {
      const q = byId.get(e);
      const key = [p.id, e].sort().join('|');
      if (!q || seen.has(key) || (!p.visited && !q.visited)) continue;
      seen.add(key);
      out.push({ a: { x: p.x, y: p.y }, b: { x: q.x, y: q.y }, walked: p.visited && q.visited });
    }
  }
  return out;
}

/** Where a place's label goes: on the side away from its roads, so it never covers a trail, and turned inwards near an edge of the map so it is not cut off. */
export function labelSide(p: MapPlace, places: readonly MapPlace[]): LabelSide {
  let dx = 0;
  let dy = 0;
  for (const e of p.exits) {
    const q = places.find((x) => x.id === e);
    if (q) {
      dx += q.x - p.x;
      // The map is 4:3: a percent of height is shorter than a percent of width.
      dy += (q.y - p.y) * 0.75;
    }
  }
  let s: LabelSide = Math.abs(dy) >= Math.abs(dx) ? (dy > 0 ? 'above' : 'below') : dx > 0 ? 'left' : 'right';
  if (s === 'right' && p.x > 70) s = 'left';
  if (s === 'left' && p.x < 30) s = 'right';
  if (s === 'above' && p.y < 12) s = 'below';
  if (s === 'below' && p.y > 88) s = 'above';
  return s;
}
