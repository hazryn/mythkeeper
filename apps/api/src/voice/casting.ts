import { createHash } from 'node:crypto';
import type { Npc, VoiceCast } from '@mythkeeper/engine';
import type { VoiceInfo } from './voice.client';

const REGISTERS: VoiceCast['register'][] = ['low', 'mid', 'high'];

/** A library voice with what casting needs to know. */
export type LibraryVoice = VoiceInfo & { gender: VoiceCast['gender']; register: VoiceCast['register'] };

export function libraryVoices(all: VoiceInfo[]): LibraryVoice[] {
  return all.filter((v): v is LibraryVoice => v.kind === 'library' && (v.gender === 'female' || v.gender === 'male') && REGISTERS.includes(v.register as VoiceCast['register']));
}

/**
 * Gives each character with a `cast` its own library voice: the asked gender and register, else the same gender in the nearest register, never one voice for two people. The seed shuffles the library, so every playthrough sounds a little different while one playthrough keeps its voices. Characters without a `cast` keep their pack voice.
 */
export function castVoices(npcs: Npc[], library: LibraryVoice[], seed: string): Record<string, string> {
  const order = (v: LibraryVoice) => createHash('sha1').update(`${seed}:${v.id}`).digest('hex');
  const shuffled = [...library].sort((a, b) => order(a).localeCompare(order(b)));
  const used = new Set<string>();
  const out: Record<string, string> = {};
  for (const npc of npcs) {
    if (!npc.cast) continue;
    const want = REGISTERS.indexOf(npc.cast.register);
    const free = shuffled.filter((v) => v.gender === npc.cast!.gender && !used.has(v.id));
    // A stable sort keeps the shuffle within each distance: the asked register first, then its neighbours.
    const pick = free.sort((a, b) => Math.abs(REGISTERS.indexOf(a.register) - want) - Math.abs(REGISTERS.indexOf(b.register) - want))[0];
    if (!pick) continue;
    used.add(pick.id);
    out[npc.id] = pick.id;
  }
  return out;
}
