<script setup lang="ts">
import type { CampaignState } from '@mythkeeper/engine';

const props = defineProps<{ state: CampaignState }>();
const heroes = computed(() => props.state.seats.filter((s) => !s.away).map((s) => s.hero).filter((h) => h !== null));
</script>

<template>
  <div class="absolute inset-0 flex flex-col items-center justify-center px-[8vw] pb-[12vw] text-center">
    <div class="flex items-center gap-[3vw]">
      <template v-for="(h, i) in heroes" :key="h.id">
        <div class="flex flex-col items-center">
          <img :src="h.portrait ?? ''" :alt="h.name" class="size-[13vw] rounded-full border-2 border-ember/50 object-cover object-[50%_15%] shadow-2xl shadow-black" />
          <p class="mt-3 font-serif text-[2vw] font-semibold">{{ h.name }}</p>
        </div>
        <span v-if="i < heroes.length - 1" class="font-serif text-[4vw] text-ember/70" aria-hidden="true">&amp;</span>
      </template>
    </div>
    <p class="eyebrow mt-[5vh] text-[0.9vw]! text-ember!">Ostatnie pytanie przed drogą</p>
    <p class="mt-3 max-w-[60vw] font-serif text-[2.8vw] font-semibold leading-tight text-shadow-strong">{{ state.bond ?? state.bondQuestion }}</p>
    <p v-if="!state.bond" class="mt-4 text-[1.1vw] text-parchment-mute">Odpowiedzcie telefonem albo poproście, żeby Mistrz Gry to wymyślił.</p>
  </div>
</template>
