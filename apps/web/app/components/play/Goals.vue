<script setup lang="ts">
import type { GoalView } from '@mythkeeper/engine';
import { Check, Compass, Dot } from 'lucide-vue-next';

/** The heroes' goals on the phone: open ones to follow, reached ones below, struck out. */
const props = defineProps<{ goals: GoalView[] }>();
const open = computed(() => props.goals.filter((g) => !g.done));
const reached = computed(() => props.goals.filter((g) => g.done));
</script>

<template>
  <section v-if="goals.length" class="mb-4" aria-labelledby="goals">
    <h3 id="goals" class="eyebrow mb-2">Cele</h3>
    <ul class="panel divide-y divide-parchment/8 overflow-hidden rounded-2xl">
      <li v-for="g in open" :key="g.id" class="flex items-start gap-3 px-4 py-3">
        <Compass v-if="g.kind === 'main'" class="mt-0.5 size-4 shrink-0 text-ember" aria-label="cel główny" />
        <Dot v-else class="size-5 shrink-0 text-parchment-mute" aria-label="cel poboczny" />
        <span :class="g.kind === 'main' ? 'font-medium' : 'text-parchment-dim'">{{ g.text }}</span>
      </li>
      <li v-for="g in reached" :key="g.id" class="flex items-start gap-3 px-4 py-3 text-parchment-mute">
        <Check class="mt-0.5 size-4 shrink-0 text-moss" aria-label="osiągnięty" />
        <span class="line-through decoration-parchment-mute/60">{{ g.text }}</span>
      </li>
    </ul>
  </section>
</template>
