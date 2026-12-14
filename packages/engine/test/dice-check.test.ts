import { describe, expect, it } from 'vitest';
import { combineEdge, parseDice, rollD20, rollDice, rollDie } from '../src/dice';
import { classify, explainCheck, resolveCheck } from '../src/check';
import { d20Sequence, faces } from './helpers';

describe('dice', () => {
  it('rolls within bounds for every face', () => {
    for (let face = 1; face <= 20; face++) expect(rollDie(20, d20Sequence(face))).toBe(face);
    expect(rollDie(6, () => 0)).toBe(1);
    expect(rollDie(6, () => 0.9999)).toBe(6);
  });

  it('rejects nonsense dice', () => {
    expect(() => rollDie(1)).toThrow();
    expect(() => parseDice('banana')).toThrow();
    expect(() => parseDice('30k6')).toThrow();
  });

  it('parses Polish and English notation', () => {
    expect(parseDice('k8')).toEqual({ count: 1, sides: 8, modifier: 0 });
    expect(parseDice('2k6+2')).toEqual({ count: 2, sides: 6, modifier: 2 });
    expect(parseDice('d20-1')).toEqual({ count: 1, sides: 20, modifier: -1 });
  });

  it('sums dice with modifier', () => {
    expect(rollDice('2k6+2', faces(6, 3, 5))).toEqual({ rolls: [3, 5], total: 10 });
  });

  it('keeps the higher die with advantage and the lower with disadvantage', () => {
    expect(rollD20(1, d20Sequence(4, 17))).toEqual({ dice: [4, 17], kept: 17 });
    expect(rollD20(-1, d20Sequence(4, 17))).toEqual({ dice: [4, 17], kept: 4 });
    expect(rollD20(0, d20Sequence(9))).toEqual({ dice: [9], kept: 9 });
  });

  it('cancels advantage with disadvantage', () => {
    expect(combineEdge(true, true)).toBe(0);
    expect(combineEdge(false, false)).toBe(0);
    expect(combineEdge(true, false)).toBe(1);
    expect(combineEdge(false, true)).toBe(-1);
  });
});

describe('check outcomes', () => {
  it.each([
    [20, 5, 30, 'critical_success'],
    [1, 25, 10, 'critical_failure'],
    [14, 18, 10, 'full_success'],
    [10, 15, 10, 'full_success'],
    [10, 14, 10, 'success'],
    [10, 10, 10, 'success'],
    [8, 9, 10, 'success_at_cost'],
    [7, 8, 10, 'success_at_cost'],
    [6, 7, 10, 'failure'],
  ] as const)('kept %i total %i vs dc %i -> %s', (kept, total, dc, outcome) => {
    expect(classify(kept, total, dc)).toBe(outcome);
  });

  it('resolves a check with bonus and advantage', () => {
    const r = resolveCheck({ bonus: 4, dc: 10, edge: 1 }, d20Sequence(7, 14));
    expect(r).toMatchObject({ dice: [7, 14], kept: 14, total: 18, outcome: 'full_success', success: true });
  });

  it('marks failures as unsuccessful', () => {
    const r = resolveCheck({ bonus: 0, dc: 15 }, d20Sequence(3));
    expect(r.success).toBe(false);
    expect(r.outcome).toBe('failure');
  });

  it('explains the roll in one beginner-friendly sentence', () => {
    const r = resolveCheck({ bonus: 4, dc: 10, edge: 1 }, d20Sequence(7, 14));
    expect(explainCheck('Perswazja', 'Lira', r)).toBe('Test: Perswazja. Rzut dwiema kośćmi, liczy się lepszy wynik: 14 + 4 = 18, trudność 10. Pełny sukces (Lira).');
    const neg = resolveCheck({ bonus: -1, dc: 5 }, d20Sequence(6));
    expect(explainCheck('Skradanie', 'Aren', neg)).toContain('6 - 1 = 5');
  });
});
