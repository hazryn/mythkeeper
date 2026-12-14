<script setup lang="ts">
import type { StandingView } from '@mythkeeper/engine';

defineProps<{ standing: StandingView[]; worldId: string; campaignId: string }>();
const MAX = 5;
// Five segments a side: warm ember to the right of the middle, cold red to the left.
const segments = (value: number) => Array.from({ length: MAX * 2 }, (_, i) => {
  const pos = i < MAX ? i - MAX : i - MAX + 1;
  return value < 0 ? pos < 0 && pos >= value : pos > 0 && pos <= value;
});
</script>

<template>
  <section v-if="standing.length" class="mb-4" aria-labelledby="standing">
    <h3 id="standing" class="eyebrow mb-2">Reputacja</h3>
    <ul class="panel divide-y divide-ink-700 rounded-2xl">
      <li v-for="f in standing" :key="f.id">
        <NuxtLink :to="{ path: `/wiki/${worldId}/${f.id}`, query: { c: campaignId } }" class="flex min-h-14 items-center gap-3 px-4 py-3">
          <span class="min-w-0 flex-1">
            <span class="block truncate font-medium">{{ f.title }}</span>
            <span class="block text-sm" :class="f.value > 0 ? 'text-ember-bright' : 'text-blood'">{{ f.label }}</span>
          </span>
          <span class="flex gap-0.5" :aria-label="`${f.label}, ${f.value > 0 ? '+' : ''}${f.value} z ${MAX}`">
            <span v-for="(on, i) in segments(f.value)" :key="i" class="h-4 w-1.5 rounded-sm" :class="[on ? (f.value > 0 ? 'bg-ember' : 'bg-blood') : 'bg-ink-700', i === MAX ? 'ml-1' : '']" />
          </span>
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>
