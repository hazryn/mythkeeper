<script setup lang="ts">
import type { HeroItem, HeroSpell, HeroUpgrade, HeroView, Ruleset } from '@mythkeeper/engine';
import { Backpack, BookOpen, ChevronRight, Coins, FlaskConical, HeartPulse, Info, LoaderCircle, Plus, Shield, Sparkles, Swords } from 'lucide-vue-next';

/** The hero's sheet on the phone: short on the screen, the longer story of anything a tap away. */
const props = defineProps<{ hero: HeroView; ruleset: Ruleset | null; spending?: boolean; campaignId: string; worldId: string }>();
const emit = defineEmits<{ spend: [kind: HeroUpgrade['kind'], key: string] }>();
const world = useWorld();
const terms = computed(() => world.value.terms);
/** What follows the short strain name under the counter ("Echa" of "Napięcie Echa"), empty when the name is short already. */
const strainTail = computed(() => terms.value.strain.slice(terms.value.strainShort.length).trim());
const upgrade = (kind: HeroUpgrade['kind'] | 'skill', key: string) => props.hero.upgrades.find((u) => u.key === key && (kind === 'skill' ? u.kind !== 'attribute' : u.kind === kind)) ?? null;
const canSpend = computed(() => props.hero.points > 0);
/** What the points buy right now, named for the list in the points sheet. */
const affordable = computed(() =>
  props.hero.upgrades
    .filter((u) => !u.blocked)
    .map((u) => {
      if (u.kind === 'attribute') return { u, name: `${attrName(u.key)} ${sign((sheet.value.attributes as Record<string, number>)[u.key]! + 1)}`, what: 'Cecha' };
      if (u.kind === 'spell') return { u, name: props.ruleset?.spells.find((x) => x.id === u.key)?.name ?? u.key, what: capitalize(terms.value.spell) };
      return { u, name: props.ruleset?.skills.find((x) => x.key === u.key)?.name ?? u.key, what: u.kind === 'master' ? 'Mistrzostwo' : 'Wyszkolenie' };
    }),
);
/** The cheapest attribute, to say plainly when the points are not enough for one. */
const cheapestAttribute = computed(() => Math.min(...props.hero.upgrades.filter((u) => u.kind === 'attribute').map((u) => u.cost)));
const spendHint = computed(() => {
  if (!affordable.value.length) return 'Na nic jeszcze nie starcza. Punkty zostają na później.';
  if (cheapestAttribute.value > props.hero.points) return `Cecha kosztuje od ${cheapestAttribute.value} pkt. Teraz wyszkolisz umiejętność albo poznasz ${terms.value.spell}, albo odłóż punkt na cechę.`;
  return `Stuknij cechę, umiejętność albo ${terms.value.spell}, żeby je podnieść.`;
});
const sheet = computed(() => props.hero.sheet);

const KIND = {
  weapon: { icon: Swords, text: 'text-ember', border: 'border-ember/30' },
  armor: { icon: Shield, text: 'text-parchment-dim', border: 'border-parchment/15' },
  potion: { icon: FlaskConical, text: 'text-moss', border: 'border-moss/30' },
  gear: { icon: Backpack, text: 'text-parchment-dim', border: 'border-parchment/10' },
} as const;

function sign(n: number) {
  return n > 0 ? `+${n}` : n < 0 ? `${n}` : '0';
}
const skills = computed(() =>
  (props.ruleset?.skills ?? [])
    .map((s) => {
      const trained = sheet.value.trained.includes(s.key);
      const mastered = (sheet.value.mastered ?? []).includes(s.key);
      return { ...s, trained, mastered, bonus: sheet.value.attributes[s.attribute] + ((trained ? 1 : 0) + (mastered ? 1 : 0)) * (props.ruleset?.trainedBonus ?? 2) };
    })
    .sort((a, b) => Number(b.trained) - Number(a.trained) || b.bonus - a.bonus),
);
function milestones(n: number) {
  if (n === 1) return '1 kamień milowy';
  const tens = n % 100;
  const few = n % 10 >= 2 && n % 10 <= 4 && (tens < 12 || tens > 14);
  return `${n} ${few ? 'kamienie milowe' : 'kamieni milowych'}`;
}
const progress = computed(() => {
  const left = props.hero.xpToNext;
  const pct = Math.round(props.hero.levelProgress * 100);
  return { label: left === null ? 'najwyższy poziom' : `do awansu: ${milestones(left)}`, pct };
});
type Open =
  | { kind: 'level' }
  | { kind: 'points' }
  | { kind: 'attribute'; key: string }
  | { kind: 'skill'; key: string }
  | { kind: 'ability'; id: string }
  | { kind: 'spell'; spell: HeroSpell }
  | { kind: 'item'; item: HeroItem };
const open = ref<Open | null>(null);
const close = () => (open.value = null);
const attr = computed(() => (open.value?.kind === 'attribute' ? (props.ruleset?.attributes.find((a) => a.key === (open.value as { key: string }).key) ?? null) : null));
const skill = computed(() => (open.value?.kind === 'skill' ? (skills.value.find((x) => x.key === (open.value as { key: string }).key) ?? null) : null));
const ability = computed(() => (open.value?.kind === 'ability' ? (sheet.value.abilities.find((a) => a.id === (open.value as { id: string }).id) ?? null) : null));
const spellBlocked = computed(() => {
  const o = open.value;
  if (o?.kind !== 'spell' || !props.hero.spellBook.some((x) => x.id === o.spell.id)) return null;
  return upgrade('spell', o.spell.id)?.blocked ?? null;
});
const attrName = (key: string) => props.ruleset?.attributes.find((a) => a.key === key)?.name ?? key;
const detailsTitle = computed(() => {
  const o = open.value;
  if (!o) return '';
  if (o.kind === 'level') return `Poziom ${sheet.value.level}`;
  if (o.kind === 'points') return `${props.hero.points} pkt do rozdania`;
  if (o.kind === 'attribute') return attr.value?.name ?? '';
  if (o.kind === 'skill') return skill.value?.name ?? '';
  if (o.kind === 'ability') return ability.value?.name ?? '';
  if (o.kind === 'spell') return o.spell.name;
  return o.item.name;
});
const detailsEyebrow = computed(() => ({ level: 'Rozwój', points: 'Rozwój', attribute: 'Cecha', skill: 'Umiejętność', ability: 'Zdolność', spell: capitalize(terms.value.spell), item: 'Ekwipunek' })[open.value?.kind ?? 'level']);
const ITEM_KIND = computed(() => ({ weapon: 'Broń', armor: 'Pancerz', potion: capitalize(terms.value.elixir), gear: 'Wyposażenie' }));

// An item's description is written by the GM the first time anyone asks, then kept.
const api = useApi();
const about = ref<{ name: string; text: string | null; failed: boolean } | null>(null);
async function openItem(item: HeroItem) {
  open.value = { kind: 'item', item };
  if (item.about) return void (about.value = { name: item.name, text: item.about, failed: false });
  about.value = { name: item.name, text: null, failed: false };
  try {
    const r = await api.get<{ about: string }>(`/campaigns/${props.campaignId}/seats/${props.hero.seatNo}/items/about?name=${encodeURIComponent(item.name)}`);
    if (about.value?.name === item.name) about.value.text = r.about;
  } catch {
    if (about.value?.name === item.name) about.value.failed = true;
  }
}
const wikiBook = (school: string) => ({ path: `/wiki/${props.worldId}/ksiega-${school}`, query: { c: props.campaignId } });

const schools = computed(() =>
  [...sheet.value.schools.map((id) => ({ id, minor: false })), ...(sheet.value.minorSchools ?? []).map((id) => ({ id, minor: true }))]
    .map(({ id, minor }) => {
      const s = props.ruleset?.schools.find((x) => x.id === id);
      return s ? { ...s, minor } : null;
    })
    .filter((s) => s !== null),
);
</script>

<template>
  <div class="space-y-5">
    <button type="button" class="block w-full rounded-2xl bg-ink-850 px-4 py-3 text-left" @click="open = { kind: 'level' }">
      <span class="flex items-baseline justify-between gap-3">
        <span class="font-serif text-xl font-semibold">Poziom {{ sheet.level }}</span>
        <span class="flex items-center gap-1 text-xs text-parchment-mute">{{ progress.label }}<Info class="size-3.5" /></span>
      </span>
      <span class="mt-2 block h-1 overflow-hidden rounded-full bg-ink-700" role="progressbar" :aria-valuenow="progress.pct" aria-valuemin="0" aria-valuemax="100" aria-label="Postęp do następnego poziomu">
        <span class="block h-full rounded-full bg-ember transition-all duration-700" :style="{ width: `${progress.pct}%` }" />
      </span>
    </button>

    <button v-if="canSpend" type="button" class="flex w-full items-center gap-3 rounded-2xl border border-ember/40 bg-ember/10 px-4 py-3 text-left" aria-live="polite" @click="open = { kind: 'points' }">
      <span class="min-w-0 flex-1">
        <span class="block font-serif text-lg font-semibold text-ember">Masz {{ hero.points }} pkt do rozdania</span>
        <span class="block text-sm text-parchment-dim">{{ spendHint }}</span>
      </span>
      <Info class="size-4 shrink-0 text-ember" />
    </button>

    <section>
      <h3 class="eyebrow mb-2">Cechy</h3>
      <ul class="divide-y divide-parchment/8 overflow-hidden rounded-2xl bg-ink-850">
        <li v-for="a in ruleset?.attributes ?? []" :key="a.key">
          <button type="button" class="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left transition active:bg-ink-800" @click="open = { kind: 'attribute', key: a.key }">
            <span class="w-9 shrink-0 text-center font-serif text-xl font-semibold tabular-nums lining-nums" :class="sheet.attributes[a.key] > 0 ? 'text-ember' : 'text-parchment-mute'">{{ sign(sheet.attributes[a.key]) }}</span>
            <span class="min-w-0 flex-1">
              <span class="flex items-center gap-2"><component :is="ATTRIBUTE_ICONS[a.key]" v-if="ATTRIBUTE_ICONS[a.key]" class="size-4 shrink-0 text-parchment-dim" aria-hidden="true" /><span class="font-medium">{{ a.name }}</span><span v-if="sheet.attributes[a.key] >= 2" class="text-xs text-ember">mocna strona</span></span>
              <span class="block truncate text-xs text-parchment-dim">{{ a.description }}</span>
            </span>
            <span v-if="canSpend && upgrade('attribute', a.key) && !upgrade('attribute', a.key)!.blocked" class="grid size-5 shrink-0 place-items-center rounded-full bg-ember text-ink-950" aria-label="można podnieść"><Plus class="size-3.5" /></span>
          </button>
        </li>
      </ul>
    </section>

    <section class="grid grid-cols-3 gap-2 text-center">
      <div class="rounded-2xl bg-ink-850 p-2.5" :class="sheet.hp <= 0 ? 'ring-1 ring-blood' : ''"><p class="text-xs text-parchment-mute">Zdrowie</p><p class="font-serif text-xl font-semibold tabular-nums">{{ sheet.hp }}/{{ sheet.hpMax }}</p><p class="truncate text-xs" :class="sheet.hp <= 0 ? 'text-blood' : 'text-parchment-dim'">{{ hero.condition }}</p></div>
      <div class="rounded-2xl bg-ink-850 p-2.5"><p class="flex items-center justify-center gap-1 text-xs text-parchment-mute"><Shield class="size-3" />Obrona</p><p class="font-serif text-xl font-semibold">{{ sheet.defense }}</p></div>
      <div class="rounded-2xl bg-ink-850 p-2.5"><p class="flex items-center justify-center gap-1 text-xs text-parchment-mute"><Sparkles class="size-3" />{{ terms.strainShort }}</p><p class="font-serif text-xl font-semibold tabular-nums" :class="sheet.echoStrain >= sheet.echoMax ? 'text-blood' : ''">{{ sheet.echoStrain }}/{{ sheet.echoMax }}</p><p class="truncate text-xs text-parchment-dim">{{ sheet.echoStrain >= sheet.echoMax ? 'na granicy' : strainTail }}</p></div>
    </section>

    <section>
      <h3 class="eyebrow mb-2">Umiejętności <span class="normal-case tracking-normal text-parchment-mute">(do rzutu k20)</span></h3>
      <ul class="divide-y divide-parchment/8 overflow-hidden rounded-2xl bg-ink-850">
        <li v-for="s in skills" :key="s.key">
          <button type="button" class="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left transition active:bg-ink-800" @click="open = { kind: 'skill', key: s.key }">
            <span class="w-9 shrink-0 text-center font-serif text-xl tabular-nums lining-nums" :class="s.bonus > 0 ? 'text-ember' : 'text-parchment-mute'">{{ sign(s.bonus) }}</span>
            <span class="min-w-0 flex-1">
              <span class="flex items-baseline gap-2"><span :class="s.trained ? 'font-medium' : 'text-parchment-dim'">{{ s.name }}</span><span v-if="s.mastered" class="text-xs text-ember">mistrzostwo</span><span v-else-if="s.trained" class="text-xs text-ember">wyszkolona</span></span>
              <span class="block truncate text-xs text-parchment-mute">{{ s.description }}</span>
            </span>
            <span v-if="canSpend && !s.mastered && upgrade('skill', s.key) && !upgrade('skill', s.key)!.blocked" class="grid size-5 shrink-0 place-items-center rounded-full bg-ember text-ink-950" aria-label="można podnieść"><Plus class="size-3.5" /></span>
          </button>
        </li>
      </ul>
    </section>

    <section v-if="sheet.abilities.length">
      <h3 class="eyebrow mb-2">Zdolności</h3>
      <ul class="space-y-1.5">
        <li v-for="a in sheet.abilities" :key="a.id">
          <button type="button" class="flex w-full items-center gap-3 rounded-xl border-l-2 border-ember bg-ink-850 px-3 py-2.5 text-left" @click="open = { kind: 'ability', id: a.id }">
            <span class="min-w-0 flex-1">
              <span class="block font-medium">{{ a.name }}</span>
              <span class="line-clamp-1 text-sm text-parchment-dim">{{ a.text }}</span>
            </span>
            <ChevronRight class="size-4 shrink-0 text-parchment-mute" />
          </button>
        </li>
      </ul>
    </section>

    <section v-if="schools.length">
      <h3 class="eyebrow mb-2">{{ terms.magicTitle }}</h3>
      <ul class="mb-2 flex flex-wrap gap-2">
        <li v-for="s in schools" :key="s.id">
          <NuxtLink :to="wikiBook(s.id)" class="inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1 text-sm" :class="s.minor ? 'border-echo/25 text-echo/80' : 'border-echo/40 bg-echo/10 text-echo'"><BookOpen class="size-3.5" />{{ s.name }}<span v-if="s.minor" class="text-parchment-mute"> · poboczna</span></NuxtLink>
        </li>
      </ul>
      <p v-if="!hero.spells.length" class="text-sm text-parchment-mute">Bohater nie zna jeszcze żadnego {{ terms.spellGen }}.</p>
      <ul class="space-y-1.5">
        <li v-for="sp in hero.spells" :key="sp.id">
          <button type="button" class="flex w-full items-center gap-3 rounded-xl border-l-2 border-echo bg-ink-850 px-3 py-2.5 text-left" @click="open = { kind: 'spell', spell: sp }">
            <span class="min-w-0 flex-1">
              <span class="flex items-baseline gap-2"><span class="font-medium">{{ sp.name }}</span><span class="text-xs text-echo">{{ sp.strain ? `${terms.strainShort} ${sp.strain}` : 'za darmo' }}</span></span>
              <span class="line-clamp-1 text-sm text-parchment-dim">{{ sp.effect }}</span>
            </span>
            <ChevronRight class="size-4 shrink-0 text-parchment-mute" />
          </button>
        </li>
      </ul>
      <p class="mt-2 text-xs text-parchment-mute">{{ terms.spellHint }}</p>
      <details v-if="canSpend && hero.spellBook.length" class="group mt-3 rounded-2xl bg-ink-850" open>
        <summary class="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 font-medium">
          <span>Naucz się {{ terms.spellGen }} za punkty <span class="text-parchment-mute">({{ hero.spellBook.length }})</span></span>
          <span class="text-sm text-parchment-mute transition group-open:rotate-180" aria-hidden="true">▾</span>
        </summary>
        <ul class="divide-y divide-parchment/8 border-t border-parchment/8">
          <li v-for="sp in hero.spellBook" :key="sp.id" class="flex items-center gap-3 px-4 py-2.5">
            <button type="button" class="min-w-0 flex-1 text-left" @click="open = { kind: 'spell', spell: sp }">
              <span class="flex items-baseline gap-2"><span class="font-medium">{{ sp.name }}</span><span class="text-xs text-echo">{{ sp.schoolName }}</span></span>
              <span class="line-clamp-1 text-sm text-parchment-dim">{{ upgrade('spell', sp.id)?.blocked ?? sp.effect }}</span>
            </button>
            <PlaySpendButton :upgrade="upgrade('spell', sp.id)" :busy="spending" :label="`Naucz się: ${sp.name}`" @spend="(k, key) => emit('spend', k, key)" />
          </li>
        </ul>
      </details>
    </section>

    <section>
      <h3 class="eyebrow mb-2">Ekwipunek</h3>
      <div class="mb-2 flex flex-wrap gap-2">
        <span class="inline-flex items-center gap-1.5 rounded-full bg-ember/10 px-3 py-1.5 text-sm text-ember-bright"><Coins class="size-4" />{{ sheet.coins ?? 0 }} {{ terms.currency }}</span>
        <span v-if="hero.healerUses !== null" class="inline-flex items-center gap-1.5 rounded-full bg-moss/15 px-3 py-1.5 text-sm text-moss"><HeartPulse class="size-4" />{{ terms.healerLabel }}: {{ hero.healerUses }}/3 dziś</span>
      </div>
      <ul class="grid grid-cols-3 gap-2">
        <li v-for="item in hero.items" :key="item.name">
          <button type="button" class="block w-full overflow-hidden rounded-xl border bg-ink-850 text-left transition active:scale-[0.97]" :class="KIND[item.kind].border" @click="openItem(item)">
            <span class="relative block aspect-square bg-ink-900">
              <img v-if="item.image" :src="item.image" :alt="item.name" class="size-full object-cover" loading="lazy" />
              <span v-else class="grid size-full place-items-center"><component :is="KIND[item.kind].icon" class="size-8 opacity-40" :class="KIND[item.kind].text" /></span>
              <span v-if="item.detail" class="absolute right-1 top-1 rounded-full bg-ink-950/80 px-1.5 py-0.5 text-[11px] font-medium tabular-nums" :class="KIND[item.kind].text">{{ item.detail }}</span>
            </span>
            <span class="line-clamp-2 px-2 py-1.5 text-xs leading-snug">{{ item.name }}</span>
          </button>
        </li>
      </ul>
    </section>

    <section class="space-y-3 rounded-2xl bg-ink-850 p-4">
      <h3 class="eyebrow">Kim jestem</h3>
      <p class="font-serif text-lg italic">{{ hero.profile.concept }}</p>
      <p class="text-parchment-dim">{{ hero.profile.backstory }}</p>
      <p v-if="hero.profile.personality" class="text-sm"><span class="text-parchment-mute">Charakter:</span> {{ hero.profile.personality }}</p>
      <p v-if="hero.profile.goal" class="text-sm"><span class="text-parchment-mute">Cel:</span> {{ hero.profile.goal }}</p>
      <p v-if="hero.profile.fear" class="text-sm"><span class="text-parchment-mute">Lęk:</span> {{ hero.profile.fear }}</p>
    </section>

    <CommonDetails :open="!!open" :title="detailsTitle" :eyebrow="detailsEyebrow" @close="close">
      <template v-if="open?.kind === 'level'">
        <p class="text-parchment-dim">{{ progress.label[0]!.toUpperCase() + progress.label.slice(1) }}.</p>
        <p class="mt-2 text-parchment-dim">Doświadczenie przychodzi z kamieni milowych opowieści: odkryć, rozwiązanych konfliktów i ważnych decyzji. Nie z zabijania. Każdy poziom daje zdrowie i punkty do rozdania.</p>
      </template>
      <template v-else-if="open?.kind === 'points'">
        <p class="text-parchment-dim">{{ spendHint }}</p>
        <ul v-if="affordable.length" class="mt-3 divide-y divide-parchment/8 overflow-hidden rounded-2xl bg-ink-850">
          <li v-for="a in affordable" :key="`${a.u.kind}:${a.u.key}`" class="flex items-center gap-3 px-3 py-2">
            <span class="min-w-0 flex-1">
              <span class="block truncate font-medium">{{ a.name }}</span>
              <span class="block text-xs text-parchment-mute">{{ a.what }} · {{ a.u.cost }} pkt</span>
            </span>
            <PlaySpendButton :upgrade="a.u" :busy="spending" :label="`${a.what}: ${a.name}`" @spend="(k, key) => emit('spend', k, key)" />
          </li>
        </ul>
        <h4 class="eyebrow mb-2 mt-5">Ceny</h4>
        <ul class="space-y-2 text-parchment-dim">
          <li><span class="text-parchment">Cecha:</span> 2 pkt, a od +3 w górę tyle, ile nowa wartość. Górnej granicy nie ma, tylko cena rośnie.</li>
          <li><span class="text-parchment">Umiejętność:</span> wyszkolenie 1 pkt (+2 do rzutów), mistrzostwo 2 pkt od poziomu 5 (kolejne +2).</li>
          <li><span class="text-parchment">{{ capitalize(terms.spell) }}:</span> {{ terms.tiers.sztuczka }} 1 pkt, {{ terms.tiers.czar }} 2, {{ terms.tiers.rytual }} 3.</li>
        </ul>
      </template>
      <template v-else-if="open?.kind === 'attribute' && attr">
        <p class="font-serif text-4xl font-semibold tabular-nums" :class="sheet.attributes[attr.key] > 0 ? 'text-ember' : 'text-parchment-mute'">{{ sign(sheet.attributes[attr.key]) }}<span v-if="sheet.attributes[attr.key] >= 2" class="ml-3 align-middle font-sans text-sm font-normal text-ember">mocna strona</span></p>
        <p class="mt-2 text-parchment-dim">{{ attr.description }}</p>
        <p class="mt-2 text-sm text-parchment-mute">Dodaje się do każdego rzutu k20 na tę cechę i jej umiejętności: {{ skills.filter((x) => x.attribute === attr!.key).map((x) => x.name).join(', ') || 'brak' }}.</p>
        <div v-if="canSpend && upgrade('attribute', attr.key)" class="mt-4 flex items-center gap-3">
          <PlaySpendButton :upgrade="upgrade('attribute', attr.key)" :busy="spending" :label="`Podnieś: ${attr.name}`" @spend="(k, key) => emit('spend', k, key)" />
          <span class="text-sm text-parchment-dim">{{ upgrade('attribute', attr.key)!.blocked ?? `Podnieś do ${sign(sheet.attributes[attr.key] + 1)} za ${upgrade('attribute', attr.key)!.cost} pkt` }}</span>
        </div>
      </template>
      <template v-else-if="open?.kind === 'skill' && skill">
        <p class="font-serif text-4xl font-semibold tabular-nums" :class="skill.bonus > 0 ? 'text-ember' : 'text-parchment-mute'">{{ sign(skill.bonus) }}<span class="ml-3 align-middle font-sans text-sm font-normal text-parchment-mute">{{ skill.mastered ? 'mistrzostwo' : skill.trained ? 'wyszkolona' : 'niewyszkolona' }} · {{ attrName(skill.attribute) }}</span></p>
        <p class="mt-2 text-parchment-dim">{{ skill.description }}</p>
        <div v-if="canSpend && !skill.mastered && upgrade('skill', skill.key)" class="mt-4 flex items-center gap-3">
          <PlaySpendButton :upgrade="upgrade('skill', skill.key)" :busy="spending" :label="`${skill.trained ? 'Mistrzostwo' : 'Wyszkol'}: ${skill.name}`" @spend="(k, key) => emit('spend', k, key)" />
          <span class="text-sm text-parchment-dim">{{ upgrade('skill', skill.key)!.blocked ?? `${skill.trained ? 'Mistrzostwo' : 'Wyszkolenie'} za ${upgrade('skill', skill.key)!.cost} pkt` }}</span>
        </div>
      </template>
      <p v-else-if="open?.kind === 'ability' && ability" class="text-parchment-dim">{{ ability.text }}</p>
      <PlaySpell v-else-if="open?.kind === 'spell'" :spell="open.spell" :blocked="spellBlocked" />
      <template v-else-if="open?.kind === 'item'">
        <div class="flex gap-4">
          <div class="size-28 shrink-0 overflow-hidden rounded-2xl border bg-ink-900" :class="KIND[open.item.kind].border">
            <img v-if="open.item.image" :src="open.item.image" :alt="open.item.name" class="size-full object-cover" />
            <div v-else class="grid size-full place-items-center"><component :is="KIND[open.item.kind].icon" class="size-10 opacity-40" :class="KIND[open.item.kind].text" /></div>
          </div>
          <div class="min-w-0 flex-1 text-sm">
            <p :class="KIND[open.item.kind].text">{{ ITEM_KIND[open.item.kind] }}<template v-if="open.item.detail"> · {{ open.item.kind === 'weapon' ? `obrażenia ${open.item.detail}` : open.item.detail }}</template></p>
          </div>
        </div>
        <p v-if="about?.text" class="mt-4 text-parchment-dim">{{ about.text }}</p>
        <p v-else-if="about?.failed" class="mt-4 text-sm text-parchment-mute">Mistrz Gry nie zdążył tego opisać. Spróbuj za chwilę.</p>
        <p v-else class="mt-4 flex items-center gap-2 text-sm text-parchment-mute"><LoaderCircle class="size-4 animate-spin" />Mistrz Gry przygląda się przedmiotowi…</p>
      </template>
    </CommonDetails>
  </div>
</template>
