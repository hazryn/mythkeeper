<script setup lang="ts">
import type { NarrationSegmentEvent, SeatNo, TranscriptLine, WikiIndex } from '@mythkeeper/engine';
import { BookOpen, Flame, Hand, Library, Map as MapIcon, MessageCircle, User, Users } from 'lucide-vue-next';

const route = useRoute();
const id = route.params.id as string;
const seatNo = Number(route.params.seat) as SeatNo;
const api = useApi();
const toast = useToast();
const { confirm } = useConfirm();
const { state, error, on } = useGame(id, 'player', seatNo);
const say = useSay(id, seatNo);
useWakeLock();

const seat = computed(() => state.value?.seats.find((s) => s.seatNo === seatNo) ?? null);
const hero = computed(() => seat.value?.hero ?? null);
const ruleset = useRuleset(toRef(() => state.value?.rulesetId));
const tab = ref<'act' | 'hero' | 'journal' | 'map' | 'people'>('act');
// Wiki pages this table unlocked (people met, places visited) that this phone has not opened yet: counted whenever the journal tab opens.
const wikiNew = ref(0);
watch([tab, () => state.value?.worldId], async ([t, world]) => {
  if (t !== 'journal' || !world) return;
  try {
    const index = await api.get<WikiIndex>(`/wiki/${world}?campaign=${id}`);
    wikiNew.value = useWikiSeen(world, id).unseen(index.pages.map((p) => p.id)).length;
  } catch {
    wikiNew.value = 0;
  }
});
// Places that carry a mark of the heroes, the current one first.
const marked = computed(() => [...(state.value?.map?.places ?? [])].filter((p) => p.notes.length || p.history.length).sort((a, b) => Number(b.current) - Number(a.current)));
const tabs = computed(() => [
  { id: 'act' as const, label: 'Akcja', icon: MessageCircle },
  { id: 'hero' as const, label: 'Postać', icon: User },
  { id: 'journal' as const, label: 'Dziennik', icon: BookOpen },
  ...(state.value?.map || state.value?.worldMap ? [{ id: 'map' as const, label: 'Mapa', icon: MapIcon }] : []),
  { id: 'people' as const, label: 'Relacje', icon: Users },
]);
const thinking = ref(false);
/** The map tab shows the great map of the world or the drawn map of this story's surroundings. */
const mapScope = ref<'world' | 'local'>('world');
const worldPick = ref<string | null>(null);
const worldPlace = computed(() => state.value?.worldMap?.places.find((p) => p.id === worldPick.value) ?? null);
const suggestions = ref<string[]>([]);
const secretsKey = `mk-secrets-${id}-${seatNo}`;
const secrets = ref<string[]>(JSON.parse(localStorage.getItem(secretsKey) ?? '[]'));
const starting = ref(false);

watch(
  () => state.value?.suggestions?.[String(seatNo)],
  (s) => {
    if (s) suggestions.value = s;
  },
  { immediate: true },
);
on('suggestions', (e) => e.seatNo === seatNo && (suggestions.value = e.items));
on('gm.thinking', (e) => (thinking.value = e.thinking));
// The TV reports its voice, so an open microphone here does not pick it up and send it back as our words.
const tableSpeaking = ref(false);
// The heroes went on in a new story: this phone follows them, with a full load so nothing of the old table lingers. The state carries it too, for a phone that slept through the event.
function follow(next: string | null | undefined) {
  if (next) window.location.assign(`/play/${next}/${seatNo}`);
}
on('campaign.sequel', (e) => follow(e.id));
watch(() => state.value?.sequelId, follow, { immediate: true });
// After the epilogue the phone shows the end until the table chooses what comes next.
const ended = computed(() => !!state.value?.finale && !state.value.lingering);
const myFate = computed(() => state.value?.finale?.fates.find((f) => f.hero === hero.value?.name)?.text ?? null);
on('table.speaking', (e) => (tableSpeaking.value = e.speaking));
on('private.message', (e) => {
  if (e.seatNo !== seatNo) return;
  secrets.value = [...secrets.value, e.text];
  localStorage.setItem(secretsKey, JSON.stringify(secrets.value));
  toast.secret(e.text);
  if ('vibrate' in navigator) navigator.vibrate([40, 60, 40]);
});
on('hero.changed', (e) => {
  if (e.seatNo !== seatNo) return;
  if (e.delta < 0) {
    toast.error(e.hp <= 0 ? 'Padasz. Jesteś na krawędzi.' : `Tracisz ${-e.delta} zdrowia.`, e.reason === 'rana' || e.reason === 'leczenie' || e.reason === 'odpoczynek' ? undefined : e.reason);
    if ('vibrate' in navigator) navigator.vibrate(e.hp <= 0 ? [120, 80, 220] : [90]);
  } else {
    toast.success(`Odzyskujesz ${e.delta} zdrowia.`);
  }
});
on('hero.levelup', (e) => {
  if (e.seatNo !== seatNo) return;
  toast.success(`+${e.hpGain} do zdrowia i ${e.points} pkt do rozdania w zakładce Postać. Za: ${e.reason}.`, `Awans na poziom ${e.level}`);
  navigator.vibrate?.([60, 40, 60, 40, 120]);
});
on('chapter.started', (e) => toast.info(e.objective ?? e.title, e.objective ? e.title : undefined));
on('day.changed', (e) => toast.info(e.feast ? `Dziś ${e.feast}.` : 'Mija czas.', e.label));
on('error', (e) => toast.error(e.message));

// Lines of the narration as the TV reads them: the state brings the transcript only once the turn is over, and a roll holds it back until the table has heard it.
const waiting = new Map<string, NarrationSegmentEvent>();
const live = ref<TranscriptLine[]>([]);
on('narration.segment', (seg) => waiting.set(`${seg.turnId}:${seg.seq}`, seg));
on('narration.shown', (e) => {
  const shown = [...waiting.values()].filter((seg) => seg.turnId === e.turnId && seg.seq <= e.seq).sort((a, b) => a.seq - b.seq);
  for (const seg of shown) {
    waiting.delete(`${seg.turnId}:${seg.seq}`);
    live.value = [...live.value, { id: -Date.now() - seg.seq, turnId: seg.turnId, seq: seg.seq, speaker: seg.speaker, speakerName: seg.speakerName, portrait: seg.portrait, text: seg.text, audioUrl: seg.audioUrl, createdAt: new Date().toISOString() }];
  }
});
// Once the state carries a line, its live copy goes.
watch(
  () => state.value?.transcript,
  (t) => {
    if (!t || !live.value.length) return;
    const stored = new Set(t.map((x) => `${x.turnId}:${x.seq}`));
    live.value = live.value.filter((x) => !stored.has(`${x.turnId}:${x.seq}`));
  },
);
const recent = computed(() => {
  const stored = (state.value?.transcript ?? []).filter((t) => t.speaker !== 'system');
  const have = new Set(stored.map((x) => `${x.turnId}:${x.seq}`));
  return [...stored, ...live.value.filter((x) => !have.has(`${x.turnId}:${x.seq}`))].slice(-8);
});
const hpPct = computed(() => (hero.value ? (hero.value.sheet.hp / hero.value.sheet.hpMax) * 100 : 0));
const otherWaiting = computed(() => !!state.value?.seats.some((s) => s.playerName && !s.hero));
const busy = computed(() => !!state.value?.busy || thinking.value);
const fighting = computed(() => !!state.value?.encounter && !!hero.value);

// Keep the newest line in view while the story is being told. Separate sources, not one getter returning a fresh array: that one fired on every state update (a tone change in the lobby, a broadcast) and dragged the page to the bottom.
watch(
  [() => recent.value.at(-1)?.id, tab, thinking],
  async () => {
    if (tab.value !== 'act' || state.value?.phase !== 'playing') return;
    await nextTick();
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  },
);

// The other tabs open at their top, not at the story's scroll position.
watch(tab, async (t) => {
  if (t === 'act') return;
  await nextTick();
  window.scrollTo({ top: 0 });
});

async function start() {
  starting.value = true;
  try {
    await api.post(`/campaigns/${id}/start`);
  } catch (e) {
    toast.error((e as Error).message);
  } finally {
    starting.value = false;
  }
}

async function stopScene() {
  const ok = await confirm({
    title: 'Zatrzymać tę scenę?',
    text: 'Mistrz Gry przerwie wątek bez pytań i przeniesie opowieść gdzie indziej. Nikt nie musi się tłumaczyć.',
    confirmLabel: 'Tak, zmieńmy scenę',
  });
  if (!ok) return;
  try {
    await api.post(`/campaigns/${id}/stop-scene`, { seatNo });
    toast.info('Scena się zmienia.');
  } catch (e) {
    toast.error((e as Error).message);
  }
}

const spending = ref(false);
async function spend(kind: string, key: string) {
  spending.value = true;
  try {
    await api.post(`/campaigns/${id}/seats/${seatNo}/spend`, { kind, key });
    navigator.vibrate?.(30);
  } catch (e) {
    toast.error((e as Error).message);
  } finally {
    spending.value = false;
  }
}

async function reroll() {
  try {
    await api.post(`/campaigns/${id}/seats/${seatNo}/portrait`);
  } catch (e) {
    toast.error((e as Error).message);
  }
}

function onJoined() {
  void api.get(`/campaigns/${id}`).then((s) => (state.value = s as never));
}

useHead({ title: () => (hero.value ? `${hero.value.name} · Mythkeeper` : 'Mythkeeper') });
</script>

<template>
  <div class="min-h-dvh bg-ink-950">
    <div v-if="error && !state" class="grid min-h-dvh place-items-center p-8 text-center">
      <div>
        <p class="font-serif text-3xl">{{ error }}</p>
        <NuxtLink to="/" class="btn btn-ghost mt-6">Na start</NuxtLink>
      </div>
    </div>
    <div v-else-if="!state" class="grid min-h-dvh place-items-center"><img src="/icon.svg" alt="Wczytuję" class="size-14 animate-flicker" /></div>

    <PlayJoin v-else-if="!seat?.playerName" :campaign-id="id" :seat-no="seatNo" :title="state.title" :cover="state.cover" @joined="onJoined" />

    <!-- The end of the story: the epilogue and this hero's fate, while the table chooses what comes next. -->
    <main v-else-if="ended" class="mx-auto flex min-h-dvh max-w-lg flex-col justify-center px-6 py-10 text-center">
      <p class="eyebrow text-ember!">Koniec opowieści</p>
      <h1 class="mt-2 font-serif text-4xl font-semibold">{{ state.title }}</h1>
      <p class="mt-5 font-serif text-lg italic leading-relaxed text-parchment">{{ state.finale!.epilogue }}</p>
      <div v-if="hero && myFate" class="panel mt-8 flex items-center gap-4 rounded-3xl p-4 text-left">
        <img v-if="hero.portrait" :src="hero.portrait" :alt="hero.name" class="size-16 shrink-0 rounded-full object-cover ring-2 ring-ember/50" />
        <div>
          <p class="font-serif text-xl font-semibold text-ember">{{ hero.name }}</p>
          <p class="mt-1 leading-snug text-parchment-dim">{{ myFate }}</p>
        </div>
      </div>
      <NuxtLink :to="`/kronika/${id}`" class="btn btn-ghost mt-6 self-center">Cała kronika przygody</NuxtLink>
      <p class="mt-6 text-sm text-parchment-mute">Co dalej, wybieracie na stole. Jeśli bohaterowie ruszą w kolejną przygodę, ten telefon pójdzie za nimi sam.</p>
    </main>

    <!-- Lobby: session zero on the phone. -->
    <main v-else-if="state.phase === 'lobby'" class="mx-auto max-w-lg px-5 pb-10 pt-[max(1.5rem,env(safe-area-inset-top))]">
      <p class="eyebrow text-ember!">Miejsce {{ seatNo }} · {{ seat.playerName }}</p>
      <h1 class="mt-1 font-serif text-4xl font-semibold">{{ state.title }}</h1>
      <p class="mt-2 text-parchment-dim">{{ seat.hero ? 'Gdy wszyscy usiądą przy stole, ruszamy od razu z opowieścią.' : 'Gdy wszyscy usiądą przy stole, zaczynamy od stworzenia bohaterów.' }}</p>
      <ul class="mt-6 space-y-2">
        <li v-for="s in state.seats" :key="s.seatNo" class="flex items-center gap-3 rounded-2xl bg-ink-850 px-4 py-3">
          <img v-if="s.hero?.portrait" :src="s.hero.portrait" :alt="s.hero.name" class="size-10 rounded-full object-cover ring-1 ring-ember/40" />
          <span class="flex-1">Miejsce {{ s.seatNo }}<span v-if="s.hero" class="block font-serif text-lg font-semibold leading-tight text-ember">{{ s.hero.name }} wraca</span></span>
          <span :class="s.playerName ? 'text-moss' : 'text-parchment-mute'">{{ s.playerName ?? 'czeka na gracza' }}</span>
        </li>
      </ul>
      <button class="btn btn-primary mt-6 h-14 w-full text-lg" :disabled="starting" @click="start"><Flame class="size-5" /> {{ starting ? 'Rozpalam…' : 'Wszyscy są, zaczynamy' }}</button>
    </main>

    <!-- Hero creation interview. -->
    <main v-else-if="state.phase === 'creation'" class="mx-auto flex min-h-dvh max-w-lg flex-col px-5 pt-[max(1rem,env(safe-area-inset-top))]">
      <PlayCreator
        class="flex-1"
        :creator="seat.creator"
        :hero="hero"
        :ruleset="ruleset"
        :busy="busy"
        :sending="say.sending.value"
        :other-waiting="otherWaiting"
        @option="say.sendOption"
        @audio="say.sendAudio"
        @text="say.sendText"
        @reroll="reroll"
      />
    </main>

    <!-- A late arrival: the story is under way, this player makes a hero first and walks in when ready. -->
    <main v-else-if="state.phase === 'playing' && (!hero || seat.creator?.ready === false)" class="mx-auto flex min-h-dvh max-w-lg flex-col px-5 pt-[max(1rem,env(safe-area-inset-top))]">
      <p class="eyebrow text-ember!">Dosiadasz się do trwającej opowieści</p>
      <PlayCreator
        class="flex-1"
        :creator="seat.creator"
        :hero="hero"
        :ruleset="ruleset"
        :busy="busy"
        :sending="say.sending.value"
        :other-waiting="false"
        @option="say.sendOption"
        @audio="say.sendAudio"
        @text="say.sendText"
        @reroll="reroll"
      />
    </main>

    <!-- Bond question. -->
    <main v-else-if="state.phase === 'bond'" class="mx-auto flex min-h-dvh max-w-lg flex-col px-5 pt-[max(1.5rem,env(safe-area-inset-top))]">
      <p class="eyebrow text-ember!">Ostatnie pytanie przed drogą</p>
      <h1 class="mt-2 font-serif text-3xl font-semibold leading-tight">{{ state.bondQuestion }}</h1>
      <p class="mt-3 text-parchment-dim">Wystarczy, że odpowie jedno z was. Możecie się naradzić.</p>
      <button class="chip mt-5 self-start border-echo/40! text-echo" :disabled="busy || say.sending.value" @click="say.sendOption('surprise')">Niech Mistrz Gry to wymyśli</button>
      <div class="mt-auto pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-8">
        <PlayTalkButton :busy="busy || say.sending.value" @audio="say.sendAudio" @text="say.sendText" />
      </div>
    </main>

    <!-- Play. -->
    <div v-else class="mx-auto flex min-h-dvh max-w-lg flex-col">
      <header v-if="hero" class="sticky top-0 z-20 flex items-center gap-3 border-b border-parchment/8 bg-ink-950/90 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur">
        <img :src="hero.portrait ?? ''" :alt="hero.name" class="size-12 rounded-xl object-cover" />
        <div class="min-w-0 flex-1">
          <p class="truncate font-serif text-xl font-semibold leading-tight">{{ hero.name }}</p>
          <div class="mt-1 flex items-center gap-2">
            <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-800"><div class="h-full rounded-full bg-blood transition-all duration-700" :style="{ width: `${hpPct}%` }" /></div>
            <span class="text-xs tabular-nums text-parchment-dim">{{ hero.sheet.hp }}/{{ hero.sheet.hpMax }}</span>
            <span class="text-xs" :class="hero.sheet.hp <= 0 ? 'font-bold text-blood' : 'text-parchment-mute'">{{ hero.condition }}</span>
          </div>
        </div>
        <button class="grid size-11 place-items-center rounded-xl border border-parchment/12 text-parchment-dim" aria-label="Stop, zmieńmy scenę" title="Stop, zmieńmy scenę" @click="stopScene"><Hand class="size-5" /></button>
      </header>

      <main class="flex-1 px-5 pt-4" :class="tab === 'act' ? (fighting ? 'pb-[30rem]' : 'pb-[19rem]') : 'pb-24'">
        <template v-if="tab === 'act'">
          <p class="eyebrow mb-3">{{ state.location?.name }}<template v-if="state.date"> · {{ state.date.label }}</template><template v-if="state.clock"> · {{ state.clock }}</template><template v-else-if="state.location?.timeOfDay"> · {{ state.location.timeOfDay }}</template></p>
          <p v-if="state.date?.feast || state.date?.coming" class="-mt-2 mb-3 text-sm text-ember-bright">{{ state.date.feast ? `Dziś ${state.date.feast.name}` : `${state.date.coming!.inDays === 1 ? 'Jutro' : `Za ${state.date.coming!.inDays} dni`} ${state.date.coming!.name}` }}</p>
          <ol class="space-y-3">
            <li v-for="t in recent" :key="t.id" class="animate-rise" :class="t.speaker.startsWith('seat:') ? 'ml-8 rounded-2xl rounded-tr-sm bg-ember/10 px-4 py-2.5' : ''">
              <p v-if="t.speaker !== 'narrator'" class="text-xs font-bold uppercase tracking-widest" :class="t.speaker.startsWith('seat:') ? 'text-ember' : 'text-echo'">{{ t.speakerName }}</p>
              <p :class="t.speaker === 'narrator' ? 'font-serif text-lg italic leading-snug text-parchment-dim' : 'leading-snug'">{{ t.text }}</p>
            </li>
          </ol>
          <p v-if="thinking" class="mt-4 flex items-center gap-2 font-serif italic text-parchment-mute"><img src="/icon.svg" alt="" class="size-5 animate-flicker" />Mistrz Gry myśli…</p>
        </template>
        <PlaySheet v-else-if="tab === 'hero' && hero" :hero="hero" :ruleset="ruleset" :spending="spending" :campaign-id="id" :world-id="state.worldId" @spend="spend" />
        <template v-else-if="tab === 'journal'">
          <NuxtLink :to="{ path: `/wiki/${state.worldId}`, query: { c: id } }" class="panel mb-4 flex min-h-14 items-center gap-3 rounded-2xl px-4 py-3"><Library class="size-5 text-ember" /><span><span class="block font-medium">Wiki świata<span v-if="wikiNew" class="ml-2 rounded-full bg-ember px-2 py-0.5 text-xs font-bold text-ink-950">{{ wikiNew }} {{ wikiNew === 1 ? 'nowa' : wikiNew < 5 ? 'nowe' : 'nowych' }}</span></span><span class="block text-sm text-parchment-mute">Krainy, ludy, wierzenia i to, kogo już poznaliście</span></span></NuxtLink>
          <PlayGoals :goals="state.goals ?? []" />
          <PlayStanding :standing="state.standing" :world-id="state.worldId" :campaign-id="id" />
          <PlayEvening v-if="state.phase === 'playing'" :campaign-id="id" :busy="state.busy" />
          <PlayJournal :journal="state.journal" :seat-no="seatNo" :secrets="secrets" />
        </template>
        <template v-else-if="tab === 'map' && (state.map || state.worldMap)">
          <div v-if="state.map && state.worldMap" class="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-ink-850 p-1" role="tablist" aria-label="Która mapa">
            <button v-for="o in [{ id: 'world', label: state.worldName }, { id: 'local', label: 'Okolica' }] as const" :key="o.id" type="button" role="tab" :aria-selected="mapScope === o.id" class="min-h-11 rounded-lg text-sm font-medium transition-colors" :class="mapScope === o.id ? 'bg-ink-700 text-ember' : 'text-parchment-mute'" @click="mapScope = o.id">{{ o.label }}</button>
          </div>
          <template v-if="state.worldMap && (mapScope === 'world' || !state.map)">
            <CommonWorldMap :map="state.worldMap" class="h-[calc(100dvh-15rem)] min-h-80" @select="worldPick = $event" />
            <div v-if="worldPlace" class="panel mt-3 rounded-2xl p-4" aria-live="polite">
              <p class="font-serif text-xl font-semibold" :class="worldPlace.current ? 'text-ember' : ''">{{ worldPlace.name }}<span v-if="worldPlace.current" class="ml-2 align-middle text-xs font-normal text-ember">tu jesteście</span></p>
              <p class="mt-1 text-parchment-dim">{{ worldPlace.about }}</p>
              <NuxtLink :to="{ path: `/wiki/${state.worldId}/${worldPlace.id}`, query: { c: id } }" class="mt-2 inline-flex min-h-11 items-center gap-2 text-ember"><Library class="size-4" /> Czytaj w wiki</NuxtLink>
            </div>
            <p v-else class="mt-3 text-sm text-parchment-mute">Przesuwaj palcem, rozsuwaj dwoma, żeby przybliżyć. Mgła ustępuje tam, gdzie już byliście; stuknij miejsce, żeby o nim przeczytać.</p>
          </template>
          <template v-else-if="state.map">
          <CommonMap :map="state.map" />
          <p class="mt-3 text-sm text-parchment-mute">Pełne kropki: tu już byliście. Puste: o tych miejscach tylko słyszeliście. Reszta kryje się we mgle.</p>
          <section v-if="marked.length" class="mt-6" aria-labelledby="marks">
            <h3 id="marks" class="eyebrow mb-2">Historia miejsc</h3>
            <dl class="space-y-3">
              <div v-for="p in marked" :key="p.id" class="panel rounded-2xl p-4">
                <dt class="font-serif text-lg font-semibold" :class="p.current ? 'text-ember' : ''">{{ p.name }}</dt>
                <dd v-for="(n, i) in p.notes" :key="`n${i}`" class="mt-1 text-parchment-dim">{{ n }}</dd>
                <dd v-for="(e, i) in p.history" :key="`h${i}`" class="mt-1 flex gap-2" :class="e.kind === 'milestone' ? 'font-semibold text-ember-bright' : 'text-parchment-dim'">
                  <span aria-hidden="true" class="text-parchment-mute">{{ e.kind === 'milestone' ? '✦' : e.kind === 'quest' ? '→' : '•' }}</span>{{ e.text }}
                </dd>
              </div>
            </dl>
          </section>
          </template>
        </template>
        <PlayRelations v-else-if="tab === 'people'" :npcs="state.npcs" :seat="seatNo" />
      </main>

      <div class="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-lg bg-gradient-to-t from-ink-950 from-80% to-ink-950/0 pt-10">
        <div v-show="tab === 'act'" class="px-5">
          <div v-if="seat?.away" class="panel mb-3 rounded-2xl p-4 text-center" role="status">
            <p class="font-serif text-xl italic">Twój bohater odpoczywa poza opowieścią.</p>
            <p class="mt-1 text-sm text-parchment-mute">Postać czeka nietknięta. Przywrócić ją można w ustawieniach na ekranie stołu.</p>
          </div>
          <PlayCombat v-else-if="fighting" class="mb-3" :encounter="state.encounter!" :hero="hero!" :seats="state.seats" :disabled="say.sending.value" @act="say.sendText" />
          <div v-else-if="suggestions.length && !busy" class="mb-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
            <button v-for="s in suggestions" :key="s" class="chip shrink-0 text-sm" :disabled="say.sending.value" @click="say.sendText(s)">{{ s }}</button>
          </div>
          <PlayTalkButton
            v-if="!seat?.away"
            compact
            open-mic
            :quiet="tableSpeaking ? 'speaking' : thinking ? 'thinking' : null"
            :busy="say.sending.value"
            :hint="busy ? 'Możesz mówić, poczekam na swoją kolej' : 'Przytrzymaj i powiedz, co robisz'"
            @audio="say.sendAudio"
            @text="say.sendText"
            @speech="say.sendSpeech"
          />
        </div>
        <nav class="mt-2 grid border-t border-parchment/8 bg-ink-900 pb-[env(safe-area-inset-bottom)]" :style="{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }" aria-label="Zakładki">
          <button v-for="t in tabs" :key="t.id" class="flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs transition-colors" :class="tab === t.id ? 'text-ember' : 'text-parchment-mute'" :aria-current="tab === t.id ? 'page' : undefined" @click="tab = t.id">
            <component :is="t.icon" class="size-5" />{{ t.label }}
          </button>
        </nav>
      </div>
    </div>
  </div>
</template>
