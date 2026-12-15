<script setup lang="ts">
import type { NpcView, SeatNo } from '@mythkeeper/engine';
import { LoaderCircle } from 'lucide-vue-next';

const props = defineProps<{ npcs: NpcView[]; seat: SeatNo }>();
/** Each person as they stand with this phone's hero: their own bond (a lover, an enemy), or the attitude toward the party. */
const met = computed(() =>
  props.npcs
    .filter((n) => n.met)
    .map((n) => ({ ...n, bond: n.bonds[String(props.seat) as '1' | '2'] ?? { level: n.attitude, kind: null } })),
);

const KIND: Record<string, { text: string; cls: string }> = {
  love: { text: 'miłość', cls: 'text-ember' },
  friend: { text: 'przyjaźń', cls: 'text-moss' },
  hate: { text: 'nienawiść', cls: 'text-blood' },
  fear: { text: 'strach', cls: 'text-blood' },
};

function mood(b: { level: number; kind: string | null }) {
  if (b.kind && KIND[b.kind]) return KIND[b.kind]!;
  if (b.level >= 3) return { text: 'ufa ci', cls: 'text-moss' };
  if (b.level >= 1) return { text: 'życzliwy', cls: 'text-moss' };
  if (b.level <= -3) return { text: 'wrogi', cls: 'text-blood' };
  if (b.level <= -1) return { text: 'nieufny', cls: 'text-blood' };
  return { text: 'obojętny', cls: 'text-parchment-mute' };
}
</script>

<template>
  <div>
    <p v-if="!met.length" class="rounded-2xl bg-ink-850 p-6 text-center text-parchment-mute">Nikogo jeszcze nie poznaliście.</p>
    <ul class="space-y-2">
      <li v-for="n in met" :key="n.id" class="flex items-center gap-4 rounded-2xl bg-ink-850 p-3">
        <div class="relative size-16 shrink-0 overflow-hidden rounded-xl bg-ink-900">
          <img v-if="n.portrait" :src="n.portrait" :alt="n.name" class="size-full object-cover" loading="lazy" />
          <div v-if="n.portraitPending" class="absolute inset-0 grid place-items-center bg-ink-950/50" role="status" aria-label="Maluję portret">
            <LoaderCircle class="size-6 animate-spin text-ember" aria-hidden="true" />
          </div>
        </div>
        <div class="min-w-0 flex-1">
          <p class="font-serif text-xl font-semibold leading-tight">
            {{ n.nameLines[0] }}<span v-if="n.nameLines[1]" class="block text-lg font-medium text-parchment-dim">{{ n.nameLines[1] }}</span>
          </p>
          <p class="truncate text-sm text-parchment-mute">{{ n.role }}</p>
          <div class="mt-1.5 flex items-center gap-2">
            <div class="flex gap-0.5" :aria-label="`Nastawienie ${n.bond.level}`">
              <span v-for="i in 5" :key="i" class="h-1.5 w-4 rounded-full" :class="n.bond.level >= i ? 'bg-moss' : n.bond.level <= -i ? 'bg-blood' : 'bg-parchment/12'" />
            </div>
            <span class="text-sm" :class="mood(n.bond).cls">{{ mood(n.bond).text }}</span>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
