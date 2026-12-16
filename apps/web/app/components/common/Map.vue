<script setup lang="ts">
import { BookOpen, History } from 'lucide-vue-next';
import type { MapView } from '@mythkeeper/engine';
import type { LabelBox, MapPlace } from '~/utils/map';

/**
 * The campaign map on parchment: known roads in ink, places the heroes have seen as solid pins, places they have only heard of as hollow ones, and the current place glowing. A small badge marks a place with its story in the wiki, or one the heroes of an earlier story found. An adventure without a drawn map gets a schematic on a dark grid. With `travel` a small flame walks the road from one place to the next; with `selectable` each place is a button.
 */
const props = defineProps<{ map: MapView; travel?: { from: string; to: string } | null; large?: boolean; selectable?: boolean; selected?: string | null }>();
const emit = defineEmits<{ select: [id: string] }>();

const byId = computed(() => new Map(props.map.places.map((p) => [p.id, p])));

const roads = computed(() => mapRoads(props.map.places));

// Names sit on a layer of their own: each is measured as the screen draws it (the TV's names are larger), then placed where it covers no other name, pin or road and stays on the map. Where the heroes are gets the best spot, then where they have been; a name pushed away from its pin gets a thin line to it.
const figure = ref<HTMLElement | null>(null);
const labelEls: Record<string, HTMLElement | null> = {};
const dotEl = ref<HTMLElement | null>(null);
const boxes = ref<Record<string, LabelBox> | null>(null);
/** Thin lines from a pin to its name, for the names a crowded map pushed away from their pins. */
const leaders = ref<{ id: string; x1: number; y1: number; x2: number; y2: number }[]>([]);
const order = computed(() => [...props.map.places].sort((a, b) => Number(b.current) - Number(a.current) || Number(b.visited) - Number(a.visited)).map((p) => p.id));
function arrange() {
  const f = figure.value;
  if (!f || !f.clientWidth) return;
  const width = f.clientWidth;
  const height = f.clientHeight;
  const pin = (dotEl.value?.offsetWidth ?? 16) / 2 + 2;
  const pins = props.map.places.flatMap((p) => {
    const el = labelEls[p.id];
    return el ? [{ id: p.id, x: (p.x / 100) * width, y: (p.y / 100) * height, w: el.offsetWidth, h: el.offsetHeight }] : [];
  });
  const px = (q: { x: number; y: number }) => ({ x: (q.x / 100) * width, y: (q.y / 100) * height });
  boxes.value = placeLabels(pins, { width, height, pin, order: order.value, roads: roads.value.map((r) => ({ a: px(r.a), b: px(r.b) })) });
  leaders.value = pins.flatMap((p) => {
    const end = boxes.value?.[p.id] && leaderTo(boxes.value[p.id]!, p, pin);
    return end ? [{ id: p.id, x1: p.x, y1: p.y, x2: end.x, y2: end.y }] : [];
  });
}
const labelOf = (p: MapPlace) => [p.name, p.current ? 'tu jesteście' : p.visited ? '' : 'jeszcze nieodwiedzone', p.remembered && !p.visited ? 'z poprzedniej przygody' : p.story ? 'ma swoją historię w wiki' : ''].filter(Boolean).join(', ');
let watcher: ResizeObserver | null = null;
onMounted(() => {
  watcher = new ResizeObserver(() => arrange());
  if (figure.value) watcher.observe(figure.value);
  void document.fonts?.ready.then(() => arrange());
  arrange();
});
onBeforeUnmount(() => watcher?.disconnect());
watch(
  () => props.map.places,
  async () => {
    await nextTick();
    arrange();
  },
  { deep: true },
);

// The walker starts at the old place and moves on the next frame, so the CSS transition carries it along the road.
const walker = ref<{ x: number; y: number } | null>(null);
watch(
  () => props.travel,
  async (t) => {
    const from = t && byId.value.get(t.from);
    const to = t && byId.value.get(t.to);
    if (!from || !to) {
      walker.value = null;
      return;
    }
    walker.value = { x: from.x, y: from.y };
    await nextTick();
    requestAnimationFrame(() => requestAnimationFrame(() => (walker.value = { x: to.x, y: to.y })));
  },
  { immediate: true },
);
</script>

<template>
  <figure ref="figure" class="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-parchment/15 bg-ink-850 shadow-2xl">
    <img v-if="map.image" :src="map.image" alt="Mapa okolicy" class="absolute inset-0 size-full object-cover" draggable="false" />
    <div v-else class="absolute inset-0 bg-ink-900 bg-[linear-gradient(rgb(237_225_199/0.05)_1px,transparent_1px),linear-gradient(90deg,rgb(237_225_199/0.05)_1px,transparent_1px)] bg-[size:8%_10.67%]" role="img" aria-label="Schemat okolicy" />
    <!-- Fog: the edges of the known world fade into the dark. -->
    <div class="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(11,9,8,0.55)_100%)]" />
    <svg class="pointer-events-none absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <g v-for="(r, i) in roads" :key="i">
        <!-- A pale halo keeps the trail readable over dark ground, wood and water alike. -->
        <line :x1="r.a.x" :y1="r.a.y" :x2="r.b.x" :y2="r.b.y" stroke="#ede1c7" :stroke-opacity="r.walked ? 0.55 : 0.3" :stroke-width="large ? 9 : 6" stroke-linecap="round" vector-effect="non-scaling-stroke" />
        <line
          :x1="r.a.x"
          :y1="r.a.y"
          :x2="r.b.x"
          :y2="r.b.y"
          :stroke="r.walked ? '#8a2b1d' : '#2d261c'"
          :stroke-opacity="r.walked ? 0.95 : 0.6"
          :stroke-width="large ? 5 : 3.5"
          :stroke-dasharray="r.walked ? (large ? '1 12' : '1 8') : large ? '6 12' : '4 8'"
          stroke-linecap="round"
          vector-effect="non-scaling-stroke"
        />
      </g>
    </svg>
    <ul class="absolute inset-0" aria-label="Znane miejsca">
      <li v-for="p in map.places" :key="p.id" class="absolute -translate-x-1/2 -translate-y-1/2" :style="{ left: `${p.x}%`, top: `${p.y}%` }">
        <component
          :is="selectable ? 'button' : 'span'"
          :type="selectable ? 'button' : undefined"
          class="relative block"
          :class="selectable ? 'grid size-11 place-items-center rounded-full' : ''"
          :aria-pressed="selectable ? selected === p.id : undefined"
          :aria-label="labelOf(p)"
          @click="selectable && emit('select', p.id)"
        >
          <span class="relative block">
            <span v-if="p.current" class="absolute inset-0 rounded-full bg-ember/50 motion-safe:animate-ping" />
            <span
              :ref="(el) => p === map.places[0] && (dotEl = el as HTMLElement | null)"
              class="relative block rounded-full border-2"
              :class="[
                large ? 'size-[1.4vw]' : 'size-4',
                p.current ? 'border-ember-bright bg-ember shadow-[0_0_18px_4px] shadow-ember/70' : p.visited ? 'border-ink-900 bg-parchment' : 'border-ink-900/70 border-dashed bg-parchment/30',
              ]"
            />
            <span
              v-if="(p.remembered && !p.visited) || p.story"
              class="absolute grid place-items-center rounded-full border border-ink-900 shadow"
              :class="[large ? '-right-[0.9vw] -top-[0.9vw] size-[1.2vw]' : '-right-2.5 -top-2.5 size-4', p.remembered && !p.visited ? 'bg-echo text-ink-950' : 'bg-ember-bright text-ink-950']"
              aria-hidden="true"
            >
              <component :is="p.remembered && !p.visited ? History : BookOpen" :class="large ? 'size-[0.8vw]' : 'size-2.5'" :stroke-width="2.5" />
            </span>
            <span v-if="selectable && selected === p.id" class="pointer-events-none absolute -inset-1.5 rounded-full border-2 border-echo" aria-hidden="true" />
          </span>
        </component>
      </li>
    </ul>
    <div class="pointer-events-none absolute inset-0" aria-hidden="true">
      <svg v-if="leaders.length" class="absolute inset-0 size-full overflow-visible">
        <g v-for="l in leaders" :key="l.id">
          <line :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2" stroke="#0b0908" stroke-opacity="0.7" :stroke-width="large ? 4 : 3" stroke-linecap="round" />
          <line :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2" stroke="#ede1c7" stroke-opacity="0.85" :stroke-width="large ? 1.6 : 1.2" stroke-linecap="round" />
        </g>
      </svg>
      <span
        v-for="p in map.places"
        :key="p.id"
        :ref="(el) => (labelEls[p.id] = el as HTMLElement | null)"
        class="absolute w-max max-w-[42%] rounded-md px-1.5 py-0.5 text-center font-serif leading-tight"
        :class="[large ? 'text-[1.35vw]' : 'text-xs', selectable ? 'pointer-events-auto cursor-pointer' : '', p.current ? 'bg-ink-950/80 text-ember-bright' : p.visited ? 'bg-ink-950/65 text-parchment' : 'bg-ink-950/70 italic text-parchment-dim']"
        :style="boxes?.[p.id] ? { left: `${boxes[p.id]!.left}px`, top: `${boxes[p.id]!.top}px` } : { left: '0', top: '0', visibility: 'hidden' }"
        @click="selectable && emit('select', p.id)"
        >{{ p.name }}</span
      >
    </div>
    <span
      v-if="walker"
      class="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-ember-bright shadow-[0_0_24px_8px] shadow-ember transition-[left,top] duration-[2400ms] ease-in-out"
      :class="large ? 'size-5' : 'size-3'"
      :style="{ left: `${walker.x}%`, top: `${walker.y}%` }"
      aria-hidden="true"
    />
  </figure>
</template>
