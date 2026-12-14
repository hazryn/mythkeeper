<script setup lang="ts">
import type { JournalLine } from '@mythkeeper/engine';
import { BookOpen, Bookmark, Compass, Feather, Milestone, Search } from 'lucide-vue-next';

const props = defineProps<{ journal: JournalLine[]; seatNo: number; secrets: string[] }>();
const parts = computed(() => journalParts(props.journal, props.seatNo));
const empty = computed(() => !parts.value.some((p) => p.items.length));
const icon = { clue: Search, quest: Compass, note: BookOpen, milestone: Milestone, chronicle: Feather, chapter: Bookmark };
const label = { clue: 'Trop', quest: 'Zadanie', note: 'Notatka', milestone: 'Kamień milowy', chronicle: 'Kronika', chapter: 'Rozdział' };
</script>

<template>
  <div>
    <section v-if="secrets.length" class="mb-6">
      <h3 class="eyebrow mb-2 text-echo!">Tylko ty wiesz</h3>
      <ul class="space-y-2">
        <li v-for="(s, i) in [...secrets].reverse()" :key="i" class="rounded-2xl border border-echo/30 bg-echo/5 p-4 font-serif text-lg italic">{{ s }}</li>
      </ul>
    </section>
    <h3 class="eyebrow mb-2">Dziennik drużyny</h3>
    <p v-if="empty" class="mb-4 rounded-2xl bg-ink-850 p-6 text-center text-parchment-mute">Jeszcze pusto. Tropy i zadania pojawią się tu same.</p>
    <section v-for="p in parts" :key="p.head?.id ?? 'start'" class="mb-5">
      <h4 v-if="p.head" class="mb-2 flex items-center gap-2 font-serif text-xl font-semibold text-parchment">
        <Bookmark class="size-5 shrink-0 text-ember" />{{ p.head.text }}
      </h4>
      <ul class="space-y-2">
        <li v-for="j in p.items" :key="j.id" class="flex gap-3 rounded-2xl bg-ink-850 p-4">
          <component :is="icon[j.kind]" class="mt-0.5 size-5 shrink-0" :class="j.kind === 'quest' || j.kind === 'milestone' ? 'text-ember' : j.kind === 'chronicle' ? 'text-echo' : 'text-parchment-mute'" />
          <div>
            <p class="text-xs uppercase tracking-widest text-parchment-mute">{{ label[j.kind] }}</p>
            <p class="mt-0.5" :class="j.kind === 'chronicle' && 'font-serif text-lg italic'">{{ j.text }}</p>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>
