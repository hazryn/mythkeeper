<script setup lang="ts">
import type { WikiBlock } from '@mythkeeper/engine';

/** A wiki page body drawn from parsed blocks: no HTML from content ever reaches the page. */
defineProps<{ blocks: WikiBlock[]; world: string; campaign?: string }>();
</script>

<template>
  <div class="space-y-4 text-lg leading-relaxed text-parchment-dim">
    <template v-for="(b, n) in blocks" :key="n">
      <h2 v-if="b.t === 'heading' && b.level === 2" class="pt-4 font-serif text-3xl font-semibold text-parchment">{{ b.text }}</h2>
      <h3 v-else-if="b.t === 'heading'" class="pt-2 font-serif text-2xl font-semibold text-parchment">{{ b.text }}</h3>
      <p v-else-if="b.t === 'paragraph'"><WikiInlines :inlines="b.inlines" :world="world" :campaign="campaign" /></p>
      <ul v-else-if="b.t === 'list'" class="list-disc space-y-1.5 pl-6 marker:text-ember">
        <li v-for="(item, k) in b.items" :key="k"><WikiInlines :inlines="item" :world="world" :campaign="campaign" /></li>
      </ul>
      <blockquote v-else-if="b.t === 'quote'" class="border-l-2 border-ember/60 pl-4 font-serif text-xl italic"><WikiInlines :inlines="b.inlines" :world="world" :campaign="campaign" /></blockquote>
    </template>
  </div>
</template>
