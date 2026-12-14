import type { Ruleset } from '@mythkeeper/engine';

const cache = new Map<string, Promise<Ruleset>>();

/** Ruleset with archetype art URLs, fetched once per id. */
export function useRuleset(id: Ref<string | undefined>) {
  const ruleset = shallowRef<Ruleset | null>(null);
  watch(
    id,
    async (v) => {
      if (!v) return;
      if (!cache.has(v)) cache.set(v, useApi().get<Ruleset>(`/content/rulesets/${v}`));
      ruleset.value = await cache.get(v)!;
    },
    { immediate: true },
  );
  return ruleset;
}
