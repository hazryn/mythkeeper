<script setup lang="ts">
import type { GoalView } from '@mythkeeper/engine';
import { Check, Compass, Dot, X } from 'lucide-vue-next';

/** The heroes' goals on the phone: the chapter's main goal, the side goals, the reached ones below, struck out, and the ones the story made impossible under them. */
const props = defineProps<{ goals: GoalView[] }>();
const sections = computed(() => [
  { key: 'main', title: 'Cel główny', goals: props.goals.filter((g) => !g.done && g.kind === 'main') },
  { key: 'side', title: 'Cele poboczne', goals: props.goals.filter((g) => !g.done && g.kind === 'side') },
  { key: 'done', title: 'Osiągnięte', goals: props.goals.filter((g) => g.done && !g.lost) },
  { key: 'lost', title: 'Przepadły', goals: props.goals.filter((g) => g.lost) },
].filter((x) => x.goals.length));
</script>

<template>
  <section v-if="sections.length" class="mb-4 space-y-3" aria-label="Cele">
    <div v-for="x in sections" :key="x.key">
      <h3 class="eyebrow mb-2" :class="x.key === 'main' && 'text-ember!'">{{ x.title }}</h3>
      <ul class="panel divide-y divide-parchment/8 overflow-hidden rounded-2xl">
        <li v-for="g in x.goals" :key="g.id" class="flex items-start gap-3 px-4 py-3" :class="g.done && 'text-parchment-mute'">
          <X v-if="g.lost" class="mt-0.5 size-4 shrink-0 text-blood" aria-label="przepadł" />
          <Check v-else-if="g.done" class="mt-0.5 size-4 shrink-0 text-moss" aria-label="osiągnięty" />
          <Compass v-else-if="g.kind === 'main'" class="mt-0.5 size-4 shrink-0 text-ember" aria-label="cel główny" />
          <Dot v-else class="size-5 shrink-0 text-parchment-mute" aria-label="cel poboczny" />
          <span :class="g.done ? 'line-through decoration-parchment-mute/60' : g.kind === 'main' ? 'font-medium' : 'text-parchment-dim'">{{ g.text }}</span>
        </li>
      </ul>
    </div>
  </section>
</template>
