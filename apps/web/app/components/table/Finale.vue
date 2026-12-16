<script setup lang="ts">
import type { CampaignPackSummary, CampaignState, FinaleView } from '@mythkeeper/engine';
import { ArrowRight, BookOpen, Flame, Footprints, Library } from 'lucide-vue-next';

/**
 * The end of the story on the TV: the epilogue, what became of each hero, and where they may go next. The way on shows only once the narrator has finished reading, so nobody clicks over the last words.
 */
const props = defineProps<{ state: CampaignState; finale: FinaleView; narrating: boolean }>();
const emit = defineEmits<{ stay: [] }>();
const api = useApi();
const toast = useToast();
const packs = ref<CampaignPackSummary[]>([]);
const starting = ref<string | null>(null);
// The road to the next story: how long and through which lands.
const roadLabel = (r: { days: number; via: string[] }) => `${r.days === 1 ? 'Dzień drogi' : `Około ${r.days} dni drogi`}${r.via.length > 1 ? ` przez ${r.via.join(', ')}` : ''}`;

const heroes = computed(() => props.state.seats.filter((s) => s.hero && !s.away).map((s) => s.hero!));
const fates = computed(() =>
  props.finale.fates.map((f) => ({ ...f, portrait: heroes.value.find((h) => h.name === f.hero)?.portrait ?? null })),
);
// Other stories of the same world the heroes have not lived through yet: they may only go on where their world goes on.
const onward = computed(() => {
  const world = packs.value.find((p) => p.id === props.state.packId)?.worldId;
  const lived = new Set([props.state.packId, ...props.state.legacy.map((e) => e.packId).filter(Boolean)]);
  return packs.value.filter((p) => p.worldId === world && !lived.has(p.id));
});
const staying = ref(false);

async function stay() {
  staying.value = true;
  try {
    await api.post(`/campaigns/${props.state.id}/linger`);
    emit('stay');
  } catch (e) {
    toast.error((e as Error).message);
  } finally {
    staying.value = false;
  }
}

function follow() {
  window.location.assign(`/table/${props.state.sequelId}`);
}

onMounted(async () => {
  try {
    packs.value = await api.get<CampaignPackSummary[]>('/content/campaigns');
  } catch (e) {
    toast.error((e as Error).message);
  }
});

async function goOn(pack: CampaignPackSummary) {
  starting.value = pack.id;
  try {
    const { id } = await api.post<{ id: string }>('/campaigns', { packId: pack.id, sequelOf: props.state.id });
    // A full load: every bit of this table (sockets, sounds, timers) belongs to the finished story.
    window.location.assign(`/table/${id}`);
  } catch (e) {
    toast.error((e as Error).message);
    starting.value = null;
  }
}
</script>

<template>
  <div class="absolute inset-0 z-30 overflow-y-auto bg-ink-950/85 backdrop-blur-[6px]" role="dialog" aria-modal="true" aria-labelledby="finale-title">
    <div class="mx-auto flex min-h-full max-w-[70vw] flex-col items-center justify-center px-[4vw] py-[4vh] text-center">
      <div class="h-px w-[18vw] bg-gradient-to-r from-transparent via-ember/70 to-transparent" />
      <p class="eyebrow mt-[1.8vh] text-[1vw]! text-ember!">Koniec opowieści</p>
      <h2 id="finale-title" class="mt-[1.2vh] font-serif text-[3.6vw] font-semibold leading-tight text-balance">{{ state.title }}</h2>
      <p class="mt-[2vh] max-w-[56vw] font-serif text-[1.5vw] italic leading-snug text-parchment text-balance">{{ finale.epilogue }}</p>

      <ul v-if="fates.length" class="mt-[3vh] grid w-full gap-[2vw]" :class="fates.length > 1 ? 'grid-cols-2' : 'grid-cols-1 max-w-[32vw]'">
        <li v-for="f in fates" :key="f.hero" class="flex items-center gap-[1.2vw] rounded-2xl bg-ink-900/70 p-[1.2vw] text-left ring-1 ring-parchment/10">
          <img v-if="f.portrait" :src="f.portrait" :alt="f.hero" class="size-[5vw] shrink-0 rounded-full object-cover object-[50%_15%] ring-2 ring-ember/50" />
          <div class="min-w-0">
            <p class="font-serif text-[1.5vw] font-semibold text-ember-bright">{{ f.hero }}</p>
            <p class="mt-1 text-[1.1vw] leading-snug text-parchment-dim">{{ f.text }}</p>
          </div>
        </li>
      </ul>

      <Transition enter-from-class="opacity-0 translate-y-2" enter-active-class="transition duration-700">
        <section v-if="!narrating" class="mt-[3.5vh] w-full" aria-labelledby="finale-next">
          <h3 id="finale-next" class="eyebrow text-[0.9vw]!">Co dalej z bohaterami?</h3>
          <div v-if="state.sequelId" class="mt-[2vh] flex justify-center">
            <button class="btn btn-primary h-14 px-8 text-lg" @click="follow"><ArrowRight class="size-5" /> Bohaterowie już ruszyli dalej: do ich dalszych losów</button>
          </div>
          <p v-else-if="packs.length && !onward.length" class="mt-[1.6vh] font-serif text-[1.2vw] italic text-parchment-dim">W tym świecie nie ma jeszcze kolejnej opowieści dla tych bohaterów.</p>
          <div v-else class="mt-[2vh] flex flex-wrap items-stretch justify-center gap-[1.2vw]">
            <button
              v-for="p in onward"
              :key="p.id"
              class="group relative flex w-[22vw] overflow-hidden rounded-2xl text-left ring-1 ring-parchment/15 transition hover:ring-ember/70 focus-visible:outline-2 focus-visible:outline-ember disabled:opacity-50"
              :disabled="starting !== null"
              @click="goOn(p)"
            >
              <img v-if="p.cover" :src="p.cover" alt="" class="absolute inset-0 size-full object-cover opacity-50 transition duration-700 group-hover:scale-105" />
              <span class="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/70 to-ink-950/20" />
              <span class="relative flex w-full flex-col gap-1 p-[1.1vw] pt-[3vh]">
                <span class="eyebrow text-[0.75vw]! text-ember!">Dalsza przygoda</span>
                <span class="font-serif text-[1.6vw] font-semibold leading-tight">{{ p.title }}</span>
                <span class="text-[0.9vw] leading-snug text-parchment-dim">{{ p.tagline }}</span>
                <span v-if="state.journeys[p.id]" class="inline-flex items-center gap-2 text-[0.85vw] text-parchment-mute"><Footprints class="size-[1vw]" />{{ roadLabel(state.journeys[p.id]!) }}</span>
                <span class="mt-2 inline-flex items-center gap-2 text-[0.95vw] text-ember-bright">
                  <Flame v-if="starting === p.id" class="size-[1.1vw] animate-flicker" /><ArrowRight v-else class="size-[1.1vw]" />
                  {{ starting === p.id ? 'Rozpalam ogień…' : 'Ci sami bohaterowie, świat pamięta' }}
                </span>
              </span>
            </button>
          </div>
          <div class="mt-[2.4vh] flex justify-center gap-[1vw]">
            <button v-if="!state.sequelId" class="btn btn-ghost h-12 px-6 text-base" :disabled="staying" @click="stay">Zostańmy jeszcze tutaj</button>
            <NuxtLink :to="`/kronika/${state.id}`" class="btn btn-ghost h-12 px-6 text-base"><BookOpen class="size-4" /> Kronika przygody</NuxtLink>
            <NuxtLink to="/" class="btn btn-ghost h-12 px-6 text-base"><Library class="size-4" /> Biblioteka</NuxtLink>
          </div>
        </section>
      </Transition>
    </div>
  </div>
</template>
