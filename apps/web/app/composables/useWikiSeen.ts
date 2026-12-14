/**
 * Which wiki pages this device has already seen, per world and story: pages the table unlocked since (a person met, a place visited) count as new. The first look at a wiki takes everything there as seen, so only what comes later is new.
 */
export function useWikiSeen(world: string, campaign?: string) {
  const key = `mk-wiki-seen:${world}:${campaign ?? 'all'}`;
  const read = (): Set<string> | null => {
    if (!import.meta.client) return null;
    try {
      const raw = localStorage.getItem(key);
      return raw ? new Set(JSON.parse(raw) as string[]) : null;
    } catch {
      return null;
    }
  };
  const write = (ids: Set<string>) => {
    if (import.meta.client) localStorage.setItem(key, JSON.stringify([...ids]));
  };
  /** The ids among these the device has not seen yet; on the very first look, none. */
  function unseen(ids: string[]): string[] {
    const seen = read();
    if (!seen) {
      write(new Set(ids));
      return [];
    }
    return ids.filter((id) => !seen.has(id));
  }
  function markSeen(id: string) {
    const seen = read() ?? new Set<string>();
    if (seen.has(id)) return;
    seen.add(id);
    write(seen);
  }
  return { unseen, markSeen };
}
