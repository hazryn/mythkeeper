/** Random source returning a float in [0, 1). Injected so rules stay deterministic in tests. */
export type Rng = () => number;

export const defaultRng: Rng = Math.random;

/** Rolls a single die with the given number of sides (1..sides). */
export function rollDie(sides: number, rng: Rng = defaultRng): number {
  if (!Number.isInteger(sides) || sides < 2) throw new Error(`invalid die: k${sides}`);
  return Math.floor(rng() * sides) + 1;
}

/** Parses Polish dice notation like "k8", "2k6", "k6+2". */
export function parseDice(notation: string): { count: number; sides: number; modifier: number } {
  const m = /^\s*(\d*)\s*[kKdD]\s*(\d+)\s*(?:([+-])\s*(\d+))?\s*$/.exec(notation);
  if (!m) throw new Error(`invalid dice notation: ${notation}`);
  const count = m[1] ? Number(m[1]) : 1;
  const sides = Number(m[2]);
  const modifier = m[3] ? (m[3] === '-' ? -1 : 1) * Number(m[4]) : 0;
  if (count < 1 || count > 20) throw new Error(`invalid dice count: ${notation}`);
  return { count, sides, modifier };
}

export function rollDice(notation: string, rng: Rng = defaultRng): { rolls: number[]; total: number } {
  const { count, sides, modifier } = parseDice(notation);
  const rolls = Array.from({ length: count }, () => rollDie(sides, rng));
  return { rolls, total: rolls.reduce((a, b) => a + b, 0) + modifier };
}

/** -1 = disadvantage, 0 = normal, 1 = advantage. Advantage and disadvantage cancel out. */
export type Edge = -1 | 0 | 1;

export function combineEdge(advantage: boolean, disadvantage: boolean): Edge {
  if (advantage === disadvantage) return 0;
  return advantage ? 1 : -1;
}

/** Rolls k20 with advantage/disadvantage. Returns every die rolled and the one that counts. */
export function rollD20(edge: Edge = 0, rng: Rng = defaultRng): { dice: number[]; kept: number } {
  if (edge === 0) {
    const d = rollDie(20, rng);
    return { dice: [d], kept: d };
  }
  const dice = [rollDie(20, rng), rollDie(20, rng)];
  return { dice, kept: edge === 1 ? Math.max(...dice) : Math.min(...dice) };
}
