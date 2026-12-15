<script setup lang="ts">
import type { AdventureOptions, WorldMapView } from '@mythkeeper/engine';
import { Dices, Feather, MapPin, X } from 'lucide-vue-next';

/** "Nowa przygoda": the players pick a place on the great map (or let the GM pick), may add one sentence of their own idea, and the GM starts writing. */
const props = defineProps<{ busy: boolean; world?: string | null }>();
const emit = defineEmits<{ started: [jobId: string] }>();

const api = useApi();
const toast = useToast();
const open = ref(false);
const options = ref<AdventureOptions | null>(null);
const loading = ref(false);
const sending = ref(false);
/** A place id, or "surprise" for "Zaskocz mnie". */
const choice = ref<string>('surprise');
const idea = ref('');
const dialog = ref<HTMLElement | null>(null);

const chosen = computed(() => options.value?.places.find((p) => p.id === choice.value) ?? null);
const regions = computed(() => {
  const out = new Map<string, NonNullable<AdventureOptions>['places']>();
  for (const p of options.value?.places ?? []) out.set(p.regionName, [...(out.get(p.regionName) ?? []), p]);
  return [...out.entries()];
});
/** The map with the chosen place lit like "you are here". */
const map = computed<WorldMapView | null>(() => {
  const m = options.value?.map;
  return m ? { ...m, places: m.places.map((p) => ({ ...p, current: p.id === choice.value })) } : null;
});

async function show() {
  open.value = true;
  choice.value = 'surprise';
  idea.value = '';
  if (options.value && (!props.world || options.value.worldId === props.world)) return;
  options.value = null;
  loading.value = true;
  try {
    options.value = await api.get<AdventureOptions>(props.world ? `/adventures/options?world=${encodeURIComponent(props.world)}` : '/adventures/options');
  } catch (e) {
    toast.error((e as Error).message);
    open.value = false;
  } finally {
    loading.value = false;
  }
}

function close() {
  if (!sending.value) open.value = false;
}

async function confirm() {
  sending.value = true;
  try {
    const { jobId } = await api.post<{ jobId: string }>('/adventures', { world: options.value?.worldId, place: choice.value === 'surprise' ? null : choice.value, idea: idea.value.trim() || undefined });
    open.value = false;
    emit('started', jobId);
  } catch (e) {
    toast.error((e as Error).message, 'Nowa przygoda');
  } finally {
    sending.value = false;
  }
}

function onKey(e: KeyboardEvent) {
  if (open.value && e.key === 'Escape') close();
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
watch(open, async (o) => {
  if (!o) return;
  await nextTick();
  dialog.value?.focus();
});
</script>

<template>
  <button class="btn btn-ghost" :disabled="props.busy" @click="show"><Feather class="size-4" /> Nowa przygoda</button>

  <Teleport to="body">
    <Transition enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition duration-200" leave-active-class="transition duration-150">
      <div v-if="open" class="fixed inset-0 z-[80] grid place-items-center bg-black/70 p-3 backdrop-blur-sm sm:p-6" @click.self="close">
        <div ref="dialog" tabindex="-1" class="panel flex max-h-full w-full max-w-6xl animate-rise flex-col overflow-hidden rounded-3xl outline-none" role="dialog" aria-modal="true" aria-labelledby="new-adventure-title">
          <header class="flex items-start justify-between gap-4 p-5 pb-3 sm:p-7 sm:pb-4">
            <div>
              <p class="eyebrow">{{ options?.worldName ?? 'Świat' }}</p>
              <h2 id="new-adventure-title" class="mt-1 font-serif text-3xl font-semibold sm:text-4xl">Nowa przygoda</h2>
              <p class="mt-1 max-w-2xl text-parchment-dim">Wskażcie miejsce na mapie, a Mistrz Gry przeczyta, co o nim wiadomo, i napisze dla was opowieść na jeden wieczór.</p>
            </div>
            <button class="grid size-11 shrink-0 place-items-center rounded-xl text-parchment-mute hover:bg-parchment/10 hover:text-parchment" aria-label="Zamknij" :disabled="sending" @click="close"><X class="size-5" /></button>
          </header>

          <div v-if="loading" class="m-7 h-80 animate-pulse rounded-2xl bg-ink-800/60" />
          <div v-else-if="options" class="grid min-h-0 flex-1 gap-5 overflow-y-auto px-5 pb-5 sm:px-7 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:overflow-hidden">
            <CommonWorldMap v-if="map" :key="choice" :map="map" :start-scale="choice === 'surprise' ? 1 : 1.6" class="h-[min(55dvh,34rem)] min-h-72 overflow-hidden rounded-2xl" @select="choice = $event ?? choice" />

            <div class="flex min-h-0 flex-col gap-4 lg:overflow-y-auto lg:pr-1">
              <button class="chip justify-center gap-2 font-semibold" :class="choice === 'surprise' ? 'border-ember! text-ember' : ''" :aria-pressed="choice === 'surprise'" @click="choice = 'surprise'">
                <Dices class="size-4" /> Zaskocz mnie
              </button>
              <div v-for="[region, places] in regions" :key="region">
                <p class="eyebrow mb-2">{{ region }}</p>
                <div class="flex flex-wrap gap-2">
                  <button
                    v-for="p in places"
                    :key="p.id"
                    class="chip gap-2 text-sm"
                    :class="choice === p.id ? 'border-ember! text-ember' : ''"
                    :aria-pressed="choice === p.id"
                    :title="p.about"
                    @click="choice = p.id"
                  >
                    {{ p.name }}
                    <span v-if="p.stories" class="rounded-full bg-parchment/10 px-1.5 text-xs text-parchment-mute" :aria-label="`opowieści: ${p.stories}`">{{ p.stories }}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <footer v-if="options" class="border-t border-parchment/10 p-5 sm:px-7">
            <p class="flex items-start gap-2 text-parchment-dim">
              <MapPin class="mt-1 size-4 shrink-0 text-ember" />
              <span v-if="chosen"><strong class="font-serif text-parchment">{{ chosen.name }}</strong> ({{ chosen.regionName }}). {{ chosen.about }}</span>
              <span v-else>Mistrz Gry sam wybierze miejsce, najchętniej takie, gdzie jeszcze nic się nie wydarzyło.</span>
            </p>
            <div class="mt-4 flex flex-col gap-3 sm:flex-row">
              <label class="sr-only" for="adventure-idea">Wasz pomysł (niekonieczny)</label>
              <input id="adventure-idea" v-model="idea" class="field flex-1" maxlength="300" placeholder="Jedno zdanie pomysłu, jeśli chcecie, np. „Ktoś kradnie dzwony ze świątyń”" @keydown.enter="confirm" />
              <button class="btn btn-primary shrink-0" :disabled="sending" @click="confirm"><Feather class="size-4" /> {{ sending ? 'Zaczynam…' : 'Napisz przygodę' }}</button>
            </div>
            <p class="mt-2 text-xs text-parchment-mute">Pisanie trwa kilka minut. W tym czasie można grać dalej, choć Mistrz Gry będzie myślał wolniej.</p>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
