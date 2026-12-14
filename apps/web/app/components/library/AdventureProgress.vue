<script setup lang="ts">
import type { AdventureJobView, AdventureStage } from '@mythkeeper/engine';
import { Check, Feather, Flame, TriangleAlert, X } from 'lucide-vue-next';

/** The adventure the GM is writing: the stage while it runs, the way in when it is done, the reason when it failed. */
const props = defineProps<{ job: AdventureJobView; starting: boolean }>();
const emit = defineEmits<{ dismiss: []; start: [packId: string] }>();

/** The stages in the order they come, for the bar; painting is skipped without a painter, so the bar may jump. */
const ORDER: AdventureStage[] = ['reading', 'concept', 'cast', 'locations', 'chapters', 'checking', 'cover', 'places', 'portraits', 'saving', 'done'];
const progress = computed(() => {
  if (props.job.status === 'done') return 100;
  const i = Math.max(0, ORDER.indexOf(props.job.stage));
  const within = props.job.step ? props.job.step.done / Math.max(1, props.job.step.total) : 0;
  return Math.round(((i + within) / (ORDER.length - 1)) * 100);
});
const label = computed(() => (props.job.step && props.job.status === 'running' ? `${props.job.label.replace(/…$/, '')} (${props.job.step.done + 1}/${props.job.step.total})…` : props.job.label));
const elapsed = ref('');
let timer: ReturnType<typeof setInterval> | undefined;
function tick() {
  const end = props.job.finishedAt ? new Date(props.job.finishedAt).getTime() : Date.now();
  const s = Math.max(0, Math.round((end - new Date(props.job.startedAt).getTime()) / 1000));
  elapsed.value = s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}
onMounted(() => {
  tick();
  timer = setInterval(tick, 1000);
});
onBeforeUnmount(() => clearInterval(timer));
</script>

<template>
  <div class="panel relative overflow-hidden rounded-3xl p-5 sm:p-7" role="status" aria-live="polite">
    <div class="flex items-start gap-4">
      <div class="grid size-12 shrink-0 place-items-center rounded-2xl" :class="job.status === 'failed' ? 'bg-blood/15 text-blood' : job.status === 'done' ? 'bg-moss/15 text-moss' : 'bg-ember/15 text-ember'">
        <TriangleAlert v-if="job.status === 'failed'" class="size-6" />
        <Check v-else-if="job.status === 'done'" class="size-6" />
        <Feather v-else class="size-6 animate-flicker" />
      </div>
      <div class="min-w-0 flex-1">
        <p class="eyebrow">Nowa przygoda · {{ job.place.name }} ({{ job.place.region }})</p>
        <h3 class="mt-1 font-serif text-2xl font-semibold">{{ job.title ?? (job.status === 'failed' ? 'Przygoda się nie napisała' : 'Mistrz Gry pisze…') }}</h3>
        <p v-if="job.idea" class="mt-1 truncate text-sm text-parchment-mute">Wasz pomysł: „{{ job.idea }}”</p>
        <p class="mt-2" :class="job.status === 'failed' ? 'text-blood' : 'text-parchment-dim'">{{ job.status === 'failed' ? job.error : label }}</p>
        <div v-if="job.status !== 'failed'" class="mt-4 h-1.5 overflow-hidden rounded-full bg-ink-700" aria-hidden="true">
          <div class="h-full rounded-full bg-gradient-to-r from-ember-deep to-ember-bright transition-[width] duration-700" :style="{ width: `${progress}%` }" />
        </div>
        <p class="mt-2 text-xs text-parchment-mute">{{ job.status === 'running' ? `Trwa ${elapsed}` : `Zajęło ${elapsed}` }}</p>
        <div v-if="job.status === 'done' && job.packId" class="mt-4 flex flex-wrap gap-3">
          <button class="btn btn-primary" :disabled="starting" @click="emit('start', job.packId)"><Flame class="size-4" /> {{ starting ? 'Rozpalam ogień…' : 'Zacznij przy tym stole' }}</button>
        </div>
      </div>
      <button v-if="job.status !== 'running'" class="grid size-10 shrink-0 place-items-center rounded-xl text-parchment-mute hover:bg-parchment/10 hover:text-parchment" aria-label="Schowaj" @click="emit('dismiss')"><X class="size-4" /></button>
    </div>
  </div>
</template>
