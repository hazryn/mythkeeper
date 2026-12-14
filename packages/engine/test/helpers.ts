import { join } from 'node:path';
import { Rng } from '../src/dice';
import { loadRuleset } from '../src/loader';

export const CONTENT_ROOT = join(__dirname, '..', '..', '..', 'content');
export const ruleset = loadRuleset(join(CONTENT_ROOT, 'rulesets', 'd20-mythkeeper'));

/** RNG that makes rollDie(20) return the given faces in order. */
export function d20Sequence(...faces: number[]): Rng {
  const queue = [...faces];
  return () => {
    const face = queue.shift();
    if (face === undefined) throw new Error('rng sequence exhausted');
    return (face - 1) / 20 + 0.001;
  };
}

/** RNG for arbitrary dice: returns values mapping to given faces for a die with `sides` sides. */
export function faces(sides: number, ...values: number[]): Rng {
  const queue = [...values];
  return () => {
    const v = queue.shift();
    if (v === undefined) throw new Error('rng sequence exhausted');
    return (v - 1) / sides + 0.0001;
  };
}
