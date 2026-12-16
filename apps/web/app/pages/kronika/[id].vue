<script setup lang="ts">
import type { CampaignState, JournalLine } from '@mythkeeper/engine';
import { ArrowLeft, Printer } from 'lucide-vue-next';

/**
 * The chronicle of one adventure as a book to keep: the heroes, every evening as the chronicler wrote it, the milestones in between, and the epilogue with each hero's fate. Shared entries only, so nothing private to one player leaks. Prints to a clean parchment page.
 */
const route = useRoute();
const id = route.params.id as string;
const api = useApi();
const state = ref<CampaignState | null>(null);
const failed = ref<string | null>(null);

onMounted(async () => {
  try {
    state.value = await api.get<CampaignState>(`/campaigns/${id}`);
    enterWorld(state.value);
  } catch (e) {
    failed.value = (e as Error).message;
  }
});

useHead(() => ({ title: state.value ? `Kronika: ${state.value.title}` : 'Kronika' }));

const heroes = computed(() => state.value?.seats.filter((s) => s.hero).map((s) => s.hero!) ?? []);

interface Page {
  key: number;
  kind: 'evening' | 'milestone' | 'chapter';
  title: string;
  text: string;
  date: string;
}

/** Chronicle entries are written as "Title. Text"; the epilogue has its own place at the end. */
function split(text: string): { title: string; text: string } {
  const i = text.indexOf('. ');
  return i > 0 && i < 80 ? { title: text.slice(0, i), text: text.slice(i + 2) } : { title: '', text };
}

const pages = computed<Page[]>(() =>
  (state.value?.journal ?? [])
    .filter((j: JournalLine) => j.seat === 'all' && (j.kind === 'chronicle' || j.kind === 'milestone' || j.kind === 'chapter') && !j.text.startsWith('Epilog.') && !j.text.startsWith('Koniec kampanii:'))
    .map((j) => {
      const date = new Date(j.createdAt).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });
      if (j.kind === 'milestone' || j.kind === 'chapter') return { key: j.id, kind: j.kind, title: '', text: j.text, date };
      const { title, text } = split(j.text);
      return { key: j.id, kind: 'evening', title, text, date };
    }),
);
const evenings = computed(() => pages.value.filter((p) => p.kind === 'evening').length);

function print() {
  window.print();
}

function fateOf(name: string) {
  return state.value?.finale?.fates.find((f) => f.hero === name)?.text ?? null;
}
</script>

<template>
  <div class="chronicle min-h-dvh bg-ink-950">
    <div v-if="failed" class="grid min-h-dvh place-items-center px-6 text-center text-parchment-dim">{{ failed }}</div>
    <div v-else-if="!state" class="grid min-h-dvh place-items-center"><img src="/icon.svg" alt="Wczytuję" class="size-14 animate-flicker" /></div>

    <article v-else class="mx-auto max-w-3xl px-6 pb-24 pt-8 sm:px-10">
      <nav class="no-print mb-8 flex items-center justify-between gap-3">
        <NuxtLink to="/" class="btn btn-ghost"><ArrowLeft class="size-4" /> Biblioteka</NuxtLink>
        <button class="btn btn-ghost" @click="print"><Printer class="size-4" /> Drukuj albo zapisz PDF</button>
      </nav>

      <header class="cover relative overflow-hidden rounded-3xl">
        <img v-if="state.cover" :src="state.cover" alt="" class="aspect-[16/9] w-full object-cover" />
        <div class="cover-shade absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/40 to-transparent" />
        <div class="cover-title absolute inset-x-0 bottom-0 p-6 sm:p-10">
          <p class="eyebrow text-ember!">Kronika przygody</p>
          <h1 class="mt-1 font-serif text-4xl font-semibold leading-tight sm:text-6xl">{{ state.title }}</h1>
          <p class="mt-2 max-w-xl font-serif text-lg italic text-parchment-dim">{{ state.tagline }}</p>
        </div>
      </header>

      <p v-if="state.legacy.length" class="mt-8 text-center font-serif italic text-parchment-dim">
        Dalsze losy po {{ state.legacy.map((e) => `„${e.title}”`).join(', ') }}.
      </p>

      <section class="mt-10" aria-labelledby="heroes">
        <h2 id="heroes" class="eyebrow mb-4">{{ heroes.length > 1 ? 'Bohaterowie' : 'Bohater' }}</h2>
        <ul class="grid gap-4" :class="heroes.length > 1 ? 'sm:grid-cols-2' : ''">
          <li v-for="h in heroes" :key="h.id" class="panel flex items-center gap-4 rounded-2xl p-4">
            <img v-if="h.portrait" :src="h.portrait" :alt="h.name" class="size-20 shrink-0 rounded-full object-cover object-[50%_15%] ring-2 ring-ember/40" />
            <div>
              <p class="font-serif text-2xl font-semibold">{{ h.name }}</p>
              <p class="text-sm text-parchment-mute">{{ h.ancestryName }} · {{ h.archetypeName }} · poziom {{ h.sheet.level }}</p>
              <p v-if="h.sheet.profile?.concept" class="mt-1 text-parchment-dim">{{ h.sheet.profile.concept }}</p>
            </div>
          </li>
        </ul>
        <p v-if="state.bond" class="mt-4 font-serif italic text-parchment-dim">{{ state.bond }}</p>
      </section>

      <section class="mt-12" aria-labelledby="story">
        <h2 id="story" class="eyebrow mb-6">Przebieg{{ evenings ? `, wieczorów: ${evenings}` : '' }}</h2>
        <p v-if="!pages.length" class="font-serif italic text-parchment-mute">Kronikarz jeszcze nic nie zapisał. Na koniec wieczoru kliknijcie na stole „Kończymy na dziś”.</p>
        <ol class="space-y-6">
          <li v-for="p in pages" :key="p.key" class="page">
            <template v-if="p.kind === 'evening'">
              <p class="text-xs uppercase tracking-[0.2em] text-parchment-mute">{{ p.date }}</p>
              <h3 v-if="p.title" class="mt-1 font-serif text-2xl font-semibold text-ember">{{ p.title }}</h3>
              <p class="mt-2 font-serif text-lg leading-relaxed text-parchment">{{ p.text }}</p>
            </template>
            <h3 v-else-if="p.kind === 'chapter'" class="pt-4 font-serif text-3xl font-semibold text-parchment">{{ p.text }}</h3>
            <p v-else class="milestone flex items-center gap-3 font-serif italic text-parchment-dim">
              <span class="h-px flex-1 bg-ember/30" /> {{ p.text }} <span class="h-px flex-1 bg-ember/30" />
            </p>
          </li>
        </ol>
      </section>

      <section v-if="state.finale" class="mt-14" aria-labelledby="epilogue">
        <div class="rule mx-auto mb-8 max-w-xs" />
        <h2 id="epilogue" class="text-center font-serif text-3xl font-semibold">Epilog</h2>
        <p class="mt-4 font-serif text-xl italic leading-relaxed text-parchment">{{ state.finale.epilogue }}</p>
        <ul class="mt-8 space-y-4">
          <li v-for="h in heroes.filter((x) => fateOf(x.name))" :key="h.id" class="flex gap-4">
            <img v-if="h.portrait" :src="h.portrait" :alt="h.name" class="size-14 shrink-0 rounded-full object-cover object-[50%_15%]" />
            <p class="leading-relaxed text-parchment-dim"><span class="font-serif text-lg font-semibold text-ember">{{ h.name }}.</span> {{ fateOf(h.name) }}</p>
          </li>
        </ul>
      </section>
    </article>
  </div>
</template>

<style>
/* Global on purpose, but only under .chronicle: on paper every descendant turns to dark ink on a light page, which a scoped rule cannot reach. */
@media print {
  /* Toasts and other app-wide layers stay on screen, not on paper. */
  body:has(.chronicle) [role='status'],
  body:has(.chronicle) [aria-live] {
    display: none !important;
  }
  html:has(.chronicle),
  body:has(.chronicle) {
    background: #fbf7ee !important;
  }
  .chronicle .no-print {
    display: none !important;
  }
  .chronicle,
  .chronicle * {
    background: transparent !important;
    color: #1c140c !important;
    border-color: #b9a888 !important;
    box-shadow: none !important;
    text-shadow: none !important;
  }
  .chronicle .cover {
    border-radius: 0;
  }
  /* The title sits under the picture on paper, not on top of it. */
  .chronicle .cover-shade {
    display: none !important;
  }
  .chronicle .cover-title {
    position: static !important;
    padding: 1rem 0 0 !important;
  }
  .chronicle .page,
  .chronicle li {
    break-inside: avoid;
  }
  .chronicle h2,
  .chronicle h3 {
    break-after: avoid;
  }
}
</style>
