import type { NarrationSegmentEvent } from '@mythkeeper/engine';

interface Layer {
  el: HTMLAudioElement;
  gain: GainNode;
  src: string;
  retired: boolean;
}

const FADE = 2.5;
const MUSIC_LEVEL = 0.32;
const AMBIENCE_LEVEL = 0.55;
const DUCK_MUSIC = 0.35;
const DUCK_AMBIENCE = 0.6;

/**
 * Everything the TV plays: background music and ambience (looped, crossfaded on location changes), one-shot effects, and the narration queue. Voice lines play strictly in order; music ducks under them. Subtitles follow `current`. Browsers only allow sound after a user gesture, so the table shows a "turn on sound" button until `unlocked`.
 */
export function useAudioDirector() {
  const unlocked = ref(false);
  const muted = ref(false);
  const current = shallowRef<NarrationSegmentEvent | null>(null);
  const queueLength = ref(0);
  const speaking = computed(() => current.value !== null);

  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let music: Layer | null = null;
  let ambience: Layer | null = null;
  let wanted: { music?: string; ambience?: string } = {};
  const queue: NarrationSegmentEvent[] = [];
  let playing = false;
  let hold: Promise<void> = Promise.resolve();
  const voice = typeof Audio !== 'undefined' ? new Audio() : null;

  function ensureCtx(): AudioContext {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.connect(ctx.destination);
      if (voice) {
        voice.crossOrigin = 'anonymous';
        const node = ctx.createMediaElementSource(voice);
        const g = ctx.createGain();
        g.gain.value = 1.15;
        node.connect(g).connect(master);
      }
    }
    return ctx;
  }

  async function unlock() {
    const c = ensureCtx();
    await c.resume();
    unlocked.value = true;
    if (wanted.music) setMusic(wanted.music);
    if (wanted.ambience) setAmbience(wanted.ambience);
  }

  function makeLayer(src: string, level: number): Layer {
    const c = ensureCtx();
    const el = new Audio(src);
    el.crossOrigin = 'anonymous';
    el.loop = true;
    const gain = c.createGain();
    gain.gain.value = 0;
    c.createMediaElementSource(el).connect(gain).connect(master!);
    const layer: Layer = { el, gain, src, retired: false };
    // A TV browser may pause a looping track when another sound starts (a media session taking the audio focus): the music comes back on its own.
    el.addEventListener('pause', () => {
      if (!layer.retired) setTimeout(() => !layer.retired && el.paused && void el.play().catch(() => undefined), 300);
    });
    void el.play().catch(() => undefined);
    gain.gain.linearRampToValueAtTime(level * duckFactor(level === MUSIC_LEVEL ? DUCK_MUSIC : DUCK_AMBIENCE), c.currentTime + FADE);
    return layer;
  }

  function retire(layer: Layer | null) {
    if (!layer || !ctx) return;
    layer.retired = true;
    layer.gain.gain.cancelScheduledValues(ctx.currentTime);
    layer.gain.gain.setValueAtTime(layer.gain.gain.value, ctx.currentTime);
    layer.gain.gain.linearRampToValueAtTime(0, ctx.currentTime + FADE);
    setTimeout(() => {
      layer.el.pause();
      layer.el.src = '';
    }, FADE * 1000 + 200);
  }

  function duckFactor(duck: number) {
    return speaking.value ? duck : 1;
  }

  function setMusic(src: string | null) {
    wanted.music = src ?? undefined;
    if (!unlocked.value || music?.src === src) return;
    retire(music);
    music = src ? makeLayer(src, MUSIC_LEVEL) : null;
  }

  function setAmbience(src: string | null) {
    wanted.ambience = src ?? undefined;
    if (!unlocked.value || ambience?.src === src) return;
    retire(ambience);
    ambience = src ? makeLayer(src, AMBIENCE_LEVEL) : null;
  }

  function duck(on: boolean) {
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const [layer, level, d] of [
      [music, MUSIC_LEVEL, DUCK_MUSIC],
      [ambience, AMBIENCE_LEVEL, DUCK_AMBIENCE],
    ] as const) {
      if (!layer) continue;
      layer.gain.gain.cancelScheduledValues(t);
      layer.gain.gain.setValueAtTime(layer.gain.gain.value, t);
      layer.gain.gain.linearRampToValueAtTime(level * (on ? d : 1), t + (on ? 0.4 : 1.6));
    }
  }

  // Effects are decoded once and played as buffers inside the page's own audio graph: a new <audio> element per effect could take the audio focus from the music (a TV browser then pauses it) and every one of them stayed connected to the graph.
  const buffers = new Map<string, Promise<AudioBuffer | null>>();
  function buffer(src: string): Promise<AudioBuffer | null> {
    let b = buffers.get(src);
    if (!b) {
      const c = ensureCtx();
      b = fetch(src)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((data) => c.decodeAudioData(data))
        .catch(() => {
          buffers.delete(src);
          return null;
        });
      buffers.set(src, b);
    }
    return b;
  }

  async function sfx(src: string, volume = 0.9) {
    if (!unlocked.value) return;
    const c = ensureCtx();
    const b = await buffer(src);
    if (!b) return;
    const node = c.createBufferSource();
    node.buffer = b;
    const g = c.createGain();
    g.gain.value = volume;
    node.connect(g).connect(master!);
    node.onended = () => node.disconnect();
    node.start();
  }

  /** Delays narration until something (the dice animation) has finished. */
  function holdFor(ms: number) {
    hold = new Promise((r) => setTimeout(r, ms));
  }

  function enqueue(seg: NarrationSegmentEvent) {
    queue.push(seg);
    queueLength.value = queue.length;
    if (!playing) void pump();
  }

  function clear() {
    queue.length = 0;
    queueLength.value = 0;
    voice?.pause();
  }

  async function playVoice(seg: NarrationSegmentEvent): Promise<void> {
    const readingTime = Math.max(1800, seg.text.length * 62);
    if (!seg.audioUrl || !voice || !unlocked.value || muted.value) return new Promise((r) => setTimeout(r, readingTime));
    return new Promise((resolve) => {
      const done = () => {
        voice.onended = null;
        voice.onerror = null;
        resolve();
      };
      voice.onended = done;
      voice.onerror = () => setTimeout(done, readingTime);
      voice.src = seg.audioUrl!;
      voice.play().catch(() => setTimeout(done, readingTime));
    });
  }

  async function pump() {
    playing = true;
    while (queue.length) {
      await hold;
      const seg = queue.shift()!;
      queueLength.value = queue.length;
      current.value = seg;
      duck(true);
      // The sound the line speaks of (the bell over the door) rings as the line starts, under the voice.
      if (seg.sfx) void sfx(seg.sfx, 0.55);
      await playVoice(seg);
      // A short breath between lines keeps speakers apart.
      await new Promise((r) => setTimeout(r, 260));
    }
    current.value = null;
    duck(false);
    playing = false;
  }

  watch(muted, (m) => {
    if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.2);
  });

  onBeforeUnmount(() => {
    clear();
    retire(music);
    retire(ambience);
    setTimeout(() => void ctx?.close(), FADE * 1000 + 500);
  });

  return { unlocked, muted, current, speaking, queueLength, unlock, setMusic, setAmbience, sfx, enqueue, clear, holdFor };
}
