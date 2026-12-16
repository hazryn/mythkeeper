<script setup lang="ts">
import type { CampaignState, NarrationSegmentEvent, SeatNo } from '@mythkeeper/engine';
import { BookOpen, Feather, LoaderCircle, MapPin, Swords } from 'lucide-vue-next';

const props = defineProps<{ state: CampaignState; segment: NarrationSegmentEvent | null; activeSeat: SeatNo | null }>();
// Those who travel with the heroes stand by them at the bottom; the top shows the people of the place.
const companions = computed(() => props.state.npcs.filter((n) => (props.state.companions ?? []).includes(n.id)));
const present = computed(() => props.state.npcs.filter((n) => props.state.npcsPresent.includes(n.id) && !(props.state.companions ?? []).includes(n.id)));
const heroes = computed(() => props.state.seats.filter((s) => s.hero && !s.away));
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
        <p v-if="state.location" class="text-[0.95vw] text-parchment-dim text-shadow-strong"><template v-if="state.date">{{ state.date.label }} · </template><template v-if="state.clock">{{ state.clock }} · </template>{{ state.location.timeOfDay }}<template v-if="state.location.weather">, {{ state.location.weather }}</template></p>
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
      <div v-else-if="present.length || state.location?.imagePending" class="flex items-center gap-[0.8vw]">
      <!-- The place's picture is being drawn anew (what just happened in it): it swaps in by itself when ready. -->
      <Transition enter-from-class="opacity-0 translate-x-2" leave-to-class="opacity-0" enter-active-class="transition duration-500" leave-active-class="transition duration-500">
        <div v-if="state.location?.imagePending" class="flex items-center gap-[0.5vw] rounded-full bg-ink-950/75 px-[0.9vw] py-[0.6vh] shadow-lg shadow-black/50 ring-1 ring-parchment/15 backdrop-blur-sm" role="status">
          <LoaderCircle class="size-[1.3vw] animate-spin text-ember" aria-hidden="true" />
          <span class="text-[0.85vw] text-parchment-dim">Maluję scenę…</span>
        </div>
      </Transition>
      <aside v-if="present.length" aria-label="Postacie w scenie">
        <TransitionGroup tag="div" class="flex items-stretch overflow-hidden rounded-xl border-2 border-parchment/20 bg-ink-950/85 shadow-xl shadow-black/70 backdrop-blur-sm" enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition duration-500" leave-active-class="transition duration-300">
          <figure
            v-for="(n, i) in present"
            :key="n.id"
            class="relative flex flex-col transition duration-300"
            :style="i ? { boxShadow: 'inset 3px 0 0 rgb(0 0 0 / 0.75)' } : undefined"
            :class="[present.length > 5 ? 'w-[6.4vw]' : 'w-[7.2vw]', segment?.speaker === n.id ? 'bg-ember/10' : '']"
          >
            <div class="relative aspect-square overflow-hidden bg-ink-900">
              <img v-if="n.portrait" :src="n.portrait" :alt="n.name" class="size-full object-cover object-[50%_15%] transition duration-300" :class="segment?.speaker === n.id ? 'scale-105' : 'grayscale-[35%]'" />
              <!-- A newcomer's portrait, or one the story changed, is being painted. -->
              <div v-if="n.portraitPending" class="absolute inset-0 grid place-items-center bg-ink-950/50" role="status" aria-label="Maluję portret">
                <LoaderCircle class="size-[2.4vw] animate-spin text-ember" aria-hidden="true" />
              </div>
            </div>
            <span v-if="i" class="pointer-events-none absolute inset-y-0 left-[3px] z-10 w-px bg-linear-to-b from-ember/0 via-ember/55 to-ember/0" aria-hidden="true" />
            <span class="absolute inset-x-0 top-0 h-[0.25vw] transition duration-300" :class="segment?.speaker === n.id ? 'bg-ember' : 'bg-transparent'" />
            <figcaption class="flex flex-1 flex-col justify-center border-t border-parchment/15 px-[0.4vw] py-[0.4vw] text-center leading-tight" :class="segment?.speaker === n.id ? 'text-ember' : 'text-parchment'">
              <template v-if="n.nameLines[1]">
                <span class="block truncate text-[0.85vw] font-medium">{{ n.nameLines[0] }}</span>
                <span class="block h-[1.1vw] truncate text-[0.78vw] opacity-80">{{ n.nameLines[1] }}</span>
              </template>
              <!-- A stranger's label ("Chłopak w kożuchu") may take both lines. The clamp sits on an inner span: a flex box drops the -webkit-box display line-clamp needs, and a third line would spill up over the portrait. -->
              <span v-else class="flex h-[2.25vw] items-center justify-center overflow-hidden text-[0.85vw] font-medium leading-[1.1vw]"><span class="line-clamp-2">{{ n.nameLines[0] }}</span></span>
              <span class="mt-[0.1vw] block h-[1.05vw] truncate text-[0.72vw] text-parchment-mute">{{ captionOf(n) }}</span>
            </figcaption>
          </figure>
        </TransitionGroup>
      </aside>
      </div>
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
      <!-- Who walks with the heroes: smaller than a hero, in the middle, lit while they speak. -->
      <TransitionGroup v-if="companions.length" tag="aside" aria-label="Towarzysze drogi" class="absolute bottom-0 left-1/2 flex -translate-x-1/2 items-end gap-[1.2vw]" enter-from-class="opacity-0 translate-y-2" leave-to-class="opacity-0" enter-active-class="transition duration-700" leave-active-class="transition duration-500">
        <figure v-for="n in companions" :key="n.id" class="flex flex-col items-center gap-[0.5vh] transition duration-300" :class="segment?.speaker === n.id ? 'scale-105' : 'opacity-90'">
          <div class="relative size-[5.2vw] overflow-hidden rounded-2xl border-2 bg-ink-800 shadow-xl shadow-black" :class="segment?.speaker === n.id ? 'border-ember' : 'border-parchment/25'">
            <img v-if="n.portrait" :src="n.portrait" :alt="n.name" class="size-full object-cover object-[50%_15%]" />
            <div v-else class="grid size-full place-items-center font-serif text-[2vw] text-parchment-mute">{{ n.name[0] }}</div>
            <div v-if="n.portraitPending" class="absolute inset-0 grid place-items-center bg-ink-950/50" role="status" aria-label="Maluję portret">
              <LoaderCircle class="size-[1.8vw] animate-spin text-ember" aria-hidden="true" />
            </div>
          </div>
          <figcaption class="max-w-[9vw] truncate text-center font-serif text-[1vw] font-semibold leading-tight text-shadow-strong" :class="segment?.speaker === n.id ? 'text-ember' : 'text-parchment'">{{ n.nameLines[0] }}</figcaption>
        </figure>
      </TransitionGroup>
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
