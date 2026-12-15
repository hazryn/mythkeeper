<script setup lang="ts">
import type { GoalView } from '@mythkeeper/engine';
import { Check, Compass, Dot, X } from 'lucide-vue-next';

/** What the heroes know they must do, under the place on the TV: the chapter's main goal and the side goals, each a goal just reached (or just lost) struck out for a while before it leaves. */
const props = defineProps<{ goals: GoalView[] }>();

/** How long a reached goal stays on the screen. */
const SHOW_DONE_MS = 90_000;
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => (timer = setInterval(() => (now.value = Date.now()), 5_000)));
onBeforeUnmount(() => clearInterval(timer));

const recent = (g: GoalView) => g.done && !!g.doneAt && now.value - Date.parse(g.doneAt) < SHOW_DONE_MS;
/** The chapter's goal leads; a goal just reached stays above it, struck out, for a while. */
const main = computed(() => [...props.goals.filter((g) => g.kind === 'main' && recent(g)).slice(0, 1), ...props.goals.filter((g) => g.kind === 'main' && !g.done).slice(-2)]);
const side = computed(() => [...props.goals.filter((g) => g.kind === 'side' && recent(g)).slice(0, 2), ...props.goals.filter((g) => g.kind === 'side' && !g.done).slice(-3)]);
const sections = computed(() => [
  { key: 'main', title: 'Cel główny', goals: main.value },
  { key: 'side', title: 'Cele poboczne', goals: side.value },
].filter((x) => x.goals.length));
</script>

<template>
  <section v-if="sections.length" class="mt-[1.6vh] max-w-[24vw] space-y-[1vh] rounded-[0.8vw] bg-ink-950/45 px-[1vw] py-[0.9vh] ring-1 ring-parchment/10 backdrop-blur-sm" aria-label="Cele">
    <div v-for="x in sections" :key="x.key">
      <h3 class="eyebrow text-[0.72vw]!" :class="x.key === 'main' ? 'text-ember!' : 'text-parchment-mute!'">{{ x.title }}</h3>
      <TransitionGroup tag="ul" class="mt-[0.5vh] space-y-[0.5vh]" enter-from-class="opacity-0 -translate-x-2" enter-active-class="transition duration-700" leave-to-class="opacity-0" leave-active-class="transition duration-500">
        <li v-for="g in x.goals" :key="g.id" class="flex items-start gap-[0.5vw] text-shadow-strong" :class="g.done ? 'text-parchment-mute' : g.kind === 'main' ? 'text-parchment' : 'text-parchment-dim'">
          <X v-if="g.lost" class="mt-[0.2vw] size-[1vw] shrink-0 text-blood" aria-label="przepadł" />
          <Check v-else-if="g.done" class="mt-[0.2vw] size-[1vw] shrink-0 text-moss" aria-label="osiągnięty" />
          <Compass v-else-if="g.kind === 'main'" class="mt-[0.2vw] size-[1vw] shrink-0 text-ember" aria-label="cel główny" />
          <Dot v-else class="mt-[0.05vw] size-[1.2vw] shrink-0 text-parchment-mute" aria-label="cel poboczny" />
          <span class="leading-snug" :class="[g.kind === 'main' ? 'text-[1vw] font-medium' : 'text-[0.9vw]', g.done && 'line-through decoration-parchment-mute/70']">{{ g.text }}</span>
        </li>
      </TransitionGroup>
    </div>
  </section>
</template>
