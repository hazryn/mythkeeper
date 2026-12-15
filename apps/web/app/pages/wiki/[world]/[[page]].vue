<script setup lang="ts">
import type { WikiIndex, WikiPageSummary, WikiPageView } from '@mythkeeper/engine';
import { ArrowLeft, Library, Menu, Search, X } from 'lucide-vue-next';

/**
 * The world wiki: the table of contents on the left (a drawer on a phone), the page in the middle. Without a page it opens on the world and its known map. Opened from a phone in a story (`?c=`), it also holds the people and places that table has met, and the map shows that table's fog.
 */
const route = useRoute();
const world = route.params.world as string;
const campaign = computed(() => (typeof route.query.c === 'string' ? route.query.c : undefined));
const pageId = computed(() => (typeof route.params.page === 'string' && route.params.page ? route.params.page : null));
const api = useApi();
const index = ref<WikiIndex | null>(null);
const page = ref<WikiPageView | null>(null);
const failed = ref<string | null>(null);
const pageFailed = ref<string | null>(null);
const query = ref('');
const drawer = ref(false);
const picked = ref<string | null>(null);
const seen = useWikiSeen(world, campaign.value);
const fresh = ref(new Set<string>());
const withCampaign = (path: string) => `${path}${campaign.value ? `?campaign=${campaign.value}` : ''}`;

onMounted(async () => {
  enterWorld(world);
  try {
    index.value = await api.get<WikiIndex>(withCampaign(`/wiki/${world}`));
    fresh.value = new Set(seen.unseen(index.value.pages.map((p) => p.id)));
  } catch (e) {
    failed.value = (e as Error).message;
  }
});

async function loadPage() {
  page.value = null;
  pageFailed.value = null;
  drawer.value = false;
  if (!pageId.value) return;
  try {
    page.value = await api.get<WikiPageView>(withCampaign(`/wiki/${world}/${pageId.value}`));
    seen.markSeen(page.value.id);
    fresh.value.delete(page.value.id);
  } catch (e) {
    pageFailed.value = (e as Error).message;
  }
  if (import.meta.client) window.scrollTo({ top: 0 });
}
onMounted(loadPage);
watch(pageId, loadPage);

useHead(() => ({ title: page.value ? `${page.value.title} · Wiki` : index.value ? `Wiki: ${index.value.world.title}` : 'Wiki' }));

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l');
const sections = computed(() => {
  const q = fold(query.value.trim());
  const pages = (index.value?.pages ?? []).filter((p) => !q || fold(`${p.title} ${p.summary}`).includes(q));
  return WIKI_SECTIONS.map((s) => ({ ...s, pages: pages.filter((p) => p.kind === s.kind).sort((a, b) => a.title.localeCompare(b.title, 'pl')) })).filter((s) => s.pages.length);
});
const to = (id?: string) => ({ path: id ? `/wiki/${world}/${id}` : `/wiki/${world}`, query: campaign.value ? { c: campaign.value } : {} });
const hasPage = (id: string) => index.value?.pages.some((p: WikiPageSummary) => p.id === id) ?? false;
const place = computed(() => index.value?.map?.places.find((p) => p.id === picked.value) ?? null);
const back = computed(() => (campaign.value ? null : '/'));

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') drawer.value = false;
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div class="min-h-dvh lg:grid lg:grid-cols-[19rem_minmax(0,1fr)]">
    <!-- Phone: a bar with the table of contents behind a button. -->
    <header class="sticky top-0 z-30 flex items-center gap-2 border-b border-parchment/10 bg-ink-950/90 px-3 pt-[env(safe-area-inset-top)] backdrop-blur lg:hidden">
      <button class="grid size-11 place-items-center rounded-xl text-parchment-dim hover:text-ember" aria-label="Spis treści" :aria-expanded="drawer" aria-controls="wiki-nav" @click="drawer = true"><Menu class="size-6" /></button>
      <NuxtLink :to="to()" class="min-w-0 flex-1 truncate py-3 font-serif text-lg font-semibold">{{ index?.world.title ?? 'Wiki' }}</NuxtLink>
    </header>

    <Transition enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition-opacity duration-200" leave-active-class="transition-opacity duration-150">
      <div v-if="drawer" class="fixed inset-0 z-40 bg-ink-950/60 lg:hidden" aria-hidden="true" @click="drawer = false" />
    </Transition>

    <nav
      id="wiki-nav"
      aria-label="Spis treści wiki"
      class="fixed inset-y-0 left-0 z-50 flex w-[min(19rem,85vw)] flex-col border-r border-parchment/10 bg-ink-900 transition-transform duration-200 lg:sticky lg:top-0 lg:z-auto lg:h-dvh lg:w-auto lg:translate-x-0"
      :class="drawer ? 'translate-x-0' : '-translate-x-full'"
    >
      <div class="flex items-center gap-2 px-4 pb-2 pt-[max(1rem,env(safe-area-inset-top))]">
        <NuxtLink v-if="back" :to="back" class="inline-flex min-h-11 flex-1 items-center gap-2 text-sm text-parchment-mute hover:text-ember"><ArrowLeft class="size-4" /> Mythkeeper</NuxtLink>
        <span v-else class="flex-1" />
        <button class="grid size-11 place-items-center rounded-xl text-parchment-mute hover:text-ember lg:hidden" aria-label="Zamknij spis" @click="drawer = false"><X class="size-5" /></button>
      </div>
      <NuxtLink :to="to()" class="mx-4 flex items-center gap-2 rounded-xl py-1 font-serif text-2xl font-semibold leading-tight" :class="!pageId ? 'text-ember' : 'hover:text-ember'"><Library class="size-5 shrink-0" /> {{ index?.world.title ?? 'Wiki' }}</NuxtLink>
      <label class="mx-4 mt-4 flex min-h-11 items-center gap-2 rounded-xl border border-parchment/12 bg-ink-850 px-3 focus-within:border-ember/60">
        <Search class="size-4 text-parchment-mute" aria-hidden="true" />
        <span class="sr-only">Szukaj w wiki</span>
        <input v-model="query" type="search" placeholder="Szukaj…" class="w-full bg-transparent py-2 text-base outline-none placeholder:text-parchment-mute" />
      </label>
      <div class="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <section v-for="s in sections" :key="s.kind" class="mt-4">
          <h2 class="eyebrow px-2 pb-1">{{ s.label }}</h2>
          <ul>
            <li v-for="p in s.pages" :key="p.id">
              <NuxtLink
                :to="to(p.id)"
                class="flex min-h-10 items-center rounded-lg px-2 py-1.5 text-[0.95rem] transition"
                :class="pageId === p.id ? 'bg-ember/15 font-semibold text-ember' : 'text-parchment-dim hover:bg-ink-800 hover:text-parchment'"
                :aria-current="pageId === p.id ? 'page' : undefined"
              >
                <span class="flex-1">{{ p.title }}</span>
                <span v-if="fresh.has(p.id)" class="ml-2 rounded-full bg-ember px-1.5 text-[0.65rem] font-bold uppercase tracking-wide text-ink-950">nowe</span>
              </NuxtLink>
            </li>
          </ul>
        </section>
        <p v-if="index && !sections.length" class="px-2 pt-4 text-sm text-parchment-mute">Nic tu o tym nie ma. Jeszcze.</p>
      </div>
    </nav>

    <main class="min-w-0 px-5 pb-20 pt-6 sm:px-8 lg:pt-10">
      <div class="mx-auto max-w-3xl">
        <p v-if="failed" class="mt-10 text-blood">{{ failed }}</p>

        <!-- A page. -->
        <template v-else-if="pageId">
          <p v-if="pageFailed" class="mt-10 font-serif text-2xl italic text-parchment-dim">{{ pageFailed }}</p>
          <article v-else-if="page">
            <img v-if="page.image" :src="page.image" alt="" class="mb-6 aspect-[16/9] w-full rounded-3xl object-cover" />
            <p class="eyebrow">{{ WIKI_KIND_LABEL[page.kind] }}</p>
            <h1 class="mt-1 font-serif text-4xl font-semibold leading-tight sm:text-5xl">{{ page.title }}</h1>
            <p v-if="page.summary" class="mt-3 font-serif text-xl italic text-parchment">{{ page.summary }}</p>
            <WikiBlocks class="mt-6" :blocks="page.blocks" :world="world" :campaign="campaign" />
            <section v-if="page.linkedFrom.length" class="mt-12 border-t border-parchment/10 pt-6" aria-labelledby="backlinks">
              <h2 id="backlinks" class="eyebrow mb-3">Wspominają o tym</h2>
              <ul class="flex flex-wrap gap-2">
                <li v-for="l in page.linkedFrom" :key="l.id"><NuxtLink :to="to(l.id)" class="chip">{{ l.title }}</NuxtLink></li>
              </ul>
            </section>
          </article>
          <div v-else class="h-64 animate-pulse rounded-3xl bg-ink-800/60" />
        </template>

        <!-- The world and its known map. -->
        <template v-else-if="index">
          <p class="eyebrow">Wiki świata</p>
          <h1 class="mt-1 font-serif text-4xl font-semibold leading-tight sm:text-5xl">{{ index.world.title }}</h1>
          <p class="mt-4 text-lg leading-relaxed text-parchment-dim">{{ index.world.summary }}</p>
          <section v-if="index.map" class="mt-8" aria-labelledby="known-map">
            <h2 id="known-map" class="eyebrow mb-1">Mapa znana</h2>
            <p class="mb-3 text-sm text-parchment-mute">{{ campaign ? 'Miejsca, w których była wasza drużyna. Reszta kryje się we mgle.' : 'Miejsca odkryte we wszystkich waszych opowieściach. Reszta kryje się we mgle.' }}</p>
            <CommonWorldMap :map="index.map" :start-scale="1.4" class="h-[min(70dvh,40rem)] min-h-80 overflow-hidden rounded-3xl" @select="picked = $event" />
            <div v-if="place" class="panel mt-3 rounded-2xl p-4" aria-live="polite">
              <p class="font-serif text-xl font-semibold" :class="place.current ? 'text-ember' : ''">{{ place.name }}</p>
              <p class="mt-1 text-parchment-dim">{{ place.about }}</p>
              <NuxtLink v-if="hasPage(place.id)" :to="to(place.id)" class="mt-2 inline-flex min-h-11 items-center gap-2 text-ember"><Library class="size-4" /> Czytaj dalej</NuxtLink>
            </div>
          </section>
        </template>
        <div v-else class="h-64 animate-pulse rounded-3xl bg-ink-800/60" />
      </div>
    </main>
  </div>
</template>
