<script setup lang="ts">
import type { GoalView } from '@mythkeeper/engine';
import { Check, Circle, Compass, Dot, X } from 'lucide-vue-next';

/** What the heroes know they must do, under the place on the TV: the main goal with its steps of the scene under it, and the side goals; a goal or a step just reached (or just lost) stays struck out for a while before it leaves. */
const props = defineProps<{ goals: GoalView[] }>();

/** How long a reached goal stays on the screen. */
const SHOW_DONE_MS = 90_000;
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => (timer = setInterval(() => (now.value = Date.now()), 5_000)));
onBeforeUnmount(() => clearInterval(timer));

const recent = (g: { done: boolean; doneAt: string | null }) => g.done && !!g.doneAt && now.value - Date.parse(g.doneAt) < SHOW_DONE_MS;
/** The steps of an open main goal on the screen: the ones to do, and one just done struck out above them. */
const stepsOf = (g: GoalView) => (g.done ? [] : [...(g.steps ?? []).filter(recent).slice(-1), ...(g.steps ?? []).filter((x) => !x.done)]);
/** The main goal leads; a goal just reached stays above it, struck out, for a while. */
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
        <li v-for="g in x.goals" :key="g.id" class="text-shadow-strong" :class="g.done ? 'text-parchment-mute' : g.kind === 'main' ? 'text-parchment' : 'text-parchment-dim'">
          <div class="flex items-start gap-[0.5vw]">
            <X v-if="g.lost" class="mt-[0.2vw] size-[1vw] shrink-0 text-blood" aria-label="przepadł" />
            <Check v-else-if="g.done" class="mt-[0.2vw] size-[1vw] shrink-0 text-moss" aria-label="osiągnięty" />
            <Compass v-else-if="g.kind === 'main'" class="mt-[0.2vw] size-[1vw] shrink-0 text-ember" aria-label="cel główny" />
            <Dot v-else class="mt-[0.05vw] size-[1.2vw] shrink-0 text-parchment-mute" aria-label="cel poboczny" />
            <span class="leading-snug" :class="[g.kind === 'main' ? 'text-[1vw] font-medium' : 'text-[0.9vw]', g.done && 'line-through decoration-parchment-mute/70']">{{ g.text }}</span>
          </div>
          <TransitionGroup v-if="stepsOf(g).length" tag="ul" class="mt-[0.4vh] ml-[1.5vw] space-y-[0.3vh]" aria-label="Najbliższe kroki" enter-from-class="opacity-0 -translate-x-2" enter-active-class="transition duration-700" leave-to-class="opacity-0" leave-active-class="transition duration-500">
            <li v-for="step in stepsOf(g)" :key="step.text" class="flex items-start gap-[0.4vw] text-[0.85vw] leading-snug" :class="step.done ? 'text-parchment-mute' : 'text-parchment-dim'">
              <Check v-if="step.done" class="mt-[0.15vw] size-[0.85vw] shrink-0 text-moss" aria-label="zrobione" />
              <Circle v-else class="mt-[0.3vw] size-[0.55vw] shrink-0 text-ember/80" aria-hidden="true" />
              <span :class="step.done && 'line-through decoration-parchment-mute/70'">{{ step.text }}</span>
            </li>
          </TransitionGroup>
        </li>
      </TransitionGroup>
    </div>
  </section>
</template>
