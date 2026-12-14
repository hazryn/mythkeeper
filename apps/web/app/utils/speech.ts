/**
 * Hands-free speech detection for the phone, kept free of browser APIs so it can be tested on its own.
 *
 * The recorder feeds the loudness of short frames (dBFS, about 20 ms each). The segmenter learns the noise floor of the room from quiet frames and reports when someone starts and stops talking. Thresholds are relative to that floor, so a quiet bedroom and a noisy living room both work, with an absolute minimum so a silent room does not turn breathing into speech.
 */

export interface SegmenterOptions {
  /** How far above the noise floor speech must rise to start a segment (dB). */
  startAboveFloor?: number;
  /** Speech ends when the level stays below floor + this for `hangoverMs` (dB). */
  stayAboveFloor?: number;
  /** Speech quieter than this never starts a segment (dBFS): the other player across the table or the TV in the next room. */
  minStartLevel?: number;
  /** Loud frames needed in a row before a segment starts (ms): a cough or a clap is shorter. */
  attackMs?: number;
  /** Silence that ends a sentence (ms): short pauses between words must not cut it. */
  hangoverMs?: number;
  /** Segments with less voiced time than this are dropped (ms). */
  minVoicedMs?: number;
  /** A segment is cut here no matter what (ms). */
  maxSegmentMs?: number;
  /** The first frames only measure the room (ms). */
  calibrateMs?: number;
}

export type SegmenterEvent =
  | { type: 'start'; at: number }
  | { type: 'end'; at: number; startedAt: number; voicedMs: number; level: number }
  | { type: 'discard'; at: number; reason: 'short' | 'noise' };

const DEFAULTS: Required<SegmenterOptions> = {
  startAboveFloor: 14,
  stayAboveFloor: 8,
  minStartLevel: -45,
  attackMs: 120,
  hangoverMs: 900,
  minVoicedMs: 350,
  maxSegmentMs: 15_000,
  calibrateMs: 600,
};

/** Root mean square of samples in dBFS, floored at -100 for digital silence. */
export function frameLevel(samples: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i]! * samples[i]!;
  const rms = Math.sqrt(sum / Math.max(1, samples.length));
  return rms > 1e-5 ? 20 * Math.log10(rms) : -100;
}

export class SpeechSegmenter {
  private readonly o: Required<SegmenterOptions>;
  /** Noise floor estimate (dBFS). Starts pessimistic, so the first seconds do not trigger on room noise. */
  floor = -60;
  private speaking = false;
  private loudSince: number | null = null;
  private quietSince: number | null = null;
  private startedAt = 0;
  private lastAt: number | null = null;
  private voicedMs = 0;
  private energy = 0;
  private energySq = 0;
  /** Linear power over the whole sentence (pauses included, the closing silence not), and its duration up to the last loud frame. */
  private power = 0;
  private powerMs = 0;
  private pendingPower = 0;
  private pendingMs = 0;
  private firstAt: number | null = null;
  private calibration: number[] = [];

  constructor(options: SegmenterOptions = {}) {
    this.o = { ...DEFAULTS, ...options };
  }

  get active(): boolean {
    return this.speaking;
  }

  /** Forget the current segment (the table started speaking, the player paused listening). The noise floor is kept. */
  reset(): void {
    this.speaking = false;
    this.loudSince = null;
    this.quietSince = null;
    this.lastAt = null;
    this.voicedMs = 0;
    this.energy = 0;
    this.energySq = 0;
    this.power = 0;
    this.powerMs = 0;
    this.pendingPower = 0;
    this.pendingMs = 0;
  }

  /** Feeds one frame: its level in dBFS and its time in ms. Returns what happened, if anything. */
  push(level: number, at: number): SegmenterEvent | null {
    const dt = this.lastAt === null ? 0 : Math.max(0, Math.min(200, at - this.lastAt));
    this.lastAt = at;
    this.firstAt ??= at;
    if (at - this.firstAt < this.o.calibrateMs) {
      this.calibration.push(level);
      const sorted = [...this.calibration].sort((a, b) => a - b);
      this.floor = sorted[Math.floor(sorted.length / 2)]!;
      return null;
    }
    const startLine = Math.max(this.floor + this.o.startAboveFloor, this.o.minStartLevel);
    const stayLine = this.floor + this.o.stayAboveFloor;

    if (!this.speaking) {
      // The floor follows quiet frames quickly downwards and slowly upwards (a fan switched on, over several seconds), never from speech.
      if (level < startLine) this.floor += (level - this.floor) * (level < this.floor ? 0.2 : 0.005);
      if (level >= startLine) {
        this.loudSince ??= at;
        if (at - this.loudSince >= this.o.attackMs) {
          this.speaking = true;
          this.startedAt = this.loudSince;
          this.voicedMs = at - this.loudSince;
          this.energy = level * this.voicedMs;
          this.energySq = level * level * this.voicedMs;
          this.power = 10 ** (level / 10) * this.voicedMs;
          this.powerMs = this.voicedMs;
          this.quietSince = null;
          this.loudSince = null;
          return { type: 'start', at: this.startedAt };
        }
      } else {
        this.loudSince = null;
      }
      return null;
    }

    const p = 10 ** (level / 10) * dt;
    if (level >= stayLine) {
      this.voicedMs += dt;
      this.energy += level * dt;
      this.energySq += level * level * dt;
      // A pause inside the sentence counts once speech resumes after it; the silence that ends the sentence never counts.
      this.power += this.pendingPower + p;
      this.powerMs += this.pendingMs + dt;
      this.pendingPower = 0;
      this.pendingMs = 0;
      this.quietSince = null;
    } else {
      this.quietSince ??= at;
      this.pendingPower += p;
      this.pendingMs += dt;
    }
    const silentFor = this.quietSince === null ? 0 : at - this.quietSince;
    const cut = at - this.startedAt >= this.o.maxSegmentMs;
    if (silentFor >= this.o.hangoverMs || cut) {
      const startedAt = this.startedAt;
      const voicedMs = this.voicedMs;
      const avg = voicedMs > 0 ? this.energy / voicedMs : level;
      const spread = voicedMs > 0 ? Math.sqrt(Math.max(0, this.energySq / voicedMs - avg * avg)) : 0;
      // Loudness of the whole sentence, comparable between two phones that heard it: the speaker's phone is louder throughout, not only at its peaks.
      const loudness = this.powerMs > 0 && this.power > 0 ? 10 * Math.log10(this.power / this.powerMs) : avg;
      this.reset();
      this.lastAt = at;
      if (voicedMs < this.o.minVoicedMs) return { type: 'discard', at, reason: 'short' };
      // Speech rises and falls by many decibels; a level this steady for this long is a machine (a fan, a kettle): it becomes the new floor.
      if (cut && spread < 3) {
        this.floor = avg;
        return { type: 'discard', at, reason: 'noise' };
      }
      return { type: 'end', at, startedAt, voicedMs, level: Math.round(loudness * 10) / 10 };
    }
    return null;
  }
}

/** Mixes float PCM down to 16 kHz mono 16-bit WAV, the format the speech recogniser wants. */
export function encodeWav(pcm: Float32Array, sampleRate: number, targetRate = 16_000): Uint8Array<ArrayBuffer> {
  const ratio = sampleRate / targetRate;
  const length = Math.floor(pcm.length / ratio);
  const out = new Int16Array(length);
  for (let i = 0; i < length; i++) {
    // Average the source samples that fall into this output sample: a cheap low-pass against aliasing.
    const from = Math.floor(i * ratio);
    const to = Math.min(pcm.length, Math.max(from + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = from; j < to; j++) sum += pcm[j]!;
    const v = Math.max(-1, Math.min(1, sum / (to - from)));
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  const bytes = new Uint8Array(44 + out.byteLength);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, s: string) => [...s].forEach((c, k) => view.setUint8(offset + k, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + out.byteLength, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, out.byteLength, true);
  bytes.set(new Uint8Array(out.buffer), 44);
  return bytes;
}
