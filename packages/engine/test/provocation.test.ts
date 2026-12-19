import { describe, expect, it } from 'vitest';
import { enemySchema, personFoe, personOfFoe, reactionsDue, startEncounter } from '../src';

describe('a provoked person (the barman who only ever threatened, 16-19.12.2026)', () => {
  it('warns first and acts the second time', () => {
    expect(reactionsDue([], 1)).toEqual([]);
    expect(reactionsDue([{ weight: 1 }], 1)).toContain('push');
  });

  it('acts at once when hit or robbed red-handed', () => {
    expect(reactionsDue([], 2)).toEqual(['push', 'throw_out', 'leave']);
    expect(reactionsDue([], 2, true)).toContain('fight');
  });

  it('does nothing in a turn without a provocation', () => {
    expect(reactionsDue([{ weight: 2 }, { weight: 2 }], 0)).toEqual([]);
  });

  it('never goes back to a milder deed', () => {
    expect(reactionsDue([{ weight: 2 }, { act: 'push', held: true }], 1)).toEqual(['throw_out', 'fight', 'leave']);
    expect(reactionsDue([{ act: 'throw_out', held: false }], 1)).toEqual(['throw_out', 'fight']);
  });

  it('fights the hero who would not be thrown out', () => {
    expect(reactionsDue([{ act: 'throw_out', held: true }], 1)).toEqual(['fight', 'leave']);
  });

  it('makes a foe of a person from the cast', () => {
    const foe = personFoe({ id: 'x-barman', description: 'Barman.' }, 'Barman', 'strong');
    expect(enemySchema.parse(foe)).toMatchObject({ name: 'Barman', hp: 13 });
    const enc = startEncounter([foe], [foe.id]);
    expect(personOfFoe(enc.foes[0]!.enemyId)).toBe('x-barman');
    expect(personOfFoe('wilk-z-boru')).toBeNull();
  });
});
