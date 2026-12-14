<script setup lang="ts">
import type { HeroUpgrade } from '@mythkeeper/engine';
import { Plus } from 'lucide-vue-next';

/** A "+" next to an attribute or skill on the hero sheet: shows the price in points and, when it cannot be bought yet, says why. */
const props = defineProps<{ upgrade: HeroUpgrade | null; busy?: boolean; label: string }>();
const emit = defineEmits<{ spend: [kind: HeroUpgrade['kind'], key: string] }>();
</script>

<template>
  <button
    v-if="upgrade"
    type="button"
    class="flex size-11 shrink-0 flex-col items-center justify-center rounded-xl border transition active:scale-95 disabled:opacity-40"
    :class="upgrade.blocked ? 'border-parchment/10 text-parchment-mute' : 'border-ember/50 bg-ember/10 text-ember'"
    :disabled="!!upgrade.blocked || busy"
    :title="upgrade.blocked ?? `${label} za ${upgrade.cost} pkt`"
    :aria-label="upgrade.blocked ? `${label}: ${upgrade.blocked}` : `${label} za ${upgrade.cost} pkt`"
    @click="emit('spend', props.upgrade!.kind, props.upgrade!.key)"
  >
    <Plus class="size-4" />
    <span class="text-[10px] leading-none tabular-nums">{{ upgrade.cost }} pkt</span>
  </button>
</template>
