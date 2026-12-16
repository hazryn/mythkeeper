import type { MapView } from '@mythkeeper/engine';

export type MapPlace = MapView['places'][number];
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

/** A name's box on the map, in pixels from the map's top left corner. */
export interface LabelBox {
  left: number;
  top: number;
  w: number;
  h: number;
}

/** Space between a pin and its name. */
const LABEL_GAP = 4;

/** How far a point is from a name's box: 0 inside it. */
export function gapTo(b: LabelBox, p: { x: number; y: number }): number {
  return Math.hypot(Math.max(b.left - p.x, 0, p.x - b.left - b.w), Math.max(b.top - p.y, 0, p.y - b.top - b.h));
}

/** How much of a road runs under a name's box, sampled along the road. */
function roadUnder(b: LabelBox, a: { x: number; y: number }, c: { x: number; y: number }): number {
  let n = 0;
  for (let i = 1; i < 16; i++) {
    const x = a.x + ((c.x - a.x) * i) / 16;
    const y = a.y + ((c.y - a.y) * i) / 16;
    if (x > b.left && x < b.left + b.w && y > b.top && y < b.top + b.h) n++;
  }
  return n;
}

/**
 * Where a name's leader line meets its box, when the name had to move away from its pin (a crowded map has no free spot right beside every pin): the nearest point of the box, or null for a name close enough to read as the pin's own.
 */
export function leaderTo(b: LabelBox, p: { x: number; y: number }, pin: number): { x: number; y: number } | null {
  if (gapTo(b, p) <= pin + LABEL_GAP + 3) return null;
  return { x: Math.min(Math.max(p.x, b.left), b.left + b.w), y: Math.min(Math.max(p.y, b.top), b.top + b.h) };
}

function overlapArea(a: LabelBox, b: LabelBox): number {
  return Math.max(0, Math.min(a.left + a.w, b.left + b.w) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.top + a.h, b.top + b.h) - Math.max(a.top, b.top));
}

/**
 * Where each place's name goes, so that no two names cover each other or another place's pin and none runs off the map: crowded schematics (a platform with its stairs, alleys and docks) piled names on top of each other (16.12.2026). The names are served one by one, the most important first (`order`: where the heroes are, then where they have been); each takes the cheapest spot around its pin (under, over, beside, at a corner, then a line or two further out), pulled inside the map at the edges, where covering another name costs most, then a name nearer another place's pin than its own, then covering a pin, a road, or a leader line through other names. A few more rounds let each name look again with all the others out. A name that still ends up away from its pin gets a leader line (`leaderTo`).
 */
export function placeLabels(
  pins: readonly { id: string; x: number; y: number; w: number; h: number }[],
  opts: { width: number; height: number; pin: number; order?: readonly string[]; roads?: readonly { a: { x: number; y: number }; b: { x: number; y: number } }[] },
): Record<string, LabelBox> {
  const { width, height, pin: r } = opts;
  const rank = (id: string) => {
    const i = opts.order?.indexOf(id) ?? -1;
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const queue = pins.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p.id) - rank(b.p.id) || a.i - b.i).map((x) => x.p);
  const dots = pins.map((p) => ({ left: p.x - r, top: p.y - r, w: 2 * r, h: 2 * r }));
  const out: Record<string, LabelBox> = {};
  const g = LABEL_GAP;
  /** The best spot for one name, the names already out (all but its own) taken as they are. */
  const bestFor = (p: (typeof pins)[number]): LabelBox => {
    const { w, h } = p;
    const others = Object.entries(out).filter(([id]) => id !== p.id).map(([, b]) => b);
    const spots: [number, number][] = [];
    for (const far of [0, h + g, 2 * (h + g)]) {
      const below = p.y + r + g + far;
      const above = p.y - r - g - h - far;
      spots.push(
        [p.x - w / 2, below],
        [p.x - w / 2, above],
        [p.x + r + g + far, p.y - h / 2],
        [p.x - r - g - w - far, p.y - h / 2],
        [p.x - r, below],
        [p.x + r - w, below],
        [p.x - r, above],
        [p.x + r - w, above],
        [p.x + r / 2 + far, below],
        [p.x - r / 2 - w - far, below],
        [p.x + r / 2 + far, above],
        [p.x - r / 2 - w - far, above],
      );
    }
    let best: { box: LabelBox; cost: number } | null = null;
    spots.forEach(([x, y], i) => {
      const left = Math.min(Math.max(0, x), Math.max(0, width - w));
      const top = Math.min(Math.max(0, y), Math.max(0, height - h));
      const box = { left, top, w, h };
      const covered = others.reduce((s, b) => s + overlapArea(box, b), 0);
      const pinned = dots.reduce((s, d) => s + overlapArea(box, d), 0);
      // A name nearer another place's pin than its own reads as that place's name.
      const own = gapTo(box, p);
      const misread = pins.filter((q) => q.id !== p.id && gapTo(box, q) < own).length;
      const roads = (opts.roads ?? []).reduce((s, road) => s + roadUnder(box, road.a, road.b), 0);
      // A name away from its pin gets a leader line; one that runs through other names, or a name over another's line, muddles both.
      const end = leaderTo(box, p, r);
      let crossed = end ? others.reduce((s, b) => s + roadUnder(b, p, end), 0) : 0;
      for (const q of pins) {
        const theirs = q.id !== p.id && out[q.id] ? leaderTo(out[q.id]!, q, r) : null;
        if (theirs) crossed += roadUnder(box, q, theirs);
      }
      // Covering a name is worst, then a name misread for another place's, then covering a pin; then a road under the name, a spot further round the pin, and one pulled far from where it was meant.
      const cost = covered * 20 + misread * 3000 + pinned * 10 + roads * 40 + crossed * 60 + i * 2 + own * 3 + (Math.abs(left - x) + Math.abs(top - y)) * 2;
      if (!best || cost < best.cost) best = { box, cost };
    });
    return (best as { box: LabelBox } | null)!.box;
  };
  // First come, first served; then a few rounds in which each name looks again with all the others out, which frees the spots the first round gave away too early.
  for (const p of queue) out[p.id] = bestFor(p);
  for (let round = 0; round < 4; round++) for (const p of queue) out[p.id] = bestFor(p);
  return out;
}
