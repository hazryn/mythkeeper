<script setup lang="ts">
import type { CampaignState, CreatorStage, SeatView } from '@mythkeeper/engine';
import { LoaderCircle } from 'lucide-vue-next';

const props = defineProps<{ state: CampaignState }>();
const ruleset = useRuleset(toRef(() => props.state.rulesetId));
const seats = computed(() => props.state.seats.filter((s) => s.playerName));
const tick = ref(0);
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => (timer = setInterval(() => tick.value++, 3500)));
onBeforeUnmount(() => clearInterval(timer));
function teaser(offset: number) {
  const arts = ruleset.value?.archetypes.map((a) => a.art).filter(Boolean) ?? [];
  return arts.length ? arts[(tick.value + offset * 3) % arts.length] : null;
}
const STAGES: CreatorStage[] = ['concept', 'archetype', 'ancestry', 'strength', 'details', 'confirm', 'done'];

function stageIndex(s: SeatView) {
  return STAGES.indexOf(s.creator?.stage === 'forging' ? 'confirm' : (s.creator?.stage ?? 'concept'));
}
/** What the painter is doing for this seat right now, if anything: the TV shows a spinner instead of an empty frame. */
function working(s: SeatView): string | null {
  if (s.creator?.stage === 'forging') return 'Wykuwam bohatera…';
  if (s.hero && !s.hero.portrait && (s.hero.portraitPending || s.creator?.stage === 'done')) return 'Maluję portret…';
  if (s.hero?.portraitPending) return 'Maluję nowy portret…';
  return null;
}
function archetype(s: SeatView) {
  return ruleset.value?.archetypes.find((a) => a.id === (s.hero?.archetype ?? s.creator?.draft.archetype));
}
function facts(s: SeatView) {
  const d = s.creator?.draft;
  const r = ruleset.value;
  if (!d || !r) return [];
  return [
    d.ancestry && { label: 'Lud', value: r.ancestries.find((a) => a.id === d.ancestry)?.name },
    d.strength && { label: 'Mocna strona', value: r.attributes.find((a) => a.key === d.strength)?.name },
    d.appearance && { label: 'Wygląd', value: d.appearance },
    d.fear && { label: 'Lęk', value: d.fear },
  ].filter(Boolean) as { label: string; value: string }[];
}
</script>

<template>
  <div class="absolute inset-0 flex flex-col px-[4vw] pb-[13vw] pt-[4vh]">
    <header class="text-center">
      <p class="eyebrow text-[0.9vw]! text-ember!">Rozdział zerowy</p>
      <h2 class="font-serif text-[3.2vw] font-semibold text-shadow-strong">Kim jesteście?</h2>
    </header>
    <div class="mt-[3vh] grid flex-1 gap-[3vw]" :class="seats.length > 1 ? 'grid-cols-2' : 'mx-auto w-[48vw] grid-cols-1'">
      <article v-for="s in seats" :key="s.seatNo" class="panel grain relative flex overflow-hidden rounded-[2rem]">
        <div class="relative w-[42%] shrink-0 overflow-hidden bg-ink-850">
          <Transition mode="out-in" enter-from-class="opacity-0 scale-105" enter-active-class="transition duration-700" leave-to-class="opacity-0" leave-active-class="transition duration-300">
            <img v-if="s.hero?.portrait" :key="s.hero.portrait" :src="s.hero.portrait" :alt="s.hero.name" class="absolute inset-0 size-full object-cover object-[50%_15%]" />
            <img v-else-if="archetype(s)?.art" :key="archetype(s)!.art" :src="archetype(s)!.art" :alt="archetype(s)!.name" class="absolute inset-0 size-full object-cover opacity-80" />
            <img v-else-if="teaser(s.seatNo)" :key="teaser(s.seatNo)!" :src="teaser(s.seatNo)!" alt="" class="absolute inset-0 size-full object-cover opacity-30 blur-[2px] grayscale" />
          </Transition>
          <div class="absolute inset-0 bg-gradient-to-r from-transparent to-ink-900/90" />
          <span v-if="!s.hero?.portrait && !archetype(s) && !working(s)" class="absolute inset-0 grid place-items-center font-serif text-[8vw] text-parchment/25" aria-hidden="true">?</span>
          <Transition enter-from-class="opacity-0" enter-active-class="transition duration-500" leave-to-class="opacity-0" leave-active-class="transition duration-700">
            <div v-if="working(s)" class="absolute inset-0 flex flex-col items-center justify-center gap-[1vw]" :class="s.hero?.portrait ? 'bg-ink-950/45' : 'bg-ink-950/60 backdrop-blur-[2px]'" role="status">
              <LoaderCircle class="size-[4vw] animate-spin text-ember" aria-hidden="true" />
              <span class="font-serif text-[1.3vw] italic text-parchment text-shadow-strong">{{ working(s) }}</span>
            </div>
          </Transition>
        </div>
        <div class="relative flex min-w-0 flex-1 flex-col p-[1.6vw]">
          <p class="eyebrow text-[0.75vw]!">Miejsce {{ s.seatNo }}</p>
          <h3 class="mt-1 truncate font-serif text-[2.8vw] font-semibold leading-tight">{{ s.hero?.name ?? s.creator?.draft.name ?? s.playerName ?? 'Bez imienia' }}</h3>
          <p v-if="archetype(s)" class="font-serif text-[1.5vw] italic text-ember">{{ archetype(s)!.name }}</p>
          <p v-if="s.creator?.draft.concept" class="mt-2 text-[1.05vw] leading-snug text-parchment-dim">{{ s.creator.draft.concept }}</p>
          <dl class="mt-3 space-y-1.5">
            <TransitionGroup enter-from-class="opacity-0 translate-x-2" enter-active-class="transition duration-500">
              <div v-for="f in facts(s)" :key="f.label" class="flex gap-2 text-[1vw]">
                <dt class="shrink-0 text-parchment-mute">{{ f.label }}:</dt>
                <dd class="truncate">{{ f.value }}</dd>
              </div>
            </TransitionGroup>
          </dl>
          <div class="mt-auto">
            <p v-if="s.creator?.say" class="line-clamp-6 font-serif text-[1.35vw] italic leading-snug text-parchment">„{{ s.creator.say }}”</p>
            <div class="mt-4 flex gap-1.5" aria-label="Postęp tworzenia">
              <span v-for="(st, i) in STAGES" :key="st" class="h-1.5 flex-1 rounded-full transition-colors duration-500" :class="i <= stageIndex(s) ? 'bg-ember' : 'bg-parchment/12'" />
            </div>
          </div>
        </div>
      </article>
    </div>
  </div>
</template>
