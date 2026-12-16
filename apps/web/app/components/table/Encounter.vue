<script setup lang="ts">
import type { EncounterView } from '@mythkeeper/engine';
import { Skull } from 'lucide-vue-next';

const props = defineProps<{ encounter: EncounterView }>();
const hit = ref<Record<string, number>>({});

// A foe that just lost health shakes once.
watch(
  () => props.encounter.foes.map((f) => [f.uid, f.hpPct] as const),
  (now, before) => {
    const prev = new Map(before ?? []);
    for (const [uid, pct] of now) if ((prev.get(uid) ?? pct) > pct) hit.value = { ...hit.value, [uid]: Date.now() };
  },
);

function barTone(pct: number) {
  if (pct > 66) return 'from-ember-deep to-ember';
  if (pct > 33) return 'from-blood to-ember-deep';
  return 'from-blood to-blood';
}
</script>

<template>
  <section class="flex items-start gap-[1.2vw]" aria-label="Przeciwnicy">
    <TransitionGroup enter-from-class="opacity-0 -translate-y-4 scale-95" enter-active-class="transition duration-700 ease-out" leave-to-class="opacity-0" leave-active-class="transition duration-500">
      <figure
        v-for="f in encounter.foes"
        :key="f.uid"
        class="flex w-[8.4vw] flex-col items-center text-center transition duration-700"
        :class="[f.down || f.gone ? 'opacity-45 grayscale' : '', hit[f.uid] ? 'animate-shake' : '']"
        :data-hit="hit[f.uid]"
      >
        <div class="relative aspect-[4/5] w-full overflow-hidden rounded-2xl border-2 bg-ink-800 shadow-2xl shadow-black" :class="f.down ? 'border-parchment/15' : 'border-blood/70'">
          <img v-if="f.portrait" :src="f.portrait" :alt="f.name" class="size-full object-cover object-[50%_15%]" />
          <div v-if="f.down" class="absolute inset-0 grid place-items-center bg-ink-950/55"><Skull class="size-[3vw] text-parchment-dim" /></div>
        </div>
        <figcaption class="mt-2 w-full">
          <p class="truncate font-serif text-[1.15vw] font-semibold leading-tight text-shadow-strong">{{ f.name }}</p>
          <div class="mx-auto mt-1.5 h-1.5 w-[85%] overflow-hidden rounded-full bg-ink-950/80 ring-1 ring-parchment/15" role="meter" :aria-valuenow="f.hpPct" aria-valuemin="0" aria-valuemax="100" :aria-label="`Stan: ${f.condition}`">
            <div class="h-full rounded-full bg-gradient-to-r transition-all duration-700" :class="barTone(f.hpPct)" :style="{ width: `${f.hpPct}%` }" />
          </div>
          <p class="mt-1 text-[0.9vw] italic text-parchment-dim text-shadow-strong">{{ f.condition }}</p>
        </figcaption>
      </figure>
    </TransitionGroup>
  </section>
</template>
