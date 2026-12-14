import { SpeechSegmenter, encodeWav, frameLevel } from '~/utils/speech';

export type OpenMicPhase = 'off' | 'starting' | 'listening' | 'hearing' | 'held' | 'paused';

/** Collects 20 ms frames of microphone samples on the audio thread and hands them to the page. */
const TAP_WORKLET = `
class MkTap extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.buf = new Float32Array(options.processorOptions.frame);
    this.n = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        this.buf[this.n++] = ch[i];
        if (this.n === this.buf.length) {
          this.port.postMessage(this.buf.slice(0));
          this.n = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('mk-tap', MkTap);
`;

/** Speech from before the detector was sure is kept, so the first syllable is not cut off. */
const PREROLL_MS = 500;

/**
 * Hands-free listening: the phone listens all the time and sends each sentence the player says, without a button. It holds its ear while `held` is true (the table is speaking or the GM is thinking), so the GM's own voice is not sent back. Audio is captured as raw samples and sent as 16 kHz WAV, the recogniser's native format.
 */
export function useOpenMic(held: Ref<boolean>, onSpeech: (wav: Blob, level: number) => void) {
  const phase = ref<OpenMicPhase>('off');
  const level = ref(0);
  /** The microphone went away on its own (another app took it, permission revoked): the mode switches off. */
  const lost = ref(false);
  const supported = typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof AudioWorkletNode !== 'undefined';
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let segmenter = new SpeechSegmenter();
  let preroll: Float32Array[] = [];
  let sentence: Float32Array[] | null = null;
  let clock = 0;
  /** Paused by the player (a tap on the ear); never undone by the browser. */
  let userPaused = false;
  /** Bumped by every start and stop, so a start that was overtaken by a stop cleans up after itself. */
  let generation = 0;

  /** The browser keeps audio suspended until a tap (after a reload, after a phone call on iOS). */
  const suspended = () => !!ctx && ctx.state !== 'running';

  function idlePhase(): OpenMicPhase {
    return userPaused || suspended() ? 'paused' : held.value ? 'held' : 'listening';
  }

  function forget() {
    segmenter.reset();
    sentence = null;
    preroll = [];
  }

  function onFrame(frame: Float32Array, rate: number) {
    const db = frameLevel(frame);
    // A meter that reads speech at about -20 dBFS as full and the quiet room as nearly empty.
    level.value = Math.max(0, Math.min(1, (db + 60) / 40));
    clock += (frame.length / rate) * 1000;
    if (userPaused || held.value) return;
    if (sentence) sentence.push(frame);
    else {
      preroll.push(frame);
      const keep = Math.ceil(PREROLL_MS / ((frame.length / rate) * 1000));
      if (preroll.length > keep) preroll.splice(0, preroll.length - keep);
    }
    const e = segmenter.push(db, clock);
    if (!e) return;
    if (e.type === 'start') {
      sentence = [...preroll];
      preroll = [];
      phase.value = 'hearing';
    } else {
      const frames = sentence ?? [];
      sentence = null;
      phase.value = idlePhase();
      if (e.type === 'end') {
        const pcm = new Float32Array(frames.reduce((n, f) => n + f.length, 0));
        let at = 0;
        for (const f of frames) {
          pcm.set(f, at);
          at += f.length;
        }
        onSpeech(new Blob([encodeWav(pcm, rate)], { type: 'audio/wav' }), e.level);
      }
    }
  }

  async function start(): Promise<void> {
    if (phase.value !== 'off') return;
    const gen = ++generation;
    phase.value = 'starting';
    lost.value = false;
    let s: MediaStream | null = null;
    let c: AudioContext | null = null;
    const abandon = () => {
      s?.getTracks().forEach((t) => t.stop());
      void c?.close();
    };
    try {
      // No automatic gain, so loudness stays comparable between the two phones and the louder one wins a shared sentence. No echo cancellation either: the TV is another device it cannot cancel, and on phones it switches on voice processing that brings automatic gain back.
      s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: false, channelCount: 1 } });
      if (gen !== generation) return abandon();
      c = new AudioContext();
      // Without a tap (the mode restored after a reload) mobile browsers keep audio suspended: wait for the tap on the ear instead of hanging here.
      void c.resume();
      const url = URL.createObjectURL(new Blob([TAP_WORKLET], { type: 'application/javascript' }));
      try {
        await c.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      if (gen !== generation) return abandon();
      const rate = c.sampleRate;
      const tap = new AudioWorkletNode(c, 'mk-tap', { processorOptions: { frame: Math.round(rate / 50) } });
      tap.port.onmessage = (m: MessageEvent<Float32Array>) => onFrame(m.data, rate);
      const mute = c.createGain();
      mute.gain.value = 0;
      c.createMediaStreamSource(s).connect(tap).connect(mute).connect(c.destination);
      stream = s;
      ctx = c;
      segmenter = new SpeechSegmenter();
      userPaused = false;
      const live = c;
      live.onstatechange = () => {
        if (live !== ctx) return;
        // Suspended or interrupted (a call on iOS): show it, and drop the half-heard sentence; running again returns to the player's own choice.
        forget();
        if (phase.value !== 'hearing' || suspended()) phase.value = idlePhase();
      };
      for (const t of s.getAudioTracks()) {
        t.onended = () => {
          if (stream !== s) return;
          stop();
          lost.value = true;
        };
      }
      phase.value = idlePhase();
    } catch (e) {
      abandon();
      if (gen === generation) {
        stream = null;
        ctx = null;
        phase.value = 'off';
      }
      throw e;
    }
  }

  function stop() {
    generation++;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    void ctx?.close();
    ctx = null;
    forget();
    level.value = 0;
    phase.value = 'off';
  }

  /** Tapping the ear: pause for a moment (a phone call, a private word) without leaving the mode, or wake audio the browser kept asleep. */
  function togglePause() {
    if (phase.value === 'off' || phase.value === 'starting') return;
    if (suspended()) {
      // This tap is the gesture the browser waited for; listening resumes when the context runs.
      userPaused = false;
      void ctx!.resume();
      return;
    }
    userPaused = !userPaused;
    forget();
    phase.value = idlePhase();
  }

  watch(held, () => {
    if (phase.value === 'off' || phase.value === 'starting') return;
    // Whatever was being heard when the table started speaking is dropped: it is likely the table itself.
    forget();
    phase.value = idlePhase();
  });

  onBeforeUnmount(stop);
  return { supported, phase, level, lost, start, stop, togglePause };
}
