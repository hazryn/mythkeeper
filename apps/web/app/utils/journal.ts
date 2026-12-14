import type { JournalLine } from '@mythkeeper/engine';

export interface JournalPart {
  /** The chapter that opened this part, or null for entries written before the first chapter heading. */
  head: JournalLine | null;
  items: JournalLine[];
}

/** The journal one player sees, newest first and in parts of the story: each chapter heading stands above its own entries, the current chapter on top. */
export function journalParts(journal: readonly JournalLine[], seatNo: number): JournalPart[] {
  const parts: JournalPart[] = [{ head: null, items: [] }];
  for (const j of journal) {
    if (j.kind === 'chapter') parts.push({ head: j, items: [] });
    else if (j.seat === 'all' || j.seat === String(seatNo)) parts.at(-1)!.items.push(j);
  }
  return parts
    .filter((p) => p.head || p.items.length)
    .reverse()
    .map((p) => ({ ...p, items: [...p.items].reverse() }));
}
