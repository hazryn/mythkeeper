import { PLACE_LOG, type PlaceEvent } from './api';
import { nearDuplicate } from './text';

/** The place's log with new events added at the end, near repeats skipped and the oldest let go past PLACE_LOG. */
export function logPlace(log: Record<string, PlaceEvent[]>, place: string, events: PlaceEvent[]): Record<string, PlaceEvent[]> {
  const list = [...(log[place] ?? [])];
  for (const e of events) {
    const text = e.text.trim();
    if (text && !nearDuplicate(text, list.map((x) => x.text))) list.push({ kind: e.kind, text });
  }
  return { ...log, [place]: list.slice(-PLACE_LOG) };
}

/**
 * What the GM recalls about places: everything that happened in the current one, and for each other place a single line with its turning points (or its last events when it had none), so a return to an old place brings it back without flooding the prompt.
 */
export function placeHistory(log: Record<string, PlaceEvent[]>, here: string | null, nameOf: (id: string) => string | null): { here: PlaceEvent[]; elsewhere: string[] } {
  const elsewhere = Object.entries(log).flatMap(([id, events]) => {
    const name = nameOf(id);
    if (id === here || !name || !events.length) return [];
    const turning = events.filter((e) => e.kind === 'milestone');
    const pick = (turning.length ? turning : events).slice(-2).map((e) => e.text.replace(/[.!?…]+$/, ''));
    return [`${name}: ${pick.join('; ')}.`];
  });
  return { here: (here && log[here]) || [], elsewhere: elsewhere.slice(-6) };
}
