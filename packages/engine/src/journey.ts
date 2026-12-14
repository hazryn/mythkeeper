import type { WorldMap } from './content';

export interface Journey {
  from: string;
  to: string;
  /** Days on the road, at least one. */
  days: number;
  /** Region ids the road crosses, in order, the start's and the end's included. */
  regions: string[];
}

/**
 * The road between two places of the great map: as the crow flies, a third longer for the bends of real roads, at the map's walking pace. The regions crossed are those of the nearest named place (or region) at points along the way.
 */
export function journey(map: WorldMap, from: string, to: string): Journey | null {
  const a = map.places.find((p) => p.id === from);
  const b = map.places.find((p) => p.id === to);
  if (!a || !b) return null;
  const aspect = map.height / map.width;
  const dist = (x1: number, y1: number, x2: number, y2: number) => Math.hypot(x2 - x1, (y2 - y1) * aspect);
  const km = dist(a.x, a.y, b.x, b.y) * map.kmWide * 1.3;
  const anchors = [...map.places.map((p) => ({ x: p.x, y: p.y, region: p.region })), ...map.regions.map((r) => ({ x: r.x, y: r.y, region: r.id }))];
  const regions: string[] = [];
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const x = a.x + ((b.x - a.x) * i) / steps;
    const y = a.y + ((b.y - a.y) * i) / steps;
    const region = i === 0 ? a.region : i === steps ? b.region : anchors.reduce((best, p) => (dist(x, y, p.x, p.y) < dist(x, y, best.x, best.y) ? p : best)).region;
    if (regions.at(-1) !== region) regions.push(region);
  }
  return { from, to, days: Math.max(1, Math.round(km / map.kmPerDay)), regions: [...new Set(regions)] };
}
