<script setup lang="ts">
import type { CampaignState, NarrationSegmentEvent } from '@mythkeeper/engine';
import { LoaderCircle } from 'lucide-vue-next';

const props = defineProps<{ segment: NarrationSegmentEvent | null; npcs?: CampaignState['npcs'] }>();

/**
 * The speaker's face beside the line. Someone the GM brings in speaks before the scribe adds them to the cast ("extra:Maya") and before their portrait is painted: the face is looked up in the cast as it is now, so it comes in as soon as it is painted, and until then a placeholder with a spinner keeps their place (16.12.2026).
 */
const face = computed<{ src: string | null; pending: boolean } | null>(() => {
  const s = props.segment;
  if (!s || s.speaker === 'narrator') return null;
  if (s.portrait) return { src: s.portrait, pending: false };
  if (s.speaker.startsWith('seat:')) return null;
  const name = s.speakerName.trim().toLowerCase();
  const npc = props.npcs?.find((n) => n.id === s.speaker) ?? (s.speaker.startsWith('extra:') ? props.npcs?.find((n) => n.id.startsWith('x-') && n.name.trim().toLowerCase() === name) : undefined);
  return npc?.portrait ? { src: npc.portrait, pending: false } : { src: null, pending: true };
});
</script>

<template>
  <div class="pointer-events-none relative flex min-h-[9.5rem] items-end justify-center px-[6vw]" aria-live="polite">
    <Transition mode="out-in" enter-from-class="opacity-0 translate-y-2" leave-to-class="opacity-0" enter-active-class="transition duration-300 ease-out" leave-active-class="transition duration-150">
      <div v-if="segment" :key="`${segment.turnId}-${segment.seq}`" class="flex max-w-[66vw] items-end gap-6">
        <img v-if="face?.src" :src="face.src" :alt="segment.speakerName" class="size-[7.5vw] max-h-36 max-w-36 shrink-0 rounded-full border-2 border-ember/60 object-cover object-[50%_15%] shadow-2xl shadow-black" />
        <div v-else-if="face?.pending" class="grid size-[7.5vw] max-h-36 max-w-36 shrink-0 place-items-center rounded-full border-2 border-ember/40 bg-ink-900/80 shadow-2xl shadow-black" role="status" aria-label="Maluję portret">
          <LoaderCircle class="size-[2.4vw] animate-spin text-ember" aria-hidden="true" />
        </div>
        <div>
          <p v-if="segment.speaker !== 'narrator'" class="mb-1 font-sans text-[1.35vw] font-bold uppercase tracking-[0.25em] text-ember text-shadow-strong">{{ segment.speakerName }}</p>
          <p
            class="font-serif leading-[1.18] text-shadow-strong"
            :class="segment.speaker === 'narrator' ? 'text-[2.55vw] italic text-parchment' : 'text-[2.7vw] font-semibold text-white'"
          >
            <template v-if="segment.speaker !== 'narrator'">„</template>{{ segment.text }}<template v-if="segment.speaker !== 'narrator'">”</template>
          </p>
        </div>
      </div>
    </Transition>
  </div>
</template>
