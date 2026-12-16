<script setup lang="ts">
import type { AdventureJobView, CampaignPackSummary, CampaignSummary, WorldSummary } from '@mythkeeper/engine';
import { AudioLines, BookOpen, Feather, Flame, Library, MoonStar, Trash2, Users } from 'lucide-vue-next';

const api = useApi();
const toast = useToast();
const { confirm } = useConfirm();
const packs = ref<CampaignPackSummary[]>([]);
const campaigns = ref<CampaignSummary[]>([]);
const worlds = ref<WorldSummary[]>([]);

// The world the players are choosing a story in, remembered on this device. Starting a story starts it there; campaigns already started keep their own world.
const WORLD_KEY = 'mythkeeper:world';
const worldId = ref<string | null>(null);
const world = computed(() => worlds.value.find((w) => w.id === worldId.value) ?? worlds.value[0] ?? null);
const shelf = computed(() => packs.value.filter((p) => p.worldId === world.value?.id));
const worldNames = computed(() => new Map(worlds.value.map((w) => [w.id, w.name])));
watch(world, (w) => {
  if (!w) return;
  enterWorld(w.id);
  localStorage.setItem(WORLD_KEY, w.id);
});
const loading = ref(true);
const creating = ref<string | null>(null);

const PHASES: Record<string, string> = { lobby: 'Zbieranie drużyny', creation: 'Tworzenie bohaterów', bond: 'Splatanie losów', playing: 'W trakcie' };

async function load() {
  try {
    [packs.value, campaigns.value, worlds.value] = await Promise.all([api.get<CampaignPackSummary[]>('/content/campaigns'), api.get<CampaignSummary[]>('/campaigns'), api.get<WorldSummary[]>('/content/worlds')]);
    const saved = localStorage.getItem(WORLD_KEY);
    worldId.value = worlds.value.some((w) => w.id === saved) ? saved : (worlds.value[0]?.id ?? null);
  } catch (e) {
    toast.error((e as Error).message);
  } finally {
    loading.value = false;
  }
}

async function start(packId: string) {
  creating.value = packId;
  try {
    const { id } = await api.post<{ id: string }>('/campaigns', { packId });
    await navigateTo(`/table/${id}`);
  } catch (e) {
    toast.error((e as Error).message);
    creating.value = null;
  }
}

async function remove(c: CampaignSummary) {
  const ok = await confirm({ title: 'Spalić tę kronikę?', text: `Rozgrywka „${c.title}” zniknie razem z zapisem przygody. Bohaterowie zostaną w archiwum.`, confirmLabel: 'Usuń', danger: true });
  if (!ok) return;
  try {
    await api.del(`/campaigns/${c.id}`);
    campaigns.value = campaigns.value.filter((x) => x.id !== c.id);
    toast.success('Kronika spłonęła.');
  } catch (e) {
    toast.error((e as Error).message);
  }
}

// "Nowa przygoda": the adventure the GM is writing, polled while it runs. A finished one stays on screen until the players put it away.
const DISMISSED_KEY = 'mythkeeper:adventure-dismissed';
const job = ref<AdventureJobView | null>(null);
const dismissed = ref<string | null>(null);
let poll: ReturnType<typeof setTimeout> | undefined;
const shownJob = computed(() => (job.value && (job.value.status === 'running' || job.value.id !== dismissed.value) ? job.value : null));

async function watchJob() {
  clearTimeout(poll);
  try {
    const before = job.value;
    job.value = (await api.get<{ job: AdventureJobView | null }>('/adventures/job')).job;
    const now = job.value;
    if (before?.status === 'running' && now?.id === before.id && now.status !== 'running') {
      if (now.status === 'done') {
        packs.value = await api.get<CampaignPackSummary[]>('/content/campaigns');
        toast.success(`Przygoda „${now.title}” czeka na półce.`, 'Nowa przygoda');
      } else toast.error(now.error ?? 'Nie udało się napisać przygody.', 'Nowa przygoda');
    }
  } catch {
    /* the server is restarting: try again in a moment */
  }
  if (job.value?.status === 'running') poll = setTimeout(watchJob, 2000);
}

function adventureStarted() {
  dismissed.value = null;
  void watchJob();
}

function dismissJob() {
  if (!job.value) return;
  dismissed.value = job.value.id;
  localStorage.setItem(DISMISSED_KEY, job.value.id);
}

async function removePack(p: CampaignPackSummary) {
  const ok = await confirm({ title: 'Wyrzucić tę przygodę?', text: `„${p.title}” zniknie z biblioteki razem z obrazami. Napisał ją Mistrz Gry, więc zawsze może napisać następną.`, confirmLabel: 'Wyrzuć', danger: true });
  if (!ok) return;
  try {
    await api.del(`/adventures/${p.id}`);
    packs.value = packs.value.filter((x) => x.id !== p.id);
    toast.success('Przygoda poszła do pieca.');
  } catch (e) {
    toast.error((e as Error).message);
  }
}

onMounted(() => {
  dismissed.value = localStorage.getItem(DISMISSED_KEY);
  void watchJob();
});
onBeforeUnmount(() => clearTimeout(poll));

/** One short line, so every card keeps the same three rows. */
function status(c: CampaignSummary): string {
  if (!c.completed) return PHASES[c.phase] ?? '';
  return c.sequelId ? 'Ukończona, z ciągiem dalszym' : 'Ukończona';
}

function ago(iso: string) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 2) return 'przed chwilą';
  if (min < 60) return `${min} min temu`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} godz. temu`;
  return new Date(iso).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });
}

onMounted(load);
useHead({ title: 'Mythkeeper' });

/** "Jeden wieczór", "3–5 wieczorów": how long a story takes, so players can pick one for tonight. */
function evenings(e: { min: number; max: number }): string {
  if (e.max <= 1) return 'Jeden wieczór';
  const n = e.max;
  const word = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'wieczory' : 'wieczorów';
  return e.min === e.max ? `${n} ${word}` : `${e.min}–${e.max} ${word}`;
}
</script>

<template>
  <div class="relative min-h-dvh overflow-clip">
    <div class="absolute inset-0">
      <img v-if="world?.cover" :key="world.id" :src="world.cover" alt="" class="size-full animate-kenburns object-cover opacity-45" />
      <div class="absolute inset-0 bg-gradient-to-b from-ink-950/30 via-ink-950/75 to-ink-950" />
      <div class="vignette absolute inset-0" />
    </div>

    <main class="relative mx-auto max-w-6xl px-5 pb-20 pt-[max(2.5rem,env(safe-area-inset-top))] sm:px-8">
      <header class="flex items-center justify-between gap-4">
        <div class="flex items-center gap-3">
          <img src="/icon.svg" alt="" class="size-10 animate-flicker" />
          <span class="font-serif text-2xl font-semibold tracking-wide">Mythkeeper</span>
        </div>
        <nav class="flex flex-wrap justify-end gap-2" aria-label="Więcej">
          <NuxtLink v-if="world" :to="`/wiki/${world.id}`" class="btn btn-ghost"><Library class="size-4" /> Wiki: {{ world.name }}</NuxtLink>
          <NuxtLink to="/voices" class="btn btn-ghost"><AudioLines class="size-4" /> Pracownia głosów</NuxtLink>
        </nav>
      </header>

      <section class="mt-16 max-w-3xl animate-rise sm:mt-24">
        <p class="eyebrow">Mistrz Gry, który nigdy nie odwołuje sesji</p>
        <h1 class="mt-3 font-serif text-5xl font-semibold leading-[1.02] sm:text-7xl">Usiądźcie przy ogniu.<br /><span class="text-ember">Reszta należy do mnie.</span></h1>
      </section>

      <section v-if="worlds.length > 1" class="mt-14" aria-labelledby="worlds">
        <h2 id="worlds" class="eyebrow mb-4">Świat</h2>
        <WorldsSwitch v-model="worldId" :worlds="worlds" />
      </section>

      <section class="mt-14" aria-labelledby="packs">
        <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 id="packs" class="eyebrow">Nowa opowieść{{ world && worlds.length > 1 ? ` · ${world.name}` : '' }}</h2>
          <LibraryNewAdventure :busy="job?.status === 'running'" :world="world?.id ?? null" @started="adventureStarted" />
        </div>
        <LibraryAdventureProgress v-if="shownJob" :job="shownJob" :starting="creating !== null" class="mb-5" @dismiss="dismissJob" @start="start" />
        <div v-if="loading" class="h-56 animate-pulse rounded-3xl bg-ink-800/60" />
        <div class="grid gap-5 md:grid-cols-2" :class="shelf.length >= 3 ? 'xl:grid-cols-3' : ''">
          <article v-for="p in shelf" :key="p.id" class="group panel relative overflow-hidden rounded-3xl" :class="shelf.length === 1 ? 'md:col-span-2' : ''">
            <img v-if="p.cover" :src="p.cover" alt="" class="absolute inset-0 size-full object-cover opacity-60 transition duration-700 group-hover:scale-105" />
            <div class="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/70 to-transparent" />
            <div class="relative flex min-h-96 flex-col justify-end p-6 sm:p-10">
              <p class="eyebrow flex flex-wrap items-center gap-2 text-ember!">
                {{ p.worldName }}
                <span v-if="p.generated" class="inline-flex items-center gap-1 rounded-full border border-echo/40 bg-ink-950/60 px-2 py-0.5 tracking-[0.12em] text-echo"><Feather class="size-3" /> Napisana przez MG</span>
              </p>
              <h3 class="mt-1 font-serif text-4xl font-semibold">{{ p.title }}</h3>
              <p class="mt-2 max-w-md text-parchment-dim">{{ p.tagline }}</p>
              <div class="mt-5 flex flex-wrap items-center gap-3">
                <button class="btn btn-primary" :disabled="creating !== null" @click="start(p.id)">
                  <Flame class="size-4" /> {{ creating === p.id ? 'Rozpalam ogień…' : 'Zacznij przy tym stole' }}
                </button>
                <span class="inline-flex items-center gap-1.5 text-sm text-parchment-mute"><Users class="size-4" /> {{ p.players.min }}–{{ p.players.max }} graczy</span>
                <span class="inline-flex items-center gap-1.5 text-sm text-parchment-mute"><MoonStar class="size-4" /> {{ evenings(p.evenings) }}</span>
                <button v-if="p.generated" class="ml-auto grid size-10 place-items-center rounded-xl text-parchment-mute transition hover:bg-blood/15 hover:text-blood" :aria-label="`Wyrzuć przygodę ${p.title}`" title="Wyrzuć przygodę" @click="removePack(p)">
                  <Trash2 class="size-4" />
                </button>
              </div>
            </div>
          </article>
        </div>
      </section>

      <section v-if="campaigns.length" class="mt-14" aria-labelledby="ongoing">
        <h2 id="ongoing" class="eyebrow mb-4">Wasze kroniki</h2>
        <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="c in campaigns" :key="c.id" class="panel group relative flex items-center gap-3 rounded-2xl p-3 pr-2">
            <NuxtLink :to="`/table/${c.id}`" class="flex min-w-0 flex-1 items-center gap-4 self-stretch">
              <div class="flex shrink-0 -space-x-4">
                <template v-if="c.heroes.length">
                  <img v-for="h in c.heroes" :key="h.name" :src="h.portrait ?? c.cover ?? ''" :alt="h.name" class="size-14 shrink-0 rounded-full border-2 border-ink-900 object-cover object-[50%_15%]" />
                </template>
                <img v-else :src="c.cover ?? ''" alt="" class="size-14 shrink-0 rounded-full border-2 border-ink-900 object-cover" />
              </div>
              <div class="min-w-0 flex-1">
                <p class="truncate font-serif text-xl font-semibold leading-tight">{{ c.heroes.map((h) => h.name).join(' i ') || c.title }}</p>
                <p v-if="c.heroes.length" class="truncate text-sm text-parchment-dim">{{ c.title }}</p>
                <p class="mt-0.5 truncate text-xs text-parchment-mute">
                  <span v-if="worlds.length > 1">{{ worldNames.get(c.worldId) ?? c.worldId }} · </span><span :class="c.completed ? 'text-ember' : ''">{{ status(c) }}</span> · {{ ago(c.updatedAt) }}
                </p>
              </div>
            </NuxtLink>
            <div class="flex shrink-0 flex-col gap-1">
              <NuxtLink v-if="c.phase === 'playing'" :to="`/kronika/${c.id}`" class="grid size-10 place-items-center rounded-xl text-parchment-mute opacity-70 transition hover:bg-ember/15 hover:text-ember group-hover:opacity-100" :aria-label="`Kronika przygody ${c.title}`" title="Kronika przygody">
                <BookOpen class="size-4" />
              </NuxtLink>
              <button class="grid size-10 place-items-center rounded-xl text-parchment-mute opacity-70 transition hover:bg-blood/15 hover:text-blood group-hover:opacity-100" :aria-label="`Usuń kronikę ${c.title}`" title="Usuń kronikę" @click="remove(c)">
                <Trash2 class="size-4" />
              </button>
            </div>
          </li>
        </ul>
      </section>
    </main>
  </div>
</template>
