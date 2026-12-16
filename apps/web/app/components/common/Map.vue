<script setup lang="ts">
import { BookOpen, History } from 'lucide-vue-next';
import type { MapView } from '@mythkeeper/engine';
import type { LabelSide, MapPlace } from '~/utils/map';

/**
 * The campaign map on parchment: known roads in ink, places the heroes have seen as solid pins, places they have only heard of as hollow ones, and the current place glowing. A small badge marks a place with its story in the wiki, or one the heroes of an earlier story found. An adventure without a drawn map gets a schematic on a dark grid. With `travel` a small flame walks the road from one place to the next; with `selectable` each place is a button.
 */
const props = defineProps<{ map: MapView; travel?: { from: string; to: string } | null; large?: boolean; selectable?: boolean; selected?: string | null }>();
const emit = defineEmits<{ select: [id: string] }>();

const byId = computed(() => new Map(props.map.places.map((p) => [p.id, p])));

const roads = computed(() => mapRoads(props.map.places));
// On a schematic, names go above and below the pins in turn from left to right: roads there often run level, and a name beside a pin would lie on its road.
const turns = computed(() => new Map([...props.map.places].sort((a, b) => a.x - b.x).map((p, i) => [p.id, i % 2 ? 'above' : 'below'] as const)));
const side = (p: MapPlace): LabelSide => (props.map.image ? labelSide(p, props.map.places) : p.y < 12 ? 'below' : p.y > 88 ? 'above' : turns.value.get(p.id)!);
const LABEL: Record<LabelSide, string> = {
  above: 'bottom-full mb-1 left-1/2 -translate-x-1/2',
  below: 'top-full mt-1 left-1/2 -translate-x-1/2',
  left: 'right-full mr-2 top-1/2 -translate-y-1/2',
  right: 'left-full ml-2 top-1/2 -translate-y-1/2',
};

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
  <figure class="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-parchment/15 bg-ink-850 shadow-2xl">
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
          @click="selectable && emit('select', p.id)"
        >
          <span class="relative block">
            <span v-if="p.current" class="absolute inset-0 rounded-full bg-ember/50 motion-safe:animate-ping" />
            <span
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
            <span
              class="absolute whitespace-nowrap rounded-md px-1.5 py-0.5 font-serif leading-tight"
              :class="[LABEL[side(p)], large ? 'text-[1.35vw]' : 'text-xs', p.current ? 'bg-ink-950/80 text-ember-bright' : p.visited ? 'bg-ink-950/65 text-parchment' : 'bg-ink-950/45 italic text-parchment-dim']"
            >
              {{ p.name }}<span v-if="!p.visited" class="sr-only"> (jeszcze nieodwiedzone)</span><span v-if="p.current" class="sr-only"> (tu jesteście)</span><span v-if="p.remembered && !p.visited" class="sr-only"> (z poprzedniej przygody)</span><span v-else-if="p.story" class="sr-only"> (ma swoją historię w wiki)</span>
            </span>
            <span v-if="selectable && selected === p.id" class="pointer-events-none absolute -inset-1.5 rounded-full border-2 border-echo" aria-hidden="true" />
          </span>
        </component>
      </li>
    </ul>
    <span
      v-if="walker"
      class="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-ember-bright shadow-[0_0_24px_8px] shadow-ember transition-[left,top] duration-[2400ms] ease-in-out"
      :class="large ? 'size-5' : 'size-3'"
      :style="{ left: `${walker.x}%`, top: `${walker.y}%` }"
      aria-hidden="true"
    />
  </figure>
</template>
