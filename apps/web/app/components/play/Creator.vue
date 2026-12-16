<script setup lang="ts">
import type { CreatorView, HeroView, Ruleset } from '@mythkeeper/engine';
import { Check, Sparkles } from 'lucide-vue-next';

const props = defineProps<{ creator: CreatorView | null; hero: HeroView | null; ruleset: Ruleset | null; busy: boolean; sending: boolean; otherWaiting: boolean }>();
const emit = defineEmits<{ option: [id: string]; audio: [blob: Blob]; text: [t: string]; reroll: [] }>();

const QUESTION: Record<string, string> = {
  concept: 'Kim jest twój bohater?',
  archetype: 'Jaką ścieżkę wybierasz?',
  ancestry: 'Z jakiego ludu pochodzisz?',
  strength: 'W czym jesteś naprawdę dobry?',
  details: 'Jak wyglądasz i czego się boisz?',
  confirm: 'Czy tak ma zostać?',
  forging: 'Wykuwam twojego bohatera…',
};
/** Paths and peoples come as picture tiles when they have pictures; anything else as a list. */
const visual = computed(() => (props.creator?.stage === 'archetype' || props.creator?.stage === 'ancestry') && props.creator.options.some((o) => o.art));
const options = computed(() => props.creator?.options.filter((o) => o.id !== 'surprise') ?? []);
const surprise = computed(() => props.creator?.options.some((o) => o.id === 'surprise'));
/** The hero is made but its player may still change it by voice before the story starts. */
const polishing = computed(() => props.creator?.stage === 'done' && !props.creator.ready);
const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);
</script>

<template>
  <div class="flex min-h-full flex-col">
    <template v-if="hero && creator?.stage === 'done'">
      <div class="relative -mx-5 -mt-4 aspect-[4/5] overflow-hidden">
        <img v-if="hero.portrait" :src="hero.portrait" :alt="hero.name" class="size-full object-cover object-[50%_15%]" />
        <div v-else class="grid size-full place-items-center bg-ink-850"><span class="animate-pulse font-serif text-xl italic text-ember">Malarz kończy portret…</span></div>
        <div class="absolute inset-0 bg-gradient-to-t from-ink-950 via-transparent to-transparent" />
        <div class="absolute inset-x-5 bottom-4">
          <p class="eyebrow text-ember!">{{ hero.ancestryName }} · {{ hero.archetypeName }}</p>
          <h2 class="font-serif text-5xl font-semibold leading-none">{{ hero.name }}</h2>
        </div>
      </div>
      <p class="mt-4 font-serif text-xl italic leading-snug">{{ creator.say }}</p>
      <p class="mt-3 text-parchment-dim">{{ hero.profile.backstory }}</p>
      <p v-if="hero.profile.appearance" class="mt-2 text-sm"><span class="text-parchment-mute">Wygląd:</span> {{ hero.profile.appearance }}</p>
      <ul class="mt-3 flex flex-wrap gap-1.5">
        <li v-for="a in ruleset?.attributes ?? []" :key="a.key" class="inline-flex items-center gap-1 rounded-full bg-ink-850 px-2.5 py-1 text-xs tabular-nums" :class="hero.sheet.attributes[a.key] > 0 ? 'text-ember' : 'text-parchment-mute'"><component :is="ATTRIBUTE_ICONS[a.key]" v-if="ATTRIBUTE_ICONS[a.key]" class="size-3.5" aria-hidden="true" />{{ a.name }} {{ sign(hero.sheet.attributes[a.key]) }}</li>
      </ul>
      <button v-if="!hero.portraitPending" class="btn btn-ghost mt-4 self-start" @click="emit('reroll')">Namaluj portret jeszcze raz</button>
      <template v-if="polishing">
        <p class="mt-6 text-sm text-parchment-dim">Chcesz coś zmienić? Powiedz, na przykład: „niech ma czarne włosy i bliznę”, „był kiedyś flisakiem”, „niech będzie zręczniejszy”. Zmiana wyglądu maluje portret od nowa.</p>
        <div class="sticky bottom-0 -mx-5 mt-auto flex flex-col gap-3 bg-gradient-to-t from-ink-950 via-ink-950 to-transparent px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-8">
          <PlayTalkButton compact :busy="sending || busy" hint="" @audio="emit('audio', $event)" @text="emit('text', $event)" />
          <button class="btn btn-primary w-full" :disabled="sending || busy" @click="emit('option', 'ready')"><Check class="mr-2 size-5" /> Gotowe, tak zostaje</button>
        </div>
      </template>
      <p v-else-if="otherWaiting" class="mt-6 rounded-2xl bg-ink-800 p-4 text-center text-parchment-dim">Czekamy, aż drugi bohater będzie gotowy.</p>
    </template>

    <template v-else-if="creator">
      <p class="eyebrow">Tworzenie bohatera</p>
      <h2 class="mt-1 font-serif text-3xl font-semibold leading-tight">{{ QUESTION[creator.stage] ?? '' }}</h2>
      <p v-if="creator.say" class="mt-3 font-serif text-lg italic leading-snug text-parchment-dim">„{{ creator.say }}”</p>

      <div v-if="visual" class="mt-5 grid grid-cols-2 gap-3">
        <button v-for="o in options" :key="o.id" class="group relative aspect-[4/5] overflow-hidden rounded-2xl border border-parchment/12 text-left transition active:scale-[0.98] disabled:opacity-50" :disabled="sending || busy" @click="emit('option', o.id)">
          <img v-if="o.art" :src="o.art" :alt="''" class="absolute inset-0 size-full object-cover transition duration-500 group-hover:scale-105" loading="lazy" />
          <div class="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/40 to-transparent" />
          <div class="absolute inset-x-3 bottom-3">
            <p class="font-serif text-xl font-semibold leading-tight">{{ o.label }}</p>
            <p class="mt-0.5 line-clamp-3 text-xs leading-snug text-parchment-dim">{{ o.hint }}</p>
          </div>
        </button>
      </div>
      <div v-else-if="options.length" class="mt-5 flex flex-col gap-2">
        <button v-for="o in options" :key="o.id" class="chip w-full justify-start gap-3! rounded-2xl! py-3!" :disabled="sending || busy" @click="emit('option', o.id)">
          <component :is="ATTRIBUTE_ICONS[o.id]" v-if="creator.stage === 'strength' && ATTRIBUTE_ICONS[o.id]" class="size-6 shrink-0 text-ember" aria-hidden="true" />
          <span>
            <span class="block font-medium">{{ o.label }}</span>
            <span v-if="o.hint" class="mt-0.5 block text-sm text-parchment-mute">{{ o.hint }}</span>
          </span>
        </button>
      </div>
      <button v-if="surprise" class="chip mt-3 self-start border-echo/40! text-echo" :disabled="sending || busy" @click="emit('option', 'surprise')"><Sparkles class="mr-2 size-4" /> Zaskocz mnie</button>

      <div class="sticky bottom-0 -mx-5 mt-auto bg-gradient-to-t from-ink-950 via-ink-950 to-transparent px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-8">
        <PlayTalkButton :compact="visual" :busy="sending || busy" :disabled="creator.stage === 'forging'" hint="" @audio="emit('audio', $event)" @text="emit('text', $event)" />
      </div>
    </template>
    <div v-else class="grid flex-1 place-items-center text-center text-parchment-dim">
      <p class="font-serif text-2xl italic">Mistrz Gry zaraz się do ciebie zwróci…</p>
    </div>
  </div>
</template>
