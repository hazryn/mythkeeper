<script setup lang="ts">
import type { CampaignState } from '@mythkeeper/engine';
import { Check, Flame, Smartphone } from 'lucide-vue-next';

const props = defineProps<{ state: CampaignState }>();
const api = useApi();
const toast = useToast();
const starting = ref(false);
const qrSize = ref(200);
onMounted(() => (qrSize.value = Math.round(Math.min(230, window.innerWidth * 0.11))));
const joined = computed(() => props.state.seats.filter((s) => s.playerName));
// Heroes going on from an earlier story are ready: the table starts with the story, not with making them.
const returning = computed(() => joined.value.length > 0 && joined.value.every((s) => s.hero));

function seatUrl(n: number) {
  return `${props.state.publicOrigin}/play/${props.state.id}/${n}`;
}

async function start() {
  starting.value = true;
  try {
    await api.post(`/campaigns/${props.state.id}/start`);
  } catch (e) {
    toast.error((e as Error).message);
  } finally {
    starting.value = false;
  }
}
</script>

<template>
  <div class="absolute inset-0 grid grid-cols-[1.15fr_1fr] gap-[4vw] px-[5vw] py-[5vh]">
    <section class="flex flex-col justify-end pb-[4vh]">
      <p class="eyebrow text-[0.9vw]! text-ember!">{{ state.legacy.length ? `Dalsze losy po „${state.legacy.at(-1)!.title}”` : state.worldTitle }}</p>
      <h1 class="mt-2 font-serif text-[6.2vw] font-semibold leading-[0.95] text-shadow-strong">{{ state.title }}</h1>
      <p class="mt-4 max-w-[38vw] font-serif text-[1.8vw] italic leading-snug text-parchment-dim text-shadow-strong">{{ state.tagline }}</p>
      <div class="rule my-[3vh] max-w-[30vw]" />
      <div class="flex items-center gap-5">
        <button class="btn btn-primary h-16 px-8 text-xl" :disabled="!joined.length || starting" @click="start">
          <Flame class="size-6" /> {{ starting ? 'Rozpalam…' : 'Zaczynamy' }}
        </button>
        <p class="max-w-[22vw] text-[1vw] text-parchment-mute">
          {{ !joined.length ? 'Zeskanujcie kody telefonami, żeby usiąść przy stole.' : returning ? 'Bohaterowie wracają: gdy wszyscy siedzą, ruszamy od razu z opowieścią.' : 'Gdy wszyscy siedzą, zaczynamy od stworzenia bohaterów.' }}
        </p>
      </div>
    </section>

    <section class="flex flex-col justify-center gap-[2.5vh]">
      <div class="grid grid-cols-2 gap-[1.5vw]">
        <div v-for="seat in state.seats" :key="seat.seatNo" class="panel grain relative flex flex-col items-center rounded-3xl p-[1.4vw] text-center">
          <p class="eyebrow text-[0.75vw]!">Miejsce {{ seat.seatNo }}</p>
          <div class="relative mt-3">
            <CommonQr :value="seatUrl(seat.seatNo)" :size="qrSize" :class="seat.playerName ? 'opacity-25 blur-[2px]' : ''" />
            <div v-if="seat.playerName" class="absolute inset-0 grid place-items-center">
              <span class="grid size-16 place-items-center rounded-full bg-moss/90 text-ink-950 shadow-lg"><Check class="size-9" /></span>
            </div>
          </div>
          <p class="mt-3 font-serif text-[1.7vw] font-semibold">{{ seat.playerName ?? 'Wolne miejsce' }}</p>
          <p class="mt-1 flex items-center gap-1.5 text-[0.8vw] text-parchment-mute">
            <Smartphone class="size-[0.9vw]" />
            <span v-if="seat.playerName">{{ seat.connected ? 'telefon połączony' : 'telefon uśpiony' }}</span>
            <span v-else>zeskanuj aparatem telefonu</span>
          </p>
        </div>
      </div>
    </section>
  </div>
</template>
