<script setup lang="ts">
import type { HeroView } from '@mythkeeper/engine';
import { Coins, Shield } from 'lucide-vue-next';

const props = defineProps<{ hero: HeroView; side: 'left' | 'right'; active?: boolean; playerName?: string | null }>();
const world = useWorld();
const hpPct = computed(() => Math.max(0, Math.min(100, (props.hero.sheet.hp / props.hero.sheet.hpMax) * 100)));
const down = computed(() => props.hero.sheet.hp <= 0);
// Every change of health floats over the portrait for a moment: red for wounds, green for healing.
const deltas = ref<{ id: number; value: number }[]>([]);
let nextId = 0;
watch(
  () => props.hero.sheet.hp,
  (now, before) => {
    if (before === undefined || now === before) return;
    const id = ++nextId;
    deltas.value = [...deltas.value, { id, value: now - before }];
    setTimeout(() => (deltas.value = deltas.value.filter((d) => d.id !== id)), 2500);
  },
);
</script>

<template>
  <div class="flex items-end gap-4 transition duration-500" :class="[side === 'right' ? 'flex-row-reverse text-right' : '', active ? 'scale-105' : 'opacity-90']">
    <div class="relative shrink-0">
      <div class="absolute -inset-2 rounded-[1.6rem] bg-ember/40 blur-xl transition-opacity duration-500" :class="active ? 'opacity-100' : 'opacity-0'" />
      <div class="relative size-[8.5vw] max-h-44 max-w-44 overflow-hidden rounded-3xl border-2 bg-ink-800 shadow-2xl shadow-black" :class="[down ? 'border-blood' : active ? 'border-ember' : 'border-parchment/25', deltas.some((d) => d.value < 0) ? 'animate-shake' : '']">
        <img v-if="hero.portrait" :src="hero.portrait" :alt="hero.name" class="size-full object-cover object-[50%_15%] transition duration-700" :class="down ? 'grayscale brightness-50' : ''" />
        <div v-if="down" class="absolute inset-x-0 bottom-0 bg-blood/85 py-1 text-center text-[0.85vw] font-bold uppercase tracking-widest">Na krawędzi</div>
        <div v-else class="grid size-full place-items-center font-serif text-[3vw] text-parchment-mute">{{ hero.name[0] }}</div>
        <div v-if="hero.portraitPending" class="absolute inset-0 grid place-items-center bg-ink-950/60 text-sm text-ember"><span class="animate-pulse">maluję…</span></div>
      </div>
      <span
        v-for="d in deltas"
        :key="d.id"
        class="pointer-events-none absolute -top-[2.2vw] left-1/2 -translate-x-1/2 animate-float-up font-serif text-[2.6vw] font-bold text-shadow-strong"
        :class="d.value < 0 ? 'text-blood' : 'text-moss'"
        aria-hidden="true"
      >{{ d.value > 0 ? `+${d.value}` : `−${-d.value}` }}</span>
    </div>
    <div class="min-w-0 pb-1">
      <p class="font-serif text-[2vw] font-semibold leading-none text-shadow-strong">{{ hero.name }}</p>
      <p class="mt-1 text-[0.95vw] text-parchment-dim text-shadow-strong">{{ hero.ancestryName }} · {{ hero.archetypeName }}<span v-if="playerName && playerName.trim().toLowerCase() !== hero.name.trim().toLowerCase()" class="text-parchment-mute"> · {{ playerName }}</span></p>
      <div class="mt-2 flex items-center gap-3" :class="side === 'right' ? 'flex-row-reverse' : ''">
        <div class="h-2.5 w-[9vw] overflow-hidden rounded-full bg-ink-950/80 ring-1 ring-parchment/15" role="meter" :aria-valuenow="hero.sheet.hp" :aria-valuemax="hero.sheet.hpMax" aria-label="Zdrowie">
          <div class="h-full rounded-full bg-gradient-to-r from-blood to-[#e0664f] transition-all duration-700" :style="{ width: `${hpPct}%` }" />
        </div>
        <span class="text-[0.95vw] tabular-nums text-parchment text-shadow-strong">{{ hero.sheet.hp }}/{{ hero.sheet.hpMax }}</span>
        <span class="inline-flex items-center gap-1 text-[0.95vw] text-parchment-dim"><Shield class="size-[1vw]" />{{ hero.sheet.defense }}</span>
        <span class="inline-flex items-center gap-1 text-[0.95vw] tabular-nums text-ember-bright" :title="`${hero.sheet.coins ?? 0} ${world.terms.currency}`"><Coins class="size-[1vw]" />{{ hero.sheet.coins ?? 0 }}</span>
      </div>
    </div>
  </div>
</template>
