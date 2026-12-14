<script setup lang="ts">
import type { GoalView } from '@mythkeeper/engine';
import { Check, Compass, Dot } from 'lucide-vue-next';

/** What the heroes know they must do, under the place on the TV: the open goals, and a goal just reached struck out for a while before it leaves. */
const props = defineProps<{ goals: GoalView[] }>();

/** How long a reached goal stays on the screen. */
const SHOW_DONE_MS = 90_000;
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => (timer = setInterval(() => (now.value = Date.now()), 5_000)));
onBeforeUnmount(() => clearInterval(timer));

const shown = computed(() => {
  const open = props.goals.filter((g) => !g.done);
  const main = open.filter((g) => g.kind === 'main').slice(-2);
  const side = open.filter((g) => g.kind === 'side').slice(-3);
  const reached = props.goals.filter((g) => g.done && g.doneAt && now.value - Date.parse(g.doneAt) < SHOW_DONE_MS).slice(0, 2);
  return [...reached, ...main, ...side];
});
</script>

<template>
  <section v-if="shown.length" class="mt-[1.6vh] max-w-[24vw] rounded-[0.8vw] bg-ink-950/45 px-[1vw] py-[0.9vh] ring-1 ring-parchment/10 backdrop-blur-sm" aria-label="Cele">
    <h3 class="eyebrow text-[0.72vw]! text-ember!">Cele</h3>
    <TransitionGroup tag="ul" class="mt-[0.5vh] space-y-[0.5vh]" enter-from-class="opacity-0 -translate-x-2" enter-active-class="transition duration-700" leave-to-class="opacity-0" leave-active-class="transition duration-500">
      <li v-for="g in shown" :key="g.id" class="flex items-start gap-[0.5vw] text-shadow-strong" :class="g.done ? 'text-parchment-mute' : g.kind === 'main' ? 'text-parchment' : 'text-parchment-dim'">
        <Check v-if="g.done" class="mt-[0.2vw] size-[1vw] shrink-0 text-moss" aria-label="osiągnięty" />
        <Compass v-else-if="g.kind === 'main'" class="mt-[0.2vw] size-[1vw] shrink-0 text-ember" aria-label="cel główny" />
        <Dot v-else class="mt-[0.05vw] size-[1.2vw] shrink-0 text-parchment-mute" aria-label="cel poboczny" />
        <span class="leading-snug" :class="[g.kind === 'main' ? 'text-[1vw] font-medium' : 'text-[0.9vw]', g.done && 'line-through decoration-parchment-mute/70']">{{ g.text }}</span>
      </li>
    </TransitionGroup>
  </section>
</template>
