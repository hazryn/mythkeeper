<script setup lang="ts">
/** A full-width title card for story beats the whole table should notice: a new chapter, a hero's level. */
defineProps<{ eyebrow: string; title: string; lines: string[] }>();
</script>

<template>
  <div class="flex flex-col items-center px-[8vw] text-center">
    <div class="h-px w-[18vw] bg-gradient-to-r from-transparent via-ember/70 to-transparent" />
    <p class="eyebrow mt-[2.2vh] text-[1vw]! text-ember!">{{ eyebrow }}</p>
    <h2 class="mt-[1.4vh] font-serif text-[4.4vw] font-semibold leading-tight text-balance">{{ title }}</h2>
    <p v-for="(l, i) in lines" :key="i" class="mt-[1.2vh] max-w-[52vw] font-serif text-[1.6vw] italic text-parchment-dim text-balance">{{ l }}</p>
    <div class="mt-[2.4vh] h-px w-[18vw] bg-gradient-to-r from-transparent via-ember/70 to-transparent" />
  </div>
</template>
