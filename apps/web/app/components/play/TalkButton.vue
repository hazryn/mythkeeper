<script setup lang="ts">
import { Ear, EarOff, Hand, Keyboard, LoaderCircle, Mic, Send } from 'lucide-vue-next';

const props = defineProps<{
  busy?: boolean;
  disabled?: boolean;
  /** The line under the idle button; an empty one leaves the button to speak for itself (the line still shows the recording time). */
  hint?: string;
  compact?: boolean;
  /** Offer hands-free listening (only in play, where the table is a known voice). */
  openMic?: boolean;
  /** Why an open microphone holds its ear right now: the table is speaking or the GM is thinking. Sending one's own sentence does not hold it. */
  quiet?: 'speaking' | 'thinking' | null;
  /** What the text field asks for when empty. */
  placeholder?: string;
  /** One low row for the play screen: the side slot on the left, a smaller button in the middle, the mode switches as icons on the right. */
  inline?: boolean;
}>();
const emit = defineEmits<{ audio: [blob: Blob]; text: [text: string]; speech: [blob: Blob, level: number] }>();
const rec = useRecorder();
const toast = useToast();
const typing = ref(!rec.supported);
const mic = useOpenMic(
  computed(() => !!props.quiet || !!props.disabled),
  (blob, level) => emit('speech', blob, level),
);
const MODE_KEY = 'mk.micMode';
const handsFree = ref(false);

onMounted(() => {
  if (props.openMic && mic.supported && localStorage.getItem(MODE_KEY) === 'open') void setHandsFree(true);
});

async function setHandsFree(on: boolean) {
  if (on) {
    try {
      await mic.start();
      // Unmounted (another tab) while the microphone was starting.
      if (mic.phase.value === 'off') return;
      handsFree.value = true;
      typing.value = false;
      localStorage.setItem(MODE_KEY, 'open');
    } catch (e) {
      handsFree.value = false;
      // Do not retry on every visit to this screen.
      localStorage.setItem(MODE_KEY, 'push');
      const denied = e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      toast.error(denied ? 'Brak dostępu do mikrofonu. Zezwól na mikrofon w przeglądarce albo mów z przyciskiem.' : 'Ta przeglądarka nie umie słuchać bez przycisku. Mów z przyciskiem.');
    }
  } else {
    mic.stop();
    handsFree.value = false;
    localStorage.setItem(MODE_KEY, 'push');
  }
}

watch(mic.lost, (gone) => {
  if (!gone) return;
  handsFree.value = false;
  toast.error('Mikrofon się wyłączył. Włącz „Bez przycisku” jeszcze raz albo mów z przyciskiem.');
});

const earLabel = computed(() => {
  switch (mic.phase.value) {
    case 'starting':
      return 'Włączam mikrofon…';
    case 'hearing':
      return 'Słyszę cię…';
    case 'held':
      return props.quiet === 'thinking' ? 'Mistrz Gry myśli…' : 'Mistrz Gry mówi, czekam';
    case 'paused':
      return 'Wstrzymane. Dotknij, by słuchać';
    default:
      return 'Słucham. Mów, co robisz';
  }
});
const text = ref('');
const toggled = ref(false);
let downAt = 0;

async function down(e: PointerEvent) {
  if (props.disabled || props.busy) return;
  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  if (rec.recording.value) return;
  downAt = performance.now();
  toggled.value = false;
  try {
    await rec.start();
    if ('vibrate' in navigator) navigator.vibrate(15);
  } catch {
    toast.error('Brak dostępu do mikrofonu. Zezwól na mikrofon w przeglądarce albo pisz.');
    typing.value = true;
  }
}

async function up() {
  if (!rec.recording.value) return;
  // A quick tap switches to tap-to-start / tap-to-stop, for people who do not like holding.
  if (performance.now() - downAt < 350 && !toggled.value) {
    toggled.value = true;
    return;
  }
  await finish();
}

async function finish() {
  toggled.value = false;
  const seconds = rec.seconds.value;
  const blob = await rec.stop();
  if (!blob || seconds < 0.5) return;
  emit('audio', blob);
}

function submit() {
  const t = text.value.trim();
  if (!t) return;
  emit('text', t);
  text.value = '';
}
</script>

<template>
  <div :class="inline ? 'flex w-full items-center gap-3' : 'flex flex-col items-center gap-3'">
    <div v-if="inline" class="flex w-16 shrink-0 justify-start"><slot name="side" /></div>
    <div :class="inline ? 'flex min-w-0 flex-1 flex-col items-center gap-1' : 'contents'">
    <template v-if="handsFree">
      <button
        class="relative grid place-items-center rounded-full border transition duration-300"
        :class="[
          inline ? 'size-16' : compact ? 'size-20' : 'size-28',
          mic.phase.value === 'hearing' ? 'border-ember bg-ember/25 text-ember-bright' : mic.phase.value === 'listening' ? 'border-ember/50 bg-ember/10 text-ember' : 'border-parchment/15 bg-ink-900/60 text-parchment-mute',
        ]"
        :aria-pressed="mic.phase.value !== 'paused'"
        :aria-label="mic.phase.value === 'paused' ? 'Wznów słuchanie' : 'Wstrzymaj słuchanie'"
        @click="mic.togglePause()"
      >
        <span
          v-if="mic.phase.value === 'listening' || mic.phase.value === 'hearing'"
          class="pointer-events-none absolute inset-0 rounded-full border-2 border-ember/50 transition-transform duration-100"
          :style="{ transform: `scale(${1.04 + mic.level.value * 0.4})`, opacity: 0.25 + mic.level.value * 0.75 }"
        />
        <LoaderCircle v-if="mic.phase.value === 'starting' || (mic.phase.value === 'held' && quiet === 'thinking')" :class="inline ? 'size-8' : 'size-10'" class="animate-spin" />
        <EarOff v-else-if="mic.phase.value === 'paused'" :class="inline ? 'size-8' : 'size-10'" />
        <Ear v-else :class="inline ? 'size-8' : 'size-10'" />
      </button>
      <p class="text-center text-parchment-mute" :class="inline ? 'min-h-4 text-xs' : 'h-5 text-sm'" aria-live="polite">{{ earLabel }}</p>
    </template>
    <template v-else-if="!typing">
      <button
        class="relative grid touch-none place-items-center rounded-full transition duration-200 disabled:opacity-40"
        :class="[inline ? 'size-16' : compact ? 'size-20' : 'size-28', rec.recording.value ? 'scale-110 bg-blood text-white' : 'bg-gradient-to-b from-ember-bright to-ember text-ink-950 shadow-[0_10px_40px_-8px] shadow-ember/60']"
        :disabled="disabled || busy"
        :aria-pressed="rec.recording.value"
        aria-label="Przytrzymaj i mów"
        @pointerdown="down"
        @pointerup="up"
        @pointercancel="up"
        @contextmenu.prevent
      >
        <span v-if="rec.recording.value" class="absolute inset-0 rounded-full border-4 border-blood/60" :style="{ transform: `scale(${1.08 + rec.level.value * 0.45})`, opacity: 0.4 + rec.level.value }" />
        <LoaderCircle v-if="busy" :class="inline ? 'size-8' : 'size-11'" class="animate-spin" />
        <Mic v-else :class="inline ? 'size-8' : 'size-11'" />
      </button>
      <p class="text-center text-parchment-mute" :class="inline ? 'min-h-4 text-xs' : 'h-5 text-sm'" aria-live="polite">
        <template v-if="rec.recording.value">{{ toggled ? 'Nagrywam, dotknij, by wysłać' : 'Mów, puść, by wysłać' }} · {{ rec.seconds.value.toFixed(0) }} s</template>
        <template v-else-if="busy">Mistrz Gry słucha…</template>
        <template v-else>{{ hint ?? 'Przytrzymaj i mów' }}</template>
      </p>
    </template>
    <form v-else class="flex w-full gap-2" @submit.prevent="submit">
      <label class="sr-only" for="say-text">Co robisz?</label>
      <input id="say-text" v-model="text" class="field flex-1" :placeholder="placeholder ?? 'Co robisz?'" maxlength="600" enterkeyhint="send" autocomplete="off" />
      <button class="btn btn-primary w-12 px-0!" :disabled="busy || disabled || !text.trim()" aria-label="Wyślij"><Send class="size-5" /></button>
    </form>
    </div>
    <div :class="inline ? 'flex w-16 shrink-0 flex-col items-end' : 'flex flex-wrap items-center justify-center'">
      <button
        v-if="openMic && mic.supported"
        class="flex min-h-11 items-center gap-1.5 text-sm text-parchment-mute hover:text-parchment"
        :class="inline ? 'min-w-11 justify-center' : 'px-3'"
        :aria-label="inline ? (handsFree ? 'Z przyciskiem' : 'Bez przycisku') : undefined"
        :title="inline ? (handsFree ? 'Z przyciskiem' : 'Bez przycisku') : undefined"
        @click="setHandsFree(!handsFree)"
      >
        <template v-if="handsFree"><Hand :class="inline ? 'size-5' : 'size-4'" /><template v-if="!inline"> Z przyciskiem</template></template>
        <template v-else><Ear :class="inline ? 'size-5' : 'size-4'" /><template v-if="!inline"> Bez przycisku</template></template>
      </button>
      <button
        v-if="rec.supported"
        class="flex min-h-11 items-center gap-1.5 text-sm text-parchment-mute hover:text-parchment"
        :class="inline ? 'min-w-11 justify-center' : 'px-3'"
        :aria-label="inline ? (typing ? 'Wolę mówić' : 'Wolę pisać') : undefined"
        :title="inline ? (typing ? 'Wolę mówić' : 'Wolę pisać') : undefined"
        @click="
          handsFree && setHandsFree(false);
          typing = !typing;
        "
      >
        <template v-if="typing"><Mic :class="inline ? 'size-5' : 'size-4'" /><template v-if="!inline"> Wolę mówić</template></template>
        <template v-else><Keyboard :class="inline ? 'size-5' : 'size-4'" /><template v-if="!inline"> Wolę pisać</template></template>
      </button>
    </div>
  </div>
</template>
