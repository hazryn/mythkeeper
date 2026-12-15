<script setup lang="ts">
import type { WorldSummary } from '@mythkeeper/engine';
import { Check } from 'lucide-vue-next';

/** The world switch on the home page: one card per world, the chosen one lit. Picking a world shows its stories and dresses the page in its colours; campaigns already started keep their own world. */
defineProps<{ worlds: WorldSummary[] }>();
const model = defineModel<string | null>({ required: true });

/** "1 opowieść", "3 opowieści": the plural is the same for every other count. */
const stories = (n: number) => (n === 1 ? '1 opowieść' : `${n} opowieści`);
</script>

<template>
  <div role="radiogroup" aria-label="Świat" class="grid gap-3 sm:grid-cols-2">
    <button
      v-for="w in worlds"
      :key="w.id"
      type="button"
      role="radio"
      :aria-checked="model === w.id"
      class="group panel relative flex min-h-28 items-stretch overflow-hidden rounded-2xl text-left transition"
      :class="model === w.id ? 'ring-2 ring-ember' : 'opacity-75 hover:opacity-100'"
      @click="model = w.id"
    >
      <img v-if="w.cover" :src="w.cover" alt="" class="absolute inset-0 size-full object-cover opacity-35 transition duration-700 group-hover:scale-105" />
      <div class="absolute inset-0 bg-gradient-to-r from-ink-950 via-ink-950/80 to-ink-950/20" />
      <div class="relative flex flex-1 flex-col justify-center gap-1 p-4 sm:p-5">
        <p class="eyebrow flex items-center gap-2 text-ember!">
          {{ w.name }}
          <span v-if="model === w.id" class="grid size-4 place-items-center rounded-full bg-ember text-ink-950"><Check class="size-3" /></span>
        </p>
        <p class="font-serif text-2xl font-semibold leading-tight">{{ w.title }}</p>
        <p v-if="w.tagline" class="line-clamp-2 text-sm text-parchment-dim">{{ w.tagline }}</p>
        <p class="text-xs text-parchment-mute">{{ stories(w.stories) }}</p>
      </div>
    </button>
  </div>
</template>
