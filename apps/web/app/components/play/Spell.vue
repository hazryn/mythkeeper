<script setup lang="ts">
import type { HeroSpell } from '@mythkeeper/engine';

/** One spell on the hero sheet: name, tier, cost in strain (Echo strain, or Przegrzanie in Kalvera) and what it does; for one not learned yet, the level it needs or why it cannot be learned. */
defineProps<{ spell: HeroSpell; blocked?: string | null }>();
const world = useWorld();
</script>

<template>
  <div>
    <p class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <span class="font-serif text-lg font-semibold leading-tight">{{ spell.name }}</span>
      <span class="rounded-full bg-echo/15 px-2 py-0.5 text-xs text-echo">{{ world.terms.tiers[spell.tier] }} · {{ spell.schoolName }}</span>
    </p>
    <p class="mt-1 text-xs text-parchment-mute">
      {{ spell.strain ? `${world.terms.strainShort} ${spell.strain}` : `bez ${world.terms.strainShortGen}` }}<template v-if="spell.detail"> · {{ spell.detail }}</template><template v-if="spell.level > 1"> · od poziomu {{ spell.level }}</template>
    </p>
    <p class="mt-1 text-sm text-parchment-dim">{{ spell.effect }}</p>
    <p v-if="blocked" class="mt-1 text-xs text-parchment-mute">{{ blocked }}</p>
  </div>
</template>
