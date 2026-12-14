import { Edge, Rng, defaultRng, rollD20 } from './dice';

export const OUTCOMES = ['critical_success', 'full_success', 'success', 'success_at_cost', 'failure', 'critical_failure'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const OUTCOME_LABELS: Record<Outcome, string> = {
  critical_success: 'Krytyczny sukces',
  full_success: 'Pełny sukces',
  success: 'Sukces',
  success_at_cost: 'Sukces za cenę',
  failure: 'Porażka',
  critical_failure: 'Krytyczna porażka',
};

export interface CheckInput {
  bonus: number;
  dc: number;
  edge?: Edge;
}

export interface CheckResult {
  dice: number[];
  kept: number;
  bonus: number;
  total: number;
  dc: number;
  edge: Edge;
  outcome: Outcome;
  success: boolean;
}

/**
 * Classifies a roll against a difficulty following "Zasady gry: d20 Mythkeeper v0":
 * natural 20 and natural 1 decide first, then the margin (>= +5 full success, >= 0 success, -1/-2 success at a cost).
 */
export function classify(kept: number, total: number, dc: number): Outcome {
  if (kept === 20) return 'critical_success';
  if (kept === 1) return 'critical_failure';
  const margin = total - dc;
  if (margin >= 5) return 'full_success';
  if (margin >= 0) return 'success';
  if (margin >= -2) return 'success_at_cost';
  return 'failure';
}

export function isSuccess(outcome: Outcome): boolean {
  return outcome !== 'failure' && outcome !== 'critical_failure';
}

export function resolveCheck(input: CheckInput, rng: Rng = defaultRng): CheckResult {
  const edge = input.edge ?? 0;
  const { dice, kept } = rollD20(edge, rng);
  const total = kept + input.bonus;
  const outcome = classify(kept, total, input.dc);
  return { dice, kept, bonus: input.bonus, total, dc: input.dc, edge, outcome, success: isSuccess(outcome) };
}

/** One sentence for beginners, spoken or shown next to the dice. */
export function explainCheck(skillName: string, heroName: string, result: CheckResult): string {
  const how = result.edge === 1 ? 'dwiema kośćmi, liczy się lepszy wynik' : result.edge === -1 ? 'dwiema kośćmi, liczy się gorszy wynik' : 'kością k20';
  const sign = result.bonus >= 0 ? `+ ${result.bonus}` : `- ${Math.abs(result.bonus)}`;
  return `Test: ${skillName}. Rzut ${how}: ${result.kept} ${sign} = ${result.total}, trudność ${result.dc}. ${OUTCOME_LABELS[result.outcome]} (${heroName}).`;
}
