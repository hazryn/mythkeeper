<script setup lang="ts">
import type { NarrationSegmentEvent } from '@mythkeeper/engine';

defineProps<{ segment: NarrationSegmentEvent | null }>();
</script>

<template>
  <div class="pointer-events-none relative flex min-h-[9.5rem] items-end justify-center px-[6vw]" aria-live="polite">
    <Transition mode="out-in" enter-from-class="opacity-0 translate-y-2" leave-to-class="opacity-0" enter-active-class="transition duration-300 ease-out" leave-active-class="transition duration-150">
      <div v-if="segment" :key="`${segment.turnId}-${segment.seq}`" class="flex max-w-[66vw] items-end gap-6">
        <img v-if="segment.portrait" :src="segment.portrait" :alt="segment.speakerName" class="size-[7.5vw] max-h-36 max-w-36 shrink-0 rounded-full border-2 border-ember/60 object-cover object-[50%_15%] shadow-2xl shadow-black" />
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
