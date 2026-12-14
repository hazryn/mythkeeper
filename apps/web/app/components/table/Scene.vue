<script setup lang="ts">
import type { CampaignState, NarrationSegmentEvent, SeatNo } from '@mythkeeper/engine';
import { BookOpen, Feather, MapPin, Swords } from 'lucide-vue-next';

const props = defineProps<{ state: CampaignState; segment: NarrationSegmentEvent | null; activeSeat: SeatNo | null }>();
const present = computed(() => props.state.npcs.filter((n) => props.state.npcsPresent.includes(n.id)));
const heroes = computed(() => props.state.seats.filter((s) => s.hero));
// A player who sat down at a story under way makes a hero on the phone; the table keeps their place.
const arriving = computed(() => props.state.seats.find((s) => s.playerName && !s.hero) ?? null);
// A free seat keeps its code on the table, small, so a second player can sit down in the middle of the story.
const freeSeat = computed(() => (props.state.finale ? null : (props.state.seats.find((s) => !s.playerName) ?? null)));
const qrSize = ref(140);
onMounted(() => (qrSize.value = Math.round(Math.min(160, window.innerWidth * 0.075))));
// A new chapter has its own herald card; its journal line is a heading, not news.
const lastJournal = computed(() => props.state.journal.findLast((j) => j.kind !== 'chapter') ?? null);
const encounter = computed(() => props.state.encounter);
/** Heroes who still have to act this round; the foes strike after them. */
const waiting = computed(() => {
  const e = encounter.value;
  if (!e) return [];
  return heroes.value.filter((s) => s.hero!.sheet.hp > 0 && !e.acted.includes(s.seatNo)).map((s) => s.hero!.name);
});

/** The one-word role under the name, unless the name already says it ("Handlarz relikwii" over "Handlarz"). */
function captionOf(n: { caption: string; nameLines: [string, string | null] | string[] }): string {
  const caption = n.caption?.trim();
  if (!caption) return '';
  const words = n.nameLines.join(' ').toLowerCase().split(/\s+/);
  const stem = caption.toLowerCase().slice(0, 5);
  return words.some((w) => w.startsWith(stem)) ? '' : caption;
}
</script>

<template>
  <div class="absolute inset-0">
    <header class="absolute left-[3vw] top-[3.5vh] z-10 flex items-center gap-4">
      <div>
        <p v-if="state.chapter" class="eyebrow text-[0.8vw]! text-ember!">{{ state.chapter.title }}</p>
        <p v-if="state.location" class="mt-1 flex items-center gap-2 font-serif text-[1.9vw] font-semibold text-shadow-strong"><MapPin class="size-[1.3vw] text-ember" />{{ state.location.name }}</p>
        <p v-if="state.location" class="text-[0.95vw] text-parchment-dim text-shadow-strong">{{ state.location.timeOfDay }}<template v-if="state.location.weather">, {{ state.location.weather }}</template></p>
        <!-- What the heroes left here: the newest mark, so the place reads as changed by them. -->
        <p v-if="state.location?.changes.length" class="mt-1 max-w-[26vw] font-serif text-[0.95vw] italic leading-snug text-ember-bright/85 text-shadow-strong">{{ state.location.changes.at(-1) }}</p>
        <TableGoals v-if="!encounter" :goals="state.goals ?? []" />
        <Transition enter-from-class="opacity-0 -translate-x-2" enter-active-class="transition duration-500" leave-to-class="opacity-0" leave-active-class="transition duration-300">
          <div v-if="encounter" class="mt-3 inline-flex items-center gap-3 rounded-full bg-blood/25 px-4 py-1.5 ring-1 ring-blood/60 backdrop-blur-sm">
            <Swords class="size-[1.1vw] text-blood" />
            <span class="text-[1vw] font-semibold uppercase tracking-[0.2em]">Walka · runda {{ encounter.round }}</span>
            <span v-if="waiting.length" class="text-[0.95vw] text-parchment-dim">czeka na: {{ waiting.join(', ') }}</span>
          </div>
        </Transition>
      </div>
    </header>

    <div class="absolute right-[3vw] top-[3.5vh] z-10 flex flex-col items-end gap-[1.6vh]">
      <TableEncounter v-if="encounter" :encounter="encounter" />
      <aside v-else-if="present.length" aria-label="Postacie w scenie">
        <TransitionGroup tag="div" class="flex items-stretch overflow-hidden rounded-xl border-2 border-parchment/20 bg-ink-950/85 shadow-xl shadow-black/70 backdrop-blur-sm" enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition duration-500" leave-active-class="transition duration-300">
          <figure
            v-for="(n, i) in present"
            :key="n.id"
            class="relative flex flex-col transition duration-300"
            :style="i ? { boxShadow: 'inset 3px 0 0 rgb(0 0 0 / 0.75)' } : undefined"
            :class="[present.length > 5 ? 'w-[6.4vw]' : 'w-[7.2vw]', segment?.speaker === n.id ? 'bg-ember/10' : '']"
          >
            <div class="aspect-square overflow-hidden bg-ink-900">
              <img v-if="n.portrait" :src="n.portrait" :alt="n.name" class="size-full object-cover transition duration-300" :class="segment?.speaker === n.id ? 'scale-105' : 'grayscale-[35%]'" />
            </div>
            <span v-if="i" class="pointer-events-none absolute inset-y-0 left-[3px] z-10 w-px bg-linear-to-b from-ember/0 via-ember/55 to-ember/0" aria-hidden="true" />
            <span class="absolute inset-x-0 top-0 h-[0.25vw] transition duration-300" :class="segment?.speaker === n.id ? 'bg-ember' : 'bg-transparent'" />
            <figcaption class="flex flex-1 flex-col justify-center border-t border-parchment/15 px-[0.4vw] py-[0.4vw] text-center leading-tight" :class="segment?.speaker === n.id ? 'text-ember' : 'text-parchment'">
              <template v-if="n.nameLines[1]">
                <span class="block truncate text-[0.85vw] font-medium">{{ n.nameLines[0] }}</span>
                <span class="block h-[1.1vw] truncate text-[0.78vw] opacity-80">{{ n.nameLines[1] }}</span>
              </template>
              <!-- A stranger's label ("Chłopak w kożuchu") may take both lines. -->
              <span v-else class="line-clamp-2 flex h-[2.25vw] items-center justify-center text-[0.85vw] font-medium leading-[1.1vw]">{{ n.nameLines[0] }}</span>
              <span class="mt-[0.1vw] block h-[1.05vw] truncate text-[0.72vw] text-parchment-mute">{{ captionOf(n) }}</span>
            </figcaption>
          </figure>
        </TransitionGroup>
      </aside>
      <Transition enter-from-class="opacity-0 translate-x-3" leave-to-class="opacity-0" enter-active-class="transition duration-700" leave-active-class="transition duration-500">
        <div v-if="lastJournal && !encounter" :key="lastJournal.id" class="flex max-w-[24vw] items-start gap-2 rounded-2xl bg-ink-950/55 px-4 py-3 backdrop-blur-sm">
          <BookOpen class="mt-0.5 size-[1.1vw] shrink-0 text-ember" />
          <p class="text-[0.95vw] leading-snug text-parchment-dim">{{ lastJournal.text }}</p>
        </div>
      </Transition>
    </div>

    <div class="absolute inset-x-[3vw] bottom-[4vh] z-10 flex items-end justify-between gap-[2vw]">
      <TableHeroCard v-if="heroes[0]" :hero="heroes[0].hero!" :player-name="heroes[0].playerName" side="left" :active="activeSeat === heroes[0].seatNo" />
      <div v-else />
      <TableHeroCard v-if="heroes[1]" :hero="heroes[1].hero!" :player-name="heroes[1].playerName" side="right" :active="activeSeat === heroes[1].seatNo" />
      <div v-else-if="arriving" class="flex flex-row-reverse items-end gap-4 text-right">
        <div class="grid size-[8.5vw] max-h-44 max-w-44 shrink-0 place-items-center rounded-3xl border-2 border-dashed border-ember/40 bg-ink-900/60">
          <Feather class="size-[2.6vw] animate-pulse text-ember" />
        </div>
        <div class="pb-2">
          <p class="eyebrow text-[0.75vw]! text-ember!">Dosiada się</p>
          <p class="font-serif text-[1.9vw] font-semibold leading-tight">{{ arriving.playerName }}</p>
          <p class="text-[0.95vw] text-parchment-dim">tworzy bohatera na telefonie</p>
        </div>
      </div>
      <div v-else-if="freeSeat" class="flex flex-row-reverse items-end gap-4 text-right opacity-80">
        <div class="shrink-0 rounded-2xl bg-ink-950/70 p-2 backdrop-blur-sm">
          <CommonQr :value="`${state.publicOrigin}/play/${state.id}/${freeSeat.seatNo}`" :size="qrSize" />
        </div>
        <div class="pb-2">
          <p class="eyebrow text-[0.75vw]! text-ember!">Wolne miejsce</p>
          <p class="font-serif text-[1.4vw] font-semibold leading-tight">Dosiądź się</p>
          <p class="max-w-[12vw] text-[0.85vw] leading-snug text-parchment-dim">zeskanuj telefonem, stwórz bohatera i wejdź do opowieści</p>
        </div>
      </div>
    </div>
  </div>
</template>
