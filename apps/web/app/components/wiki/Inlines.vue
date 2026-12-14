<script setup lang="ts">
import type { WikiInline } from '@mythkeeper/engine';

/** One line of a wiki page: plain words, bold, italics and links to other pages (kept in the same story when there is one). */
defineProps<{ inlines: WikiInline[]; world: string; campaign?: string }>();
</script>

<template>
  <template v-for="(i, n) in inlines" :key="n">
    <NuxtLink v-if="i.t === 'link'" :to="{ path: `/wiki/${world}/${i.page}`, query: campaign ? { c: campaign } : {} }" class="text-ember underline decoration-ember/40 underline-offset-4 transition hover:decoration-ember">{{ i.text }}</NuxtLink>
    <strong v-else-if="i.t === 'strong'" class="font-semibold text-parchment">{{ i.text }}</strong>
    <em v-else-if="i.t === 'em'">{{ i.text }}</em>
    <template v-else>{{ i.text }}</template>
  </template>
</template>
