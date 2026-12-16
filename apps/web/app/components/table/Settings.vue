<script setup lang="ts">
import type { CampaignState, SeatView } from '@mythkeeper/engine';
import { LogIn, LogOut } from 'lucide-vue-next';

/** The table's settings during play: who of the heroes is in the story now. A hero whose player went home steps out and waits, unchanged, until the table brings them back. */
const props = defineProps<{ open: boolean; state: CampaignState }>();
const emit = defineEmits<{ close: [] }>();
const api = useApi();
const toast = useToast();
const { confirm } = useConfirm();
const busy = ref<number | null>(null);

const heroes = computed(() => props.state.seats.filter((s) => s.hero));
const inStory = computed(() => heroes.value.filter((s) => !s.away).length);

async function setAway(s: SeatView, away: boolean) {
  const name = s.hero!.name;
  if (away) {
    const ok = await confirm({
      title: `${name} wychodzi z opowieści?`,
      text: `${name} odłączy się od drużyny. Mistrz Gry przestanie prowadzić tę postać, a ona sama poczeka nietknięta, aż wróci.`,
      confirmLabel: 'Wyprowadź',
    });
    if (!ok) return;
  }
  busy.value = s.seatNo;
  try {
    await api.put(`/campaigns/${props.state.id}/seats/${s.seatNo}/away`, { away });
  } catch (e) {
    toast.error((e as Error).message);
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <CommonDetails :open="open" title="Ustawienia stołu" eyebrow="W trakcie gry" @close="emit('close')">
    <p class="mb-4 text-sm text-parchment-dim">Bohater wyprowadzony z opowieści nie bierze udziału w turach ani w walce. Jego postać, poziom i rzeczy zostają, a po powrocie dogania drużynę.</p>
    <ul class="flex flex-col gap-2">
      <li v-for="s in heroes" :key="s.seatNo" class="flex items-center gap-3 rounded-2xl bg-ink-850 px-3 py-2.5">
        <img v-if="s.hero!.portrait" :src="s.hero!.portrait" alt="" class="size-12 rounded-full object-cover object-[50%_15%]" :class="s.away && 'opacity-40 grayscale'" />
        <div class="min-w-0 flex-1">
          <p class="truncate font-medium">{{ s.hero!.name }}</p>
          <p class="text-sm text-parchment-mute">{{ s.away ? 'poza opowieścią' : 'w opowieści' }}<template v-if="s.playerName && s.playerName !== s.hero!.name"> · {{ s.playerName }}</template></p>
        </div>
        <button v-if="s.away" class="btn btn-primary shrink-0" :disabled="busy !== null || state.busy" @click="setAway(s, false)"><LogIn class="mr-2 size-4" /> Przywróć</button>
        <button v-else class="btn btn-ghost shrink-0" :disabled="busy !== null || state.busy || inStory < 2" :title="inStory < 2 ? 'Ktoś musi zostać w opowieści' : undefined" @click="setAway(s, true)"><LogOut class="mr-2 size-4" /> Wyprowadź</button>
      </li>
    </ul>
    <p v-if="state.busy" class="mt-3 text-sm text-parchment-mute">Mistrz Gry właśnie opowiada. Zmiana będzie możliwa, gdy skończy.</p>
  </CommonDetails>
</template>
