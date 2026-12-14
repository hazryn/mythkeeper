<script setup lang="ts">
import type { NpcView } from '@mythkeeper/engine';

const props = defineProps<{ npcs: NpcView[] }>();
const met = computed(() => props.npcs.filter((n) => n.met));

function mood(a: number) {
  if (a >= 3) return { text: 'ufa wam', cls: 'text-moss' };
  if (a >= 1) return { text: 'życzliwy', cls: 'text-moss' };
  if (a <= -3) return { text: 'wrogi', cls: 'text-blood' };
  if (a <= -1) return { text: 'nieufny', cls: 'text-blood' };
  return { text: 'obojętny', cls: 'text-parchment-mute' };
}
</script>

<template>
  <div>
    <p v-if="!met.length" class="rounded-2xl bg-ink-850 p-6 text-center text-parchment-mute">Nikogo jeszcze nie poznaliście.</p>
    <ul class="space-y-2">
      <li v-for="n in met" :key="n.id" class="flex items-center gap-4 rounded-2xl bg-ink-850 p-3">
        <img :src="n.portrait ?? ''" :alt="n.name" class="size-16 shrink-0 rounded-xl object-cover" loading="lazy" />
        <div class="min-w-0 flex-1">
          <p class="font-serif text-xl font-semibold leading-tight">
            {{ n.nameLines[0] }}<span v-if="n.nameLines[1]" class="block text-lg font-medium text-parchment-dim">{{ n.nameLines[1] }}</span>
          </p>
          <p class="truncate text-sm text-parchment-mute">{{ n.role }}</p>
          <div class="mt-1.5 flex items-center gap-2">
            <div class="flex gap-0.5" :aria-label="`Nastawienie ${n.attitude}`">
              <span v-for="i in 5" :key="i" class="h-1.5 w-4 rounded-full" :class="n.attitude >= i ? 'bg-moss' : n.attitude <= -i ? 'bg-blood' : 'bg-parchment/12'" />
            </div>
            <span class="text-sm" :class="mood(n.attitude).cls">{{ mood(n.attitude).text }}</span>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
