<script setup lang="ts">
import type { WorldMapView } from '@mythkeeper/engine';
import { Crosshair, Minus, Plus } from 'lucide-vue-next';

/**
 * The great painted map of the world: pinch and drag to move around, double tap or the buttons to zoom. Sharper pictures load as you zoom in (a whole 4K picture, then tiles of the 8K one, only those in view). Fog covers everything but the places the heroes have been to.
 */
/** `startScale`: how close the map opens on the current place (the phone opens near the table's place, the wiki further out). */
const props = withDefaults(defineProps<{ map: WorldMapView; startScale?: number }>(), { startScale: 3 });
const emit = defineEmits<{ select: [id: string | null] }>();

const box = ref<HTMLElement | null>(null);
const aspect = () => props.map.width / props.map.height;
const dpr = () => (import.meta.client ? Math.min(3, window.devicePixelRatio || 1) : 1);
// Deep enough to see single houses of the 8K picture, never past its own pixels.
const pz = usePanZoom(box, aspect, { maxScale: () => Math.max(4, props.map.width / Math.max(1, pz.base.value * dpr())) });

/** Screen pixels the picture needs now: picks the smallest picture that is still sharp. */
const need = computed(() => pz.width.value * dpr());
const whole = computed(() => {
  const levels = [...props.map.levels].sort((a, b) => a.width - b.width);
  return levels.filter((_, i) => i === 0 || levels[i - 1]!.width < need.value * 0.9);
});
// A picture once loaded stays on the page, so zooming back out never flashes the coarse one.
const loaded = reactive(new Set<string>());

const tiles = computed(() => {
  const t = props.map.tiles;
  const top = Math.max(...props.map.levels.map((l) => l.width));
  if (!t || need.value < top * 1.1 || !pz.size.w) return [];
  const tw = pz.width.value / t.cols;
  const th = pz.height.value / t.rows;
  const out: { url: string; style: Record<string, string> }[] = [];
  for (let row = 0; row < t.rows; row++) {
    for (let col = 0; col < t.cols; col++) {
      const x = pz.view.x + col * tw;
      const y = pz.view.y + row * th;
      if (x + tw < 0 || y + th < 0 || x > pz.size.w || y > pz.size.h) continue;
      out.push({ url: t.urls[row]![col]!, style: { left: `${(col / t.cols) * 100}%`, top: `${(row / t.rows) * 100}%`, width: `${100 / t.cols}%`, height: `${100 / t.rows}%` } });
    }
  }
  return out;
});

// Fog: a small painted canvas stretched over the map (soft edges need no detail), with clearings around the places the heroes know.
const fog = ref<HTMLCanvasElement | null>(null);
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function paintFog() {
  const c = fog.value;
  if (!c) return;
  const W = 1024;
  const H = Math.round(W / aspect());
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = 'rgb(20, 17, 13)';
  g.fillRect(0, 0, W, H);
  // Drifting clouds of lighter and darker smoke, the same every time.
  const rnd = seeded(7);
  for (let i = 0; i < 260; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const r = 30 + rnd() * 140;
    const light = rnd() > 0.45;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, light ? 'rgba(92, 82, 66, 0.16)' : 'rgba(5, 4, 3, 0.22)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.globalCompositeOperation = 'destination-out';
  for (const p of props.map.places) {
    const x = p.x * W;
    const y = p.y * H;
    const r = W * 0.085;
    const grad = g.createRadialGradient(x, y, r * 0.35, x, y, r);
    grad.addColorStop(0, 'rgba(0, 0, 0, 1)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}
onMounted(paintFog);
watch(() => props.map.places.map((p) => p.id).join(), paintFog);

const current = computed(() => props.map.places.find((p) => p.current) ?? props.map.places[0] ?? null);
const selected = ref<string | null>(null);
function pick(id: string) {
  if (pz.dragged()) return;
  selected.value = selected.value === id ? null : id;
  emit('select', selected.value);
}
function home() {
  const c = current.value;
  if (c) pz.centreOn(c.x, c.y, props.startScale);
  else pz.centreOn(0.5, 0.5, 1);
}
// Opens on the place where the story is, close enough to see it.
onMounted(() => nextTick(home));

/** The buttons zoom towards the chosen place (or the one where the story is) when it is in view, otherwise towards the middle. */
function zoomButton(f: number) {
  const focus = props.map.places.find((p) => p.id === selected.value) ?? current.value;
  const fx = focus ? pz.view.x + focus.x * pz.width.value : -1;
  const fy = focus ? pz.view.y + focus.y * pz.height.value : -1;
  const seen = fx >= 0 && fy >= 0 && fx <= pz.size.w && fy <= pz.size.h;
  pz.zoomAt(f, seen ? fx : pz.size.w / 2, seen ? fy : pz.size.h / 2);
}
</script>

<template>
  <div ref="box" class="relative touch-none select-none overflow-hidden rounded-2xl bg-ink-950" v-on="pz.handlers">
    <div class="absolute left-0 top-0" :style="{ width: `${pz.width.value}px`, height: `${pz.height.value}px`, transform: `translate3d(${pz.view.x}px, ${pz.view.y}px, 0)` }">
      <img v-for="l in whole" :key="l.url" :src="l.url" alt="" draggable="false" class="absolute inset-0 size-full transition-opacity duration-300" :class="loaded.has(l.url) ? 'opacity-100' : 'opacity-0'" @load="loaded.add(l.url)" />
      <img v-for="t in tiles" :key="t.url" :src="t.url" alt="" draggable="false" class="absolute transition-opacity duration-300" :class="loaded.has(t.url) ? 'opacity-100' : 'opacity-0'" :style="t.style" @load="loaded.add(t.url)" />
      <canvas ref="fog" class="pointer-events-none absolute inset-0 size-full" aria-hidden="true" />
      <p v-for="r in map.regions" :key="r.id" class="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap font-serif text-lg font-semibold uppercase italic tracking-[0.3em] text-parchment/80 [text-shadow:0_1px_6px_rgb(0_0_0/0.9)]" :style="{ left: `${r.x * 100}%`, top: `${r.y * 100}%` }">
        {{ r.name }}
      </p>
      <button
        v-for="p in map.places"
        :key="p.id"
        type="button"
        class="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
        :style="{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }"
        :aria-label="p.current ? `${p.name}, tu jesteście` : p.name"
        :aria-pressed="selected === p.id"
        @click.stop="pick(p.id)"
      >
        <span class="relative grid size-11 place-items-center">
          <span v-if="p.current" class="absolute size-7 animate-ping rounded-full bg-ember/40" />
          <span class="size-4 rounded-full border-2 shadow-[0_0_10px_rgb(0_0_0/0.8)]" :class="p.current ? 'border-ember-bright bg-ember' : 'border-parchment bg-ink-800'" />
        </span>
        <span class="-mt-2 whitespace-nowrap rounded-md bg-ink-950/75 px-2 py-0.5 font-serif text-sm font-semibold" :class="selected === p.id || p.current ? 'text-ember' : 'text-parchment'">{{ p.name }}</span>
      </button>
    </div>

    <div class="absolute bottom-3 right-3 flex flex-col gap-2">
      <button type="button" class="grid size-11 place-items-center rounded-xl border border-parchment/15 bg-ink-950/80 text-parchment" aria-label="Przybliż" @pointerdown.stop @click="zoomButton(1.6)"><Plus class="size-5" /></button>
      <button type="button" class="grid size-11 place-items-center rounded-xl border border-parchment/15 bg-ink-950/80 text-parchment" aria-label="Oddal" @pointerdown.stop @click="zoomButton(1 / 1.6)"><Minus class="size-5" /></button>
      <button type="button" class="grid size-11 place-items-center rounded-xl border border-parchment/15 bg-ink-950/80 text-ember" aria-label="Pokaż, gdzie jesteśmy" @pointerdown.stop @click="home"><Crosshair class="size-5" /></button>
    </div>
  </div>
</template>
