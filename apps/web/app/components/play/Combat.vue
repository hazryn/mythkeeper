<script setup lang="ts">
import type { EncounterView, HeroView, SeatView } from '@mythkeeper/engine';
import { Footprints, HeartPulse, Sparkles, Swords } from 'lucide-vue-next';

const props = defineProps<{ encounter: EncounterView; hero: HeroView; seats: SeatView[]; disabled?: boolean }>();
const emit = defineEmits<{ act: [text: string] }>();
const world = useWorld();

const foes = computed(() => props.encounter.foes.filter((f) => !f.down && !f.gone));
const target = ref<string | null>(null);
const chosen = computed(() => foes.value.find((f) => f.uid === target.value) ?? foes.value[0] ?? null);
const down = computed(() => props.hero.sheet.hp <= 0);
const acted = computed(() => props.encounter.acted.includes(props.hero.seatNo));
const companion = computed(() => props.seats.find((s) => s.seatNo !== props.hero.seatNo && s.hero)?.hero ?? null);
const hurt = (h: HeroView | null) => !!h && h.sheet.hp < h.sheet.hpMax;
// Only when there is someone to heal: a full-health "heal" would waste a use for nothing.
const canHeal = computed(() => ((props.hero.healerUses ?? 0) > 0 || props.hero.potions > 0) && (hurt(props.hero) || hurt(companion.value)));
const healWho = computed(() => {
  const c = companion.value;
  if (c && hurt(c) && (c.sheet.hp <= 0 || !hurt(props.hero) || c.sheet.hp / c.sheet.hpMax < props.hero.sheet.hp / props.hero.sheet.hpMax)) return c;
  return null;
});

watch(foes, (list) => {
  if (target.value && !list.some((f) => f.uid === target.value)) target.value = null;
});

function attack(weapon: string) {
  if (!chosen.value) return;
  emit('act', `Atakuję ${chosen.value.name}, bronią: ${weapon}`);
}
function cast() {
  if (!chosen.value) return;
  emit('act', `${world.value.terms.cast.me} ${world.value.terms.spell} bojowy na ${chosen.value.name}`);
}
function heal() {
  const who = healWho.value;
  const how = (props.hero.healerUses ?? 0) > 0 ? world.value.terms.healerInstr : world.value.terms.potionInstr;
  emit('act', who ? `Leczę ${who.name} ${how}` : `Leczę się ${how}`);
}
</script>

<template>
  <section class="rounded-3xl border border-blood/40 bg-ink-900/95 p-4 shadow-xl shadow-black/50" aria-label="Walka">
    <div class="flex items-center justify-between gap-3">
      <p class="eyebrow flex items-center gap-1.5 text-blood!"><Swords class="size-3.5" /> Walka · runda {{ encounter.round }}</p>
      <p class="text-xs text-parchment-mute">
        <template v-if="down">jesteś na krawędzi</template>
        <template v-else-if="acted">twój ruch za tobą</template>
        <template v-else>twój ruch</template>
      </p>
    </div>

    <p v-if="down" class="mt-3 rounded-2xl bg-blood/15 p-3 text-sm leading-snug">Leżysz bez sił. Możesz tylko szepnąć kilka słów. Ktoś musi cię podnieść {{ world.terms.potionInstr }} albo opatrunkiem.</p>

    <template v-else>
      <div v-if="foes.length > 1" class="mt-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]" role="radiogroup" aria-label="Cel">
        <button
          v-for="f in foes"
          :key="f.uid"
          role="radio"
          :aria-checked="chosen?.uid === f.uid"
          class="flex min-h-11 shrink-0 items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm transition-colors"
          :class="chosen?.uid === f.uid ? 'border-blood bg-blood/20 text-parchment' : 'border-parchment/12 text-parchment-dim'"
          @click="target = f.uid"
        >
          <img v-if="f.portrait" :src="f.portrait" alt="" class="size-8 rounded-full object-cover object-[50%_15%]" />
          <span>{{ f.name }} <span class="text-xs text-parchment-mute">· {{ f.condition }}</span></span>
        </button>
      </div>
      <p v-else-if="chosen" class="mt-3 flex items-center gap-2 text-sm text-parchment-dim">
        <img v-if="chosen.portrait" :src="chosen.portrait" alt="" class="size-8 rounded-full object-cover object-[50%_15%]" />
        {{ chosen.name }} <span class="text-parchment-mute">· {{ chosen.condition }}</span>
      </p>

      <div class="mt-3 grid grid-cols-2 gap-2">
        <button v-for="w in hero.sheet.weapons" :key="w.id" class="btn btn-ghost min-h-12 justify-start border-blood/40! px-3!" :disabled="disabled || acted || !chosen" @click="attack(w.name)">
          <Swords class="size-4 text-blood" /> <span class="truncate">{{ w.name }}</span> <span class="ml-auto text-xs text-parchment-mute">{{ w.damage }}</span>
        </button>
        <button v-if="hero.offensiveMagic" class="btn btn-ghost min-h-12 justify-start border-echo/40! px-3!" :disabled="disabled || acted || !chosen" @click="cast">
          <Sparkles class="size-4 text-echo" /> {{ capitalize(world.terms.spell) }} bojowy
        </button>
        <button v-if="canHeal" class="btn btn-ghost min-h-12 justify-start border-moss/40! px-3!" :disabled="disabled || acted" @click="heal">
          <HeartPulse class="size-4 text-moss" /> <span class="truncate">{{ healWho ? `Leczę: ${healWho.name}` : 'Leczę się' }}</span>
        </button>
        <button class="btn btn-ghost min-h-12 justify-start px-3!" :disabled="disabled || acted" @click="emit('act', companion ? 'Uciekamy z walki' : 'Uciekam z walki')">
          <Footprints class="size-4" /> {{ companion ? 'Uciekamy' : 'Uciekam' }}
        </button>
      </div>
      <p class="mt-2 text-xs text-parchment-mute">Możesz też powiedzieć własnymi słowami, co robisz: odstraszyć, przekonać, użyć otoczenia.</p>
    </template>
  </section>
</template>
