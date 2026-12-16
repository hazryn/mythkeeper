<script setup lang="ts">
import type { FinaleView, SeatNo } from '@mythkeeper/engine';
import { BookOpenText, Flag, Maximize, MoonStar, Repeat, Settings, Volume2, VolumeX } from 'lucide-vue-next';

const route = useRoute();
const id = route.params.id as string;
const api = useApi();
const toast = useToast();
const { state, connected, error, on, socket } = useGame(id, 'table');
const audio = useAudioDirector();
// The table is still telling something: voice playing or queued, or a turn under way.
const narrating = computed(() => audio.speaking.value || audio.queueLength.value > 0 || !!state.value?.busy);

// Phones listening hands-free hold their microphones while the table speaks. The room keeps ringing a moment after the last word, hence the tail.
const VOICE_TAIL_MS = 700;
let voiceTail: ReturnType<typeof setTimeout> | undefined;
let toldSpeaking = false;
function tellVoice(speaking: boolean) {
  clearTimeout(voiceTail);
  if (speaking) {
    if (!toldSpeaking) socket.emit('table.voice', { speaking: true });
    toldSpeaking = true;
    return;
  }
  voiceTail = setTimeout(() => {
    toldSpeaking = false;
    socket.emit('table.voice', { speaking: false });
  }, VOICE_TAIL_MS);
}
watch(() => audio.speaking.value || audio.queueLength.value > 0, tellVoice);
socket.on('connect', () => {
  toldSpeaking = false;
  tellVoice(audio.speaking.value || audio.queueLength.value > 0);
});
onBeforeUnmount(() => clearTimeout(voiceTail));
useWakeLock();

const said = shallowRef<{ seatNo: SeatNo; heroName: string; text: string; turnId: string } | null>(null);
const thinking = ref<{ on: boolean; label?: string }>({ on: false });
const activeSeat = ref<SeatNo | null>(null);
let saidTimer: ReturnType<typeof setTimeout> | undefined;
const { confirm } = useConfirm();

// Story beats shown as title cards one after another: a new chapter, a hero's level.
interface Herald {
  key: string;
  eyebrow: string;
  title: string;
  lines: string[];
}
// Moving to another place: the map comes up for a moment and a flame walks the road, then the new place fades in.
const TRAVEL_MS = 5200;
const travel = shallowRef<{ from: string; to: string; key: number } | null>(null);
let travelTimer: ReturnType<typeof setTimeout> | undefined;
// The move is recorded after the GM's turn, often while the TV still reads its last lines: the map waits for the voice, so it never covers the subtitles.
const pendingTravel = shallowRef<{ from: string; to: string } | null>(null);
watch(
  () => state.value?.location?.id,
  (to, from) => {
    const places = state.value?.map?.places ?? [];
    // Only a walk along a known road: waking up in the refuge after a defeat is not a journey across the map.
    const road = places.find((p) => p.id === from)?.exits.includes(to ?? '');
    if (!to || !from || to === from || state.value?.phase !== 'playing' || !road) return;
    pendingTravel.value = { from, to };
  },
);
watchEffect(() => {
  const t = pendingTravel.value;
  if (!t || narrating.value) return;
  pendingTravel.value = null;
  clearTimeout(travelTimer);
  travel.value = { ...t, key: Date.now() };
  travelTimer = setTimeout(() => (travel.value = null), TRAVEL_MS);
});
onBeforeUnmount(() => clearTimeout(travelTimer));

const herald = shallowRef<Herald | null>(null);
const heraldQueue: Herald[] = [];
function showHerald(h: Herald) {
  heraldQueue.push(h);
  if (!herald.value) nextHerald();
}
function nextHerald() {
  herald.value = heraldQueue.shift() ?? null;
  if (!herald.value) return;
  sound('sfx-victory');
  audio.holdFor(4800);
  setTimeout(nextHerald, 5200);
}

const wanted = computed(() => {
  const s = state.value;
  if (!s) return null;
  if (s.phase === 'playing') return s.location?.image ?? s.cover;
  return s.cover;
});
// A redrawn scene arrives as a new picture mid-narration: it crossfades in only once loaded, never through a blank frame.
const background = ref<string | null>(null);
watch(
  wanted,
  (url) => {
    if (!url || !import.meta.client) return void (background.value = url);
    const img = new Image();
    img.onload = () => wanted.value === url && (background.value = url);
    img.onerror = () => wanted.value === url && (background.value = url);
    img.src = url;
  },
  { immediate: true },
);

// The end of the story: the card comes up with the event, before the state catches up, so it is there while the epilogue is read.
const ending = shallowRef<FinaleView | null>(null);
const stayed = ref(false);
const finale = computed(() => state.value?.finale ?? ending.value);
on('campaign.completed', (e) => {
  ending.value = { epilogue: e.epilogue, fates: e.fates };
  stayed.value = false;
  sound('sfx-victory');
});

async function closeStory() {
  const ok = await confirm({
    title: 'Zakończyć opowieść?',
    text: 'Kronikarz napisze epilog i losy bohaterów, a narrator go odczyta. Potem bohaterowie mogą ruszyć w kolejną przygodę w tym świecie.',
    confirmLabel: 'Kończymy opowieść',
  });
  if (!ok) return;
  try {
    await api.post(`/campaigns/${id}/finale`);
  } catch (e) {
    toast.error((e as Error).message);
  }
}

on('narration.segment', (seg) => audio.enqueue(seg));
on('player.said', (e) => {
  said.value = e;
  activeSeat.value = e.seatNo;
  clearTimeout(saidTimer);
  saidTimer = setTimeout(() => (said.value = null), 7000);
});
on('player.unsaid', (e) => {
  if (said.value?.turnId === e.turnId) said.value = null;
});
on('gm.thinking', (e) => (thinking.value = { on: e.thinking, label: e.label }));

function sound(name: string, delay = 0) {
  const base = state.value?.audioBase;
  if (!base) return;
  if (delay) setTimeout(() => audio.sfx(`${base}/${name}.ogg`), delay);
  else audio.sfx(`${base}/${name}.ogg`);
}

// The engine rolls, the narrator tells how it went: the table only hears the dice rattle, never sees a number or a hit before the story says it.
on('dice.rolled', () => sound('sfx-dice'));
on('combat.started', () => sound('sfx-combat'));
on('combat.ended', (e) => {
  if (e.how === 'victory') sound('sfx-victory', 600);
});
on('day.changed', (e) => showHerald({ key: `day-${e.label}`, eyebrow: 'Mija czas', title: e.label, lines: e.feast ? [e.feast] : [] }));
on('chapter.started', (e) => showHerald({ key: `ch-${e.number}`, eyebrow: `Rozdział ${e.number}`, title: e.title.replace(/^[IVXLC]+\.\s*/, ''), lines: e.objective ? [e.objective] : [] }));
on('hero.levelup', (e) =>
  showHerald({
    key: `lv-${e.seatNo}-${e.level}`,
    eyebrow: 'Awans',
    title: `${e.heroName} · poziom ${e.level}`,
    lines: [`+${e.hpGain} do zdrowia, ${e.points} pkt do rozdania na telefonie`, `Za: ${e.reason}`],
  }),
);
const JOURNAL_TITLE = { quest: 'Nowe zadanie', clue: 'Nowy trop w dzienniku', note: 'Nowa notatka', milestone: 'Kamień milowy', chronicle: 'Kronika uzupełniona' } as const;
// A new chapter has its own card on the table (chapter.started); its journal line would only repeat it.
on('journal.added', (j) => j.kind !== 'chapter' && toast.info(j.text, JOURNAL_TITLE[j.kind]));
on('error', (e) => toast.error(e.message));

// Music and ambience follow the phase and the location.
watch(
  () => [state.value?.phase, state.value?.location?.music, state.value?.location?.ambience, state.value?.audioBase] as const,
  ([phase, music, ambience, base]) => {
    if (!base) return;
    if (phase === 'playing' && music) {
      audio.setMusic(`${base}/music-${music}.ogg`);
      audio.setAmbience(ambience && ambience !== 'silence' ? `${base}/amb-${ambience}.ogg` : null);
    } else {
      audio.setMusic(`${base}/music-title.ogg`);
      audio.setAmbience(phase === 'bond' ? `${base}/amb-tavern.ogg` : null);
    }
  },
  { immediate: true },
);

// Once the GM speaks, the spotlight leaves the player who just spoke. The phones show each line when the TV starts reading it.
watch(
  () => audio.current.value,
  (seg) => {
    if (!seg) return;
    activeSeat.value = null;
    socket.emit('table.line', { turnId: seg.turnId, seq: seg.seq });
  },
);

async function recap(auto = false) {
  try {
    await api.post(`/campaigns/${id}/recap${auto ? '?auto=1' : ''}`);
  } catch (e) {
    toast.error((e as Error).message);
  }
}

// Sitting down after a break: once the table has sound, the narrator reminds everyone where the story stopped. Asked once per opening of the table, so a failed recap does not retry in a loop.
let autoRecapAsked = false;
watch(
  () => audio.unlocked.value && !!state.value?.recapDue && !state.value.busy,
  (due) => {
    if (!due || autoRecapAsked) return;
    autoRecapAsked = true;
    void recap(true);
  },
  { immediate: true },
);

const settingsOpen = ref(false);

async function endSession() {
  const ok = await confirm({
    title: 'Kończymy na dziś?',
    text: 'Kronikarz zapisze, co się wydarzyło, a narrator zostawi was z haczykiem na następny raz. Można potem grać dalej.',
    confirmLabel: 'Kończymy',
  });
  if (!ok) return;
  try {
    await api.post(`/campaigns/${id}/session/end`);
  } catch (e) {
    toast.error((e as Error).message);
  }
}

async function replay() {
  try {
    await api.post(`/campaigns/${id}/replay`);
  } catch (e) {
    toast.error((e as Error).message);
  }
}

function fullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen().catch(() => undefined);
}

useHead({ title: () => (state.value ? `${state.value.title} · stół` : 'Stół') });
</script>

<template>
  <div class="relative h-dvh w-screen cursor-default overflow-hidden bg-ink-950 select-none">
    <!-- Scene illustration with slow camera drift; crossfades on location change and when the story redraws the scene. -->
    <Transition enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition duration-[2000ms]" leave-active-class="transition duration-[2000ms] absolute inset-0">
      <div v-if="background" :key="background" class="absolute inset-0 overflow-hidden">
        <img :src="background" alt="" class="size-full animate-kenburns object-cover" :class="state?.phase === 'playing' ? '' : 'opacity-55'" />
      </div>
    </Transition>
    <div class="vignette absolute inset-0" />
    <div class="absolute inset-x-0 bottom-0 h-[52vh] bg-gradient-to-t from-ink-950 via-ink-950/75 to-transparent" />
    <div class="absolute inset-x-0 top-0 h-[22vh] bg-gradient-to-b from-ink-950/80 to-transparent" />

    <template v-if="state">
      <TableLobby v-if="state.phase === 'lobby'" :state="state" />
      <TableCreation v-else-if="state.phase === 'creation'" :state="state" />
      <TableBond v-else-if="state.phase === 'bond'" :state="state" />
      <TableScene v-else :state="state" :segment="audio.current.value" :active-seat="activeSeat" />
    </template>
    <div v-else-if="error" class="absolute inset-0 grid place-items-center text-center">
      <p class="font-serif text-4xl">{{ error }}</p>
    </div>

    <!-- Player utterance, shown at the top until the GM answers; in a fight the foes take the top right, so it moves under the location. -->
    <Transition enter-from-class="opacity-0 -translate-y-3" leave-to-class="opacity-0" enter-active-class="transition duration-400" leave-active-class="transition duration-300">
      <div
        v-if="said && state?.phase !== 'lobby'"
        class="absolute left-[3vw] z-20 max-w-[34vw] rounded-2xl bg-ink-950/70 px-6 py-3 text-left backdrop-blur"
        :class="state?.encounter ? 'top-[22vh]' : 'top-[17vh]'"
      >
        <p class="eyebrow text-[0.75vw]! text-echo!">{{ said.heroName }} mówi</p>
        <p class="mt-1 font-serif text-[1.5vw] leading-snug">{{ said.text }}</p>
      </div>
    </Transition>

    <!-- Subtitles of the voice that is playing right now. -->
    <!-- In the creator each card shows its own question, so the shared subtitles stay hidden there. -->
    <div v-if="state?.phase !== 'creation'" class="pointer-events-none absolute inset-x-0 z-20" :class="state?.phase === 'playing' ? 'bottom-[21vh]' : 'bottom-[4vh]'">
      <TableSubtitles :segment="audio.current.value" :npcs="state?.npcs" />
    </div>

    <!-- GM is thinking: a candle that breathes. -->
    <Transition enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition duration-500" leave-active-class="transition duration-500">
      <div v-if="thinking.on && !audio.current.value" class="absolute bottom-[24vh] left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-full bg-ink-950/60 px-5 py-2.5 backdrop-blur" role="status">
        <img src="/icon.svg" alt="" class="size-7 animate-flicker" />
        <span class="font-serif text-[1.3vw] italic text-parchment-dim">{{ thinking.label ?? 'Mistrz Gry się zastanawia' }}…</span>
      </div>
    </Transition>

    <!-- Hearing the last turn again (someone stepped out): in plain sight while the table is quiet, not only in the hidden controls. -->
    <Transition enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition duration-700" leave-active-class="transition duration-300">
      <button
        v-if="state?.phase === 'playing' && !narrating && !thinking.on && !said && !herald && !travel"
        type="button"
        class="absolute bottom-[3vh] left-1/2 z-20 flex -translate-x-1/2 items-center gap-[0.6vw] rounded-full bg-ink-950/60 px-[1.2vw] py-[0.6vw] text-[1vw] text-parchment-dim opacity-70 backdrop-blur transition hover:text-parchment hover:opacity-100 focus-visible:opacity-100"
        @click="replay"
      >
        <Repeat class="size-[1.1vw]" aria-hidden="true" />
        Powtórz ostatnią turę
      </button>
    </Transition>

    <!-- Travel: the map shows the road from the old place to the new one. -->
    <Transition enter-from-class="opacity-0 scale-[0.98]" leave-to-class="opacity-0" enter-active-class="transition duration-700" leave-active-class="transition duration-1000">
      <div v-if="travel && state?.map" :key="travel.key" class="absolute inset-0 z-30 grid place-items-center bg-ink-950/70 backdrop-blur-[4px]" role="status" :aria-label="`Droga do: ${state.location?.name ?? ''}`">
        <div class="w-[min(62vw,104vh)]">
          <CommonMap :map="state!.map!" :travel="travel" large />
        </div>
      </div>
    </Transition>

    <!-- The end of the story: epilogue, fates, and the way on. -->
    <Transition enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition duration-1000" leave-active-class="transition duration-500">
      <TableFinale v-if="state?.phase === 'playing' && finale && !stayed && !state.lingering" :state="state" :finale="finale" :narrating="narrating" @stay="stayed = true" />
    </Transition>

    <!-- Title card: a new chapter or a hero's level. -->
    <Transition enter-from-class="opacity-0 scale-[0.98]" leave-to-class="opacity-0" enter-active-class="transition duration-700" leave-active-class="transition duration-700">
      <div v-if="herald" :key="herald.key" class="absolute inset-0 z-30 grid place-items-center bg-ink-950/75 backdrop-blur-[4px]" role="status">
        <TableHerald :eyebrow="herald.eyebrow" :title="herald.title" :lines="herald.lines" />
      </div>
    </Transition>

    <TableSoundGate v-if="!audio.unlocked.value" @unlock="audio.unlock()" />

    <nav class="group absolute bottom-3 right-3 z-40 flex gap-2 opacity-0 transition hover:opacity-100 focus-within:opacity-100" aria-label="Sterowanie stołem">
      <button class="btn btn-ghost size-12 px-0!" :aria-label="audio.muted.value ? 'Włącz dźwięk' : 'Wycisz'" @click="audio.muted.value = !audio.muted.value">
        <VolumeX v-if="audio.muted.value" class="size-5" /><Volume2 v-else class="size-5" />
      </button>
      <button class="btn btn-ghost size-12 px-0!" aria-label="Powtórz ostatnią narrację" title="Powtórz ostatnią narrację" @click="replay"><Repeat class="size-5" /></button>
      <template v-if="state?.phase === 'playing'">
        <button class="btn btn-ghost size-12 px-0!" aria-label="Poprzednio w opowieści" title="Poprzednio w opowieści" :disabled="state.busy" @click="recap()"><BookOpenText class="size-5" /></button>
        <button class="btn btn-ghost size-12 px-0!" aria-label="Kończymy na dziś" title="Kończymy na dziś" :disabled="state.busy" @click="endSession"><MoonStar class="size-5" /></button>
        <button class="btn btn-ghost size-12 px-0!" aria-label="Ustawienia stołu" title="Ustawienia stołu" @click="settingsOpen = true"><Settings class="size-5" /></button>
        <button v-if="state.lastChapter" class="btn btn-ghost size-12 px-0!" aria-label="Zakończ opowieść" :title="state.encounter ? 'Najpierw skończcie walkę' : 'Zakończ opowieść'" :disabled="state.busy || !!state.encounter" @click="closeStory"><Flag class="size-5" /></button>
      </template>
      <button class="btn btn-ghost size-12 px-0!" aria-label="Pełny ekran" @click="fullscreen"><Maximize class="size-5" /></button>
    </nav>
    <TableSettings v-if="state" :open="settingsOpen" :state="state" @close="settingsOpen = false" />
    <div v-if="!connected && state" class="absolute left-3 top-3 z-40 rounded-full bg-blood/80 px-3 py-1 text-sm">Łączenie ze stołem…</div>
  </div>
</template>
