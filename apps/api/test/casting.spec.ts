import type { Npc } from '@mythkeeper/engine';
import { castVoices, libraryVoices } from '../src/voice/casting';
import type { VoiceInfo } from '../src/voice/voice.client';

const npc = (id: string, cast?: Npc['cast']): Npc => ({ id, name: id, aliases: [], role: '', appearance: '', personality: '', humor: '', knows: [], secrets: [], attitude: 0, voice: 'piper:x', voiceStyle: { speed: 1, pitch: 0, exaggeration: 0.5 }, cast });
const lib = (id: string, gender: 'female' | 'male', register: 'low' | 'mid' | 'high'): VoiceInfo => ({ id: `clone:lib-${id}`, kind: 'library', name: id, deletable: false, gender, register });

const LIBRARY = libraryVoices([
  { id: 'piper:pl_PL-gosia-medium', kind: 'piper', name: 'Gosia', deletable: false },
  lib('k1', 'female', 'low'),
  lib('k2', 'female', 'mid'),
  lib('k3', 'female', 'high'),
  lib('m1', 'male', 'low'),
  lib('m2', 'male', 'low'),
  lib('m3', 'male', 'mid'),
]);

describe('casting library voices', () => {
  it('gives each character a voice of their gender and register, never one voice twice', () => {
    const cast = castVoices([npc('karczmarka', { gender: 'female', register: 'mid' }), npc('grabarz', { gender: 'male', register: 'low' }), npc('straznik', { gender: 'male', register: 'low' })], LIBRARY, 'a');
    expect(cast.karczmarka).toBe('clone:lib-k2');
    expect(['clone:lib-m1', 'clone:lib-m2']).toContain(cast.grabarz);
    expect(['clone:lib-m1', 'clone:lib-m2']).toContain(cast.straznik);
    expect(cast.grabarz).not.toBe(cast.straznik);
  });

  it('runs out gracefully: the nearest register of the same gender, then nothing', () => {
    const cast = castVoices([npc('a', { gender: 'male', register: 'high' }), npc('b', { gender: 'male', register: 'high' }), npc('c', { gender: 'male', register: 'high' }), npc('d', { gender: 'male', register: 'high' })], LIBRARY, 'b');
    expect(cast.a).toBe('clone:lib-m3');
    expect(new Set([cast.b, cast.c])).toEqual(new Set(['clone:lib-m1', 'clone:lib-m2']));
    expect(cast.d).toBeUndefined();
  });

  it('leaves characters without a cast (a child) to their pack voice, and ignores everything but library voices', () => {
    expect(castVoices([npc('iria')], LIBRARY, 'c')).toEqual({});
    expect(LIBRARY.map((v) => v.id)).not.toContain('piper:pl_PL-gosia-medium');
  });

  it('keeps a playthrough stable and lets another one sound different', () => {
    const people = [npc('a', { gender: 'male', register: 'low' })];
    expect(castVoices(people, LIBRARY, 'same')).toEqual(castVoices(people, LIBRARY, 'same'));
    const seen = new Set(Array.from({ length: 20 }, (_, i) => castVoices(people, LIBRARY, `seed-${i}`).a));
    expect(seen).toEqual(new Set(['clone:lib-m1', 'clone:lib-m2']));
  });
});
