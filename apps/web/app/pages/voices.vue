<script setup lang="ts">
import type { CampaignState, CampaignSummary, VoiceSetting } from '@mythkeeper/engine';
import { ArrowLeft, Circle, Info, LoaderCircle, Mic, Play, Save, Shuffle, Square, Trash2 } from 'lucide-vue-next';

interface VoiceInfo {
  id: string;
  kind: 'piper' | 'clone' | 'library';
  name: string;
  deletable: boolean;
  gender?: 'female' | 'male' | null;
  register?: 'low' | 'mid' | 'high' | null;
}

const api = useApi();
const toast = useToast();
const { confirm } = useConfirm();
const rec = useRecorder();

const voices = ref<VoiceInfo[]>([]);
const campaigns = ref<CampaignSummary[]>([]);
const campaignId = ref<string>('');
const campaign = shallowRef<CampaignState | null>(null);
const previewing = ref<string | null>(null);
const casting = ref(false);
const libGender = ref<'female' | 'male'>('female');
const libRegister = ref<'all' | 'low' | 'mid' | 'high'>('all');

const sample = ref<Blob | null>(null);
const sampleUrl = ref<string | null>(null);
const sampleName = ref('');
const saving = ref(false);
let autoStop: ReturnType<typeof setTimeout> | undefined;

const READING = 'W Brzezinach nikt nie gasi świec przed północą. Mówią, że to przesąd, ale każdy, kto choć raz widział, jak latarnia przy moście gaśnie sama z siebie, zostawia w oknie mały płomień. Ja też zostawiam. Na wszelki wypadek, i dlatego, że świeca jest tańsza niż pogrzeb.';
const PREVIEW_LINE = 'Witajcie w Brzezinach. Płacicie z góry, bo umarli nie płacą rachunków.';

async function loadVoices() {
  try {
    voices.value = await api.get<VoiceInfo[]>('/voices');
  } catch (e) {
    toast.error((e as Error).message);
  }
}

async function loadCampaigns() {
  campaigns.value = await api.get<CampaignSummary[]>('/campaigns').catch(() => []);
  if (!campaignId.value && campaigns.value[0]) campaignId.value = campaigns.value[0].id;
}

watch(campaignId, async (cid) => {
  campaign.value = cid ? await api.get<CampaignState>(`/campaigns/${cid}`).catch(() => null) : null;
});

async function toggleRecording() {
  if (rec.recording.value) return finishRecording();
  try {
    sample.value = null;
    if (sampleUrl.value) URL.revokeObjectURL(sampleUrl.value);
    sampleUrl.value = null;
    await rec.start();
    autoStop = setTimeout(finishRecording, 25000);
  } catch {
    toast.error('Brak dostępu do mikrofonu. Otwórz stronę przez https i zezwól na mikrofon.');
  }
}

async function finishRecording() {
  clearTimeout(autoStop);
  const secs = rec.seconds.value;
  const blob = await rec.stop();
  if (!blob) return;
  if (secs < 8) {
    toast.info('Nagranie jest za krótkie. Przeczytaj cały fragment, to około 15 sekund.');
    return;
  }
  sample.value = blob;
  sampleUrl.value = URL.createObjectURL(blob);
}

async function saveSample() {
  if (!sample.value || !sampleName.value.trim()) return;
  saving.value = true;
  try {
    const form = new FormData();
    form.append('name', sampleName.value.trim());
    form.append('audio', sample.value, 'sample.webm');
    const v = await api.post<VoiceInfo & { seconds: number }>('/voices', form);
    toast.success(`Zapisano głos „${v.name}” (${v.seconds} s). Możesz go teraz przypisać postaci.`);
    sample.value = null;
    sampleName.value = '';
    await loadVoices();
  } catch (e) {
    toast.error((e as Error).message);
  } finally {
    saving.value = false;
  }
}

async function preview(key: string, setting: Partial<VoiceSetting> & { voice: string }, text = PREVIEW_LINE) {
  previewing.value = key;
  try {
    const blob = await api.post<Blob>('/voices/preview', { text, speed: 1, pitch: 0, exaggeration: 0.5, ...setting });
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    a.onended = () => URL.revokeObjectURL(url);
    await a.play();
  } catch (e) {
    toast.error((e as Error).message);
  } finally {
    previewing.value = null;
  }
}

async function remove(v: VoiceInfo) {
  if (!(await confirm({ title: `Usunąć głos „${v.name}”?`, text: 'Postacie, które go używają, wrócą do głosu syntetycznego dopiero po zmianie obsady.', confirmLabel: 'Usuń', danger: true }))) return;
  try {
    await api.del(`/voices/${encodeURIComponent(v.id)}`);
    await loadVoices();
  } catch (e) {
    toast.error((e as Error).message);
  }
}

async function assign(speaker: string, patch: Partial<VoiceSetting>) {
  if (!campaign.value) return;
  const next = { ...campaign.value.voices[speaker], ...patch } as VoiceSetting;
  campaign.value = { ...campaign.value, voices: { ...campaign.value.voices, [speaker]: next } };
  try {
    await api.put(`/campaigns/${campaign.value.id}/voices/${speaker}`, next);
  } catch (e) {
    toast.error((e as Error).message);
  }
}

const piper = computed(() => voices.value.filter((v) => v.kind === 'piper'));
const clones = computed(() => voices.value.filter((v) => v.kind === 'clone'));
const library = computed(() => voices.value.filter((v) => v.kind === 'library'));
const libraryShown = computed(() => library.value.filter((v) => v.gender === libGender.value && (libRegister.value === 'all' || v.register === libRegister.value)));
const REGISTERS = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'low', label: 'Niskie' },
  { id: 'mid', label: 'Średnie' },
  { id: 'high', label: 'Wysokie' },
] as const;

/** New library voices for everyone in the story who has a voice description; the narrator and the rest stay as they are. */
async function recast() {
  if (!campaign.value) return;
  casting.value = true;
  try {
    const { cast } = await api.post<{ cast: number }>(`/campaigns/${campaign.value.id}/voices/cast`);
    campaign.value = await api.get<CampaignState>(`/campaigns/${campaign.value.id}`);
    toast.success(`Nowe głosy z biblioteki dostało ${cast} postaci.`);
  } catch (e) {
    toast.error((e as Error).message);
  } finally {
    casting.value = false;
  }
}

onMounted(() => {
  void loadVoices();
  void loadCampaigns();
});
useHead({ title: 'Pracownia głosów · Mythkeeper' });
</script>

<template>
  <main class="mx-auto max-w-5xl px-5 pb-24 pt-[max(1.5rem,env(safe-area-inset-top))] sm:px-8">
    <NuxtLink to="/" class="inline-flex min-h-11 items-center gap-2 text-parchment-mute hover:text-parchment"><ArrowLeft class="size-4" /> Wróć</NuxtLink>
    <h1 class="mt-4 font-serif text-5xl font-semibold">Pracownia głosów</h1>
    <p class="mt-2 max-w-2xl text-parchment-dim">Nagraj kilkanaście sekund czyjegoś głosu, a narrator albo dowolna postać zacznie mówić tym głosem. Głosy klonowane są wolniejsze niż syntetyczne, za to brzmią jak żywi ludzie.</p>

    <section class="panel mt-8 rounded-3xl p-6 sm:p-8" aria-labelledby="rec-h">
      <h2 id="rec-h" class="font-serif text-3xl font-semibold">Nagraj nowy głos</h2>
      <p class="mt-1 text-parchment-dim">Przeczytaj spokojnie, naturalnie, w cichym pokoju. Mikrofon blisko, bez muzyki w tle.</p>
      <blockquote class="mt-5 border-l-2 border-ember pl-5 font-serif text-2xl italic leading-relaxed">{{ READING }}</blockquote>
      <div class="mt-6 flex flex-wrap items-center gap-4">
        <button class="btn h-14 px-6 text-lg" :class="rec.recording.value ? 'bg-blood text-white' : 'btn-primary'" @click="toggleRecording">
          <template v-if="rec.recording.value"><Square class="size-5" /> Zakończ ({{ rec.seconds.value.toFixed(0) }} s)</template>
          <template v-else><Mic class="size-5" /> {{ sampleUrl ? 'Nagraj jeszcze raz' : 'Zacznij nagrywać' }}</template>
        </button>
        <div v-if="rec.recording.value" class="flex h-10 items-center gap-1" aria-hidden="true">
          <span v-for="i in 18" :key="i" class="w-1.5 rounded-full bg-blood transition-all duration-75" :style="{ height: `${8 + Math.max(0, rec.level.value * 40 - Math.abs(9 - i) * 2.5)}px` }" />
        </div>
        <audio v-if="sampleUrl" :src="sampleUrl" controls class="h-11" />
      </div>
      <form v-if="sample" class="mt-6 flex flex-wrap items-end gap-3" @submit.prevent="saveSample">
        <label class="min-w-60 flex-1">
          <span class="mb-1.5 block font-medium">Czyj to głos?</span>
          <input v-model="sampleName" class="field" maxlength="40" placeholder="np. Przemek, Ola, Babcia" />
        </label>
        <button class="btn btn-primary" :disabled="saving || !sampleName.trim()"><Save class="size-4" /> {{ saving ? 'Zapisuję…' : 'Zapisz głos' }}</button>
      </form>
    </section>

    <section class="mt-10" aria-labelledby="all-h">
      <h2 id="all-h" class="eyebrow mb-3">Wszystkie głosy</h2>
      <div class="grid gap-3 sm:grid-cols-2">
        <div v-for="v in [...clones, ...piper]" :key="v.id" class="panel flex items-center gap-3 rounded-2xl p-3">
          <span class="grid size-11 shrink-0 place-items-center rounded-xl" :class="v.kind === 'clone' ? 'bg-echo/15 text-echo' : 'bg-ember/15 text-ember'"><Circle class="size-4 fill-current" /></span>
          <div class="min-w-0 flex-1">
            <p class="truncate font-medium">{{ v.name }}</p>
            <p class="text-sm text-parchment-mute">{{ v.kind === 'clone' ? 'klon (Chatterbox, karta graficzna)' : 'syntetyczny (Piper, szybki)' }}</p>
          </div>
          <button class="btn btn-ghost size-11 px-0!" :aria-label="`Posłuchaj: ${v.name}`" :disabled="previewing !== null" @click="preview(v.id, { voice: v.id })">
            <LoaderCircle v-if="previewing === v.id" class="size-4 animate-spin" /><Play v-else class="size-4" />
          </button>
          <button v-if="v.deletable" class="btn size-11 px-0! text-parchment-mute hover:text-blood" :aria-label="`Usuń: ${v.name}`" @click="remove(v)"><Trash2 class="size-4" /></button>
        </div>
      </div>
      <p v-if="previewing?.startsWith('clone') && campaign?.liveClones === false" class="mt-3 text-sm text-parchment-mute">Odsłuch klonu na chwilę zwalnia kartę graficzną: pierwsze użycie trwa około 20 sekund.</p>
    </section>

    <section v-if="library.length" class="mt-10" aria-labelledby="lib-h">
      <h2 id="lib-h" class="eyebrow">Biblioteka głosów <span class="normal-case tracking-normal text-parchment-mute">({{ library.length }})</span></h2>
      <p class="mt-1 max-w-2xl text-sm text-parchment-dim">Prawdziwe polskie głosy z otwartych nagrań (VoxPopuli, LibriVox). Postacie dostają je same, według płci i wysokości głosu, a tu możesz ich posłuchać i przypisać ręcznie.</p>
      <div class="mt-4 flex flex-wrap gap-2">
        <button v-for="g in (['female', 'male'] as const)" :key="g" class="chip" :class="libGender === g ? 'border-ember! text-ember' : ''" :aria-pressed="libGender === g" @click="libGender = g">{{ g === 'female' ? 'Kobiety' : 'Mężczyźni' }}</button>
        <span class="mx-1 w-px self-stretch bg-parchment/10" aria-hidden="true" />
        <button v-for="r in REGISTERS" :key="r.id" class="chip" :class="libRegister === r.id ? 'border-ember! text-ember' : ''" :aria-pressed="libRegister === r.id" @click="libRegister = r.id">{{ r.label }}</button>
      </div>
      <div class="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <div v-for="v in libraryShown" :key="v.id" class="panel flex items-center gap-3 rounded-2xl p-2 pl-4">
          <p class="min-w-0 flex-1 truncate">{{ v.name }}</p>
          <button class="btn btn-ghost size-11 px-0!" :aria-label="`Posłuchaj: ${v.name}`" :disabled="previewing !== null" @click="preview(v.id, { voice: v.id })">
            <LoaderCircle v-if="previewing === v.id" class="size-4 animate-spin" /><Play v-else class="size-4" />
          </button>
        </div>
      </div>
    </section>

    <section class="mt-10" aria-labelledby="cast-h">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="cast-h" class="eyebrow">Obsada w kampanii</h2>
        <div v-if="campaigns.length" class="flex flex-wrap items-center gap-3">
          <label class="flex items-center gap-2">
            <span class="text-sm text-parchment-mute">Kampania</span>
            <select v-model="campaignId" class="field min-h-11 w-auto py-2">
              <option v-for="c in campaigns" :key="c.id" :value="c.id">{{ c.heroes.map((h) => h.name).join(' i ') || c.title }} · {{ c.title }}</option>
            </select>
          </label>
          <button v-if="library.length && campaign" class="btn btn-ghost" :disabled="casting" @click="recast">
            <LoaderCircle v-if="casting" class="size-4 animate-spin" /><Shuffle v-else class="size-4" /> Rozdaj głosy z biblioteki
          </button>
        </div>
      </div>
      <p v-if="campaign && !campaign.liveClones && (clones.length || library.length)" class="mb-3 flex gap-3 rounded-2xl border border-echo/30 bg-echo/5 p-4 text-sm text-parchment-dim">
        <Info class="mt-0.5 size-4 shrink-0 text-echo" />
        <span>Na tym komputerze klon i Mistrz Gry nie mieszczą się razem na karcie graficznej. Klon usłyszysz tutaj, a przy stole postać z klonem mówi zastępczym głosem syntetycznym, z tym samym tempem i wysokością. Klony zagrają w grze, gdy dostaną drugą kartę (ustawienie LIVE_CLONES).</span>
      </p>
      <p v-if="!campaigns.length" class="rounded-2xl bg-ink-850 p-6 text-parchment-mute">Najpierw rozpocznij kampanię, potem przypiszesz głosy postaciom.</p>
      <ul v-else-if="campaign" class="space-y-3">
        <li v-for="sp in campaign.speakers" :key="sp.id" class="panel grid gap-4 rounded-2xl p-4 sm:grid-cols-[auto_1fr_auto] sm:items-center">
          <div class="flex items-center gap-3">
            <img v-if="sp.portrait" :src="sp.portrait" :alt="sp.name" class="size-14 rounded-xl object-cover object-[50%_15%]" />
            <span v-else class="grid size-14 place-items-center rounded-xl bg-ember/15 font-serif text-2xl text-ember">N</span>
            <p class="w-36 font-serif text-xl font-semibold leading-tight">{{ sp.name }}</p>
          </div>
          <div class="grid gap-3 sm:grid-cols-[1.4fr_1fr_1fr]">
            <label>
              <span class="mb-1 block text-xs text-parchment-mute">Głos</span>
              <select class="field min-h-11 py-2" :value="campaign.voices[sp.id]?.voice" @change="assign(sp.id, { voice: ($event.target as HTMLSelectElement).value })">
                <optgroup v-if="clones.length" label="Klony"><option v-for="v in clones" :key="v.id" :value="v.id">{{ v.name }}</option></optgroup>
                <optgroup v-if="library.length" label="Biblioteka: kobiety"><option v-for="v in library.filter((x) => x.gender === 'female')" :key="v.id" :value="v.id">{{ v.name }}</option></optgroup>
                <optgroup v-if="library.length" label="Biblioteka: mężczyźni"><option v-for="v in library.filter((x) => x.gender === 'male')" :key="v.id" :value="v.id">{{ v.name }}</option></optgroup>
                <optgroup label="Syntetyczne"><option v-for="v in piper" :key="v.id" :value="v.id">{{ v.name }}</option></optgroup>
              </select>
            </label>
            <label>
              <span class="mb-1 block text-xs text-parchment-mute">Tempo {{ campaign.voices[sp.id]?.speed.toFixed(2) }}</span>
              <input type="range" min="0.7" max="1.4" step="0.02" class="h-11 w-full accent-ember" :value="campaign.voices[sp.id]?.speed" @change="assign(sp.id, { speed: Number(($event.target as HTMLInputElement).value) })" />
            </label>
            <label>
              <span class="mb-1 block text-xs text-parchment-mute">Wysokość {{ campaign.voices[sp.id]?.pitch }}</span>
              <input type="range" min="-6" max="6" step="1" class="h-11 w-full accent-ember" :value="campaign.voices[sp.id]?.pitch" @change="assign(sp.id, { pitch: Number(($event.target as HTMLInputElement).value) })" />
            </label>
          </div>
          <button class="btn btn-ghost" :disabled="previewing !== null" @click="preview(sp.id, campaign.voices[sp.id]!, sp.id === 'narrator' ? 'Za oknem gaśnie latarnia. Nikt nie wstaje od stołu.' : PREVIEW_LINE)">
            <LoaderCircle v-if="previewing === sp.id" class="size-4 animate-spin" /><Play v-else class="size-4" /> Posłuchaj
          </button>
        </li>
      </ul>
    </section>
  </main>
</template>
