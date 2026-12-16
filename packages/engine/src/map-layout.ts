import type { Location } from './content';

/** One road on the schematic map, in units where a percent of the map's height is 1 and a percent of its width is 4/3 (the map is 4:3). */
const STEP = 12;
/** Directions tried for a new place, turned from the road that led to its neighbour: straight on first, then ever wider. */
const TURNS = [0, 45, -45, 90, -90, 135, -135, 180];

/**
 * Gives a pin to every place that has none, next to a neighbour that has one, along the roads from the start: a place found during play lands beside the place it was found from, and the ones already on the map never move. With no pins at all (an adventure without a drawn map) the whole map is laid out this way, from the start outwards. Pins of a drawn map stay inside it; a laid-out map is fitted to the frame by fitSchematic.
 */
export function placePins(locations: readonly Location[], start: string | null): Location[] {
  const drawn = locations.some((l) => l.pin);
  const at = new Map<string, { u: number; v: number }>();
  const heading = new Map<string, number>();
  for (const l of locations) if (l.pin) at.set(l.id, { u: (l.pin.x * 4) / 3, v: l.pin.y });
  const roads = new Map<string, string[]>(locations.map((l) => [l.id, [...l.exits]]));
  for (const l of locations) for (const e of l.exits) if (roads.has(e) && !roads.get(e)!.includes(l.id)) roads.get(e)!.push(l.id);
  const first = locations.find((l) => l.id === start) ?? locations[0];
  if (!at.size && first) at.set(first.id, { u: 0, v: 0 });
  const free = (u: number, v: number) => [...at.values()].every((p) => Math.hypot(p.u - u, p.v - v) >= STEP * 0.75);
  const put = (id: string, from: string) => {
    const o = at.get(from)!;
    const base = heading.get(from) ?? 0;
    for (const far of [1, 1.5, 2, 3]) {
      for (const turn of TURNS) {
        const a = ((base + turn) * Math.PI) / 180;
        let u = o.u + Math.cos(a) * STEP * far;
        let v = o.v + Math.sin(a) * STEP * far;
        if (drawn) (u = Math.min(Math.max(u, 6), 127)), (v = Math.min(Math.max(v, 6), 94));
        if (free(u, v) || far === 3) {
          at.set(id, { u, v });
          heading.set(id, base + turn);
          return;
        }
      }
    }
  };
  const queue = locations.filter((l) => at.has(l.id)).map((l) => l.id);
  for (let i = 0; i < queue.length || (first && locations.some((l) => !at.has(l.id))); i++) {
    // A place no road reaches yet is laid beside the start.
    if (i >= queue.length) {
      const lost = locations.find((l) => !at.has(l.id))!;
      put(lost.id, first!.id);
      queue.push(lost.id);
      continue;
    }
    const id = queue[i]!;
    for (const next of roads.get(id) ?? []) {
      if (at.has(next) || !roads.has(next)) continue;
      put(next, id);
      queue.push(next);
    }
  }
  return locations.map((l) => {
    const p = at.get(l.id);
    return l.pin || !p ? l : { ...l, pin: { x: round((p.u * 3) / 4), y: round(p.v) } };
  });
}

/** Fits a laid-out map to the frame: the known places centred and spread over it, a road never longer than about a third of the map's width, so two places do not stand at its far ends. */
export function fitSchematic<T extends { x: number; y: number }>(places: readonly T[]): T[] {
  if (!places.length) return [];
  const us = places.map((p) => (p.x * 4) / 3);
  const vs = places.map((p) => p.y);
  const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
  const scale = Math.min(((80 * 4) / 3) / Math.max(u1 - u0, 1), 72 / Math.max(v1 - v0, 1), 40 / STEP);
  return places.map((p, i) => ({ ...p, x: round(50 + ((us[i]! - (u0 + u1) / 2) * scale * 3) / 4), y: round(50 + (vs[i]! - (v0 + v1) / 2) * scale) }));
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}
