import { describe, expect, it } from 'vitest';
import { SpeechSegmenter, encodeWav, frameLevel, type SegmenterEvent } from '../app/utils/speech';

const FRAME = 20;

/** Plays a level script ([dBFS, ms] pieces) through the segmenter in 20 ms frames and collects the events. */
function play(seg: SpeechSegmenter, script: [number, number][], from = 0): { events: SegmenterEvent[]; t: number } {
  const events: SegmenterEvent[] = [];
  let t = from;
  for (const [level, ms] of script) {
    for (let k = 0; k < ms; k += FRAME) {
      const e = seg.push(level, t);
      if (e) events.push(e);
      t += FRAME;
    }
  }
  return { events, t };
}

describe('SpeechSegmenter', () => {
  it('finds one sentence with pauses between words, and ends after a second of silence', () => {
    const seg = new SpeechSegmenter();
    const { events } = play(seg, [[-70, 2000], [-28, 600], [-66, 300], [-30, 800], [-70, 1200]]);
    expect(events.map((e) => e.type)).toEqual(['start', 'end']);
    const end = events[1] as Extract<SegmenterEvent, { type: 'end' }>;
    expect(end.startedAt).toBe(2000);
    expect(end.voicedMs).toBeGreaterThanOrEqual(1300);
    expect(end.level).toBeGreaterThan(-31);
    expect(end.level).toBeLessThan(-27);
  });

  it('ignores a cough, a clap and quiet speech from across the room', () => {
    const seg = new SpeechSegmenter();
    const { events } = play(seg, [[-70, 2000], [-20, 80], [-70, 1000], [-50, 1500], [-70, 1000]]);
    expect(events).toEqual([]);
  });

  it('measures the same sentence as louder on the phone of the person speaking', () => {
    const sentence = (gain: number): [number, number][] => [[-70, 1000], [-26 + gain, 400], [-60 + gain, 200], [-22 + gain, 600], [-34 + gain, 300], [-70, 1200]];
    const near = play(new SpeechSegmenter(), sentence(0)).events.find((e) => e.type === 'end') as Extract<SegmenterEvent, { type: 'end' }>;
    const far = play(new SpeechSegmenter(), sentence(-12)).events.find((e) => e.type === 'end') as Extract<SegmenterEvent, { type: 'end' }>;
    expect(near.level - far.level).toBeCloseTo(12, 0);
  });

  it('drops a segment with too little voice in it', () => {
    const seg = new SpeechSegmenter({ attackMs: 60 });
    const { events } = play(seg, [[-70, 1000], [-25, 200], [-70, 1200]]);
    expect(events.map((e) => e.type)).toEqual(['start', 'discard']);
  });

  it('adapts to a noisy room: steady noise is not speech, talking over it is', () => {
    const seg = new SpeechSegmenter();
    const { events, t } = play(seg, [[-40, 6000]]);
    expect(events).toEqual([]);
    expect(seg.floor).toBeGreaterThan(-45);
    const more = play(seg, [[-18, 1000], [-40, 1200]], t).events;
    expect(more.map((e) => e.type)).toEqual(['start', 'end']);
  });

  it('cuts a monologue at the maximum length', () => {
    const seg = new SpeechSegmenter({ maxSegmentMs: 3000 });
    const speech: [number, number][] = Array.from({ length: 25 }, (_, i) => [i % 2 ? -22 : -32, 200]);
    const { events } = play(seg, [[-70, 1000], ...speech]);
    expect(events.map((e) => e.type)).toEqual(['start', 'end', 'start']);
  });

  it('learns a machine that switched on mid-game as noise, then hears speech over it', () => {
    const seg = new SpeechSegmenter({ maxSegmentMs: 3000 });
    const { events, t } = play(seg, [[-70, 1000], [-38, 4000]]);
    expect(events.map((e) => e.type)).toEqual(['start', 'discard']);
    expect(events[1]).toMatchObject({ reason: 'noise' });
    expect(play(seg, [[-38, 2000]], t).events).toEqual([]);
    expect(play(seg, [[-16, 800], [-38, 1200]], t + 2000).events.map((e) => e.type)).toEqual(['start', 'end']);
  });

  it('forgets the current sentence on reset, so the table voice is never sent', () => {
    const seg = new SpeechSegmenter();
    const first = play(seg, [[-70, 1000], [-25, 500]]);
    expect(seg.active).toBe(true);
    seg.reset();
    const rest = play(seg, [[-70, 1500]], first.t).events;
    expect(rest).toEqual([]);
  });
});

describe('audio helpers', () => {
  it('measures frame loudness in dBFS', () => {
    expect(frameLevel(new Float32Array(480))).toBe(-100);
    expect(frameLevel(new Float32Array(480).fill(0.1))).toBeCloseTo(-20, 5);
  });

  it('writes 16 kHz mono WAV', () => {
    const second = new Float32Array(48_000).map((_, i) => Math.sin(i / 10) * 0.5);
    const wav = encodeWav(second, 48_000);
    const view = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(40, true)).toBe(32_000);
    expect(wav.length).toBe(44 + 32_000);
  });
});
