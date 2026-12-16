<script setup lang="ts">
import type { HeroItem, HeroView } from '@mythkeeper/engine';
import { Backpack, Coins, FlaskConical, HeartPulse, LoaderCircle, Shield, Star, Swords } from 'lucide-vue-next';

/** What the hero carries, on a tab of its own: the purse, the healer's uses and every thing as a tile, what the main goal is about first and framed in gold; a tap opens its picture and story. */
const props = defineProps<{ hero: HeroView; campaignId: string }>();
const world = useWorld();
const terms = computed(() => world.value.terms);
const sheet = computed(() => props.hero.sheet);

const KIND = {
  weapon: { icon: Swords, text: 'text-ember', border: 'border-ember/30' },
  armor: { icon: Shield, text: 'text-parchment-dim', border: 'border-parchment/15' },
  potion: { icon: FlaskConical, text: 'text-moss', border: 'border-moss/30' },
  gear: { icon: Backpack, text: 'text-parchment-dim', border: 'border-parchment/10' },
} as const;
const ITEM_KIND = computed(() => ({ weapon: 'Broń', armor: 'Pancerz', potion: capitalize(terms.value.elixir), gear: 'Wyposażenie' }));
// What the main goal is about first, then weapons, armour, elixirs and the rest, each group in the order the hero got them.
const ORDER = { weapon: 0, armor: 1, potion: 2, gear: 3 } as const;
const rank = (item: HeroItem) => (item.quest ? -1 : ORDER[item.kind]);
const items = computed(() => props.hero.items.map((item, i) => ({ item, i })).sort((a, b) => rank(a.item) - rank(b.item) || a.i - b.i).map((x) => x.item));

// An item's description is written by the GM the first time anyone asks, then kept.
const api = useApi();
const open = ref<HeroItem | null>(null);
const about = ref<{ name: string; text: string | null; failed: boolean } | null>(null);
async function openItem(item: HeroItem) {
  open.value = item;
  if (item.about) return void (about.value = { name: item.name, text: item.about, failed: false });
  about.value = { name: item.name, text: null, failed: false };
  try {
    const r = await api.get<{ about: string }>(`/campaigns/${props.campaignId}/seats/${props.hero.seatNo}/items/about?name=${encodeURIComponent(item.name)}`);
    if (about.value?.name === item.name) about.value.text = r.about;
  } catch {
    if (about.value?.name === item.name) about.value.failed = true;
  }
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap gap-2">
      <span class="inline-flex items-center gap-1.5 rounded-full bg-ember/10 px-3 py-1.5 text-sm text-ember-bright"><Coins class="size-4" />{{ sheet.coins ?? 0 }} {{ terms.currency }}</span>
      <span v-if="hero.healerUses !== null" class="inline-flex items-center gap-1.5 rounded-full bg-moss/15 px-3 py-1.5 text-sm text-moss"><HeartPulse class="size-4" />{{ terms.healerLabel }}: {{ hero.healerUses }}/3 dziś</span>
    </div>
    <ul v-if="items.length" class="grid grid-cols-3 gap-2">
      <li v-for="item in items" :key="item.name">
        <button type="button" class="flex h-full w-full flex-col overflow-hidden rounded-xl border bg-ink-850 text-left transition active:scale-[0.97]" :class="item.quest ? 'border-2 border-gold shadow-[0_0_14px_-2px] shadow-gold/60' : KIND[item.kind].border" @click="openItem(item)">
          <span class="relative block aspect-square bg-ink-900">
            <img v-if="item.image" :src="item.image" :alt="item.name" class="size-full object-cover" loading="lazy" />
            <span v-else class="grid size-full place-items-center"><component :is="KIND[item.kind].icon" class="size-8 opacity-40" :class="KIND[item.kind].text" /></span>
            <span v-if="item.quest" class="absolute left-1 top-1 grid size-6 place-items-center rounded-full bg-gold text-ink-950 shadow" title="Przedmiot fabularny"><Star class="size-3.5" fill="currentColor" aria-hidden="true" /><span class="sr-only">Przedmiot fabularny</span></span>
            <span v-if="item.detail" class="absolute right-1 top-1 rounded-full bg-ink-950/80 px-1.5 py-0.5 text-[11px] font-medium tabular-nums" :class="KIND[item.kind].text">{{ item.detail }}</span>
          </span>
          <span class="block px-2 py-1.5"><span class="line-clamp-2 text-xs leading-snug" :class="item.quest ? 'font-medium text-gold' : ''">{{ item.name }}</span></span>
        </button>
      </li>
    </ul>
    <p v-else class="text-parchment-mute">Nie masz nic przy sobie.</p>
    <p v-if="items.length" class="text-sm text-parchment-mute">Stuknij rzecz, żeby zobaczyć, skąd ją masz i do czego służy.</p>

    <CommonDetails :open="!!open" :title="open?.name ?? ''" eyebrow="Ekwipunek" @close="open = null">
      <template v-if="open">
        <div class="flex gap-4">
          <div class="size-28 shrink-0 overflow-hidden rounded-2xl border bg-ink-900" :class="open.quest ? 'border-2 border-gold shadow-[0_0_14px_-2px] shadow-gold/60' : KIND[open.kind].border">
            <img v-if="open.image" :src="open.image" :alt="open.name" class="size-full object-cover" />
            <div v-else class="grid size-full place-items-center"><component :is="KIND[open.kind].icon" class="size-10 opacity-40" :class="KIND[open.kind].text" /></div>
          </div>
          <div class="min-w-0 flex-1 text-sm">
            <p :class="open.quest ? 'font-medium text-gold' : KIND[open.kind].text">{{ open.quest ? 'Przedmiot fabularny' : ITEM_KIND[open.kind] }}<template v-if="open.detail"> · {{ open.kind === 'weapon' ? `obrażenia ${open.detail}` : open.detail }}</template></p>
            <p v-if="open.quest" class="mt-1 text-parchment-mute">Tego dotyczy wasz główny cel.</p>
          </div>
        </div>
        <p v-if="about?.text" class="mt-4 text-parchment-dim">{{ about.text }}</p>
        <p v-else-if="about?.failed" class="mt-4 text-sm text-parchment-mute">Mistrz Gry nie zdążył tego opisać. Spróbuj za chwilę.</p>
        <p v-else class="mt-4 flex items-center gap-2 text-sm text-parchment-mute"><LoaderCircle class="size-4 animate-spin" />Mistrz Gry przygląda się przedmiotowi…</p>
      </template>
    </CommonDetails>
  </div>
</template>
