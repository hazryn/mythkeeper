import { describe, expect, it } from 'vitest';
import { applyRelation, bondOf, bondText } from '../src/bonds';

describe('bonds between a person and one hero', () => {
  it('starts a hero from the party attitude and changes only that hero', () => {
    const s = applyRelation({ attitude: 2, bonds: {} }, { seat: '1', delta: 2, kind: null });
    expect(s).toEqual({ attitude: 2, bonds: { '1': { level: 4, kind: null } } });
    expect(bondOf(s, '1')).toEqual({ level: 4, kind: null });
    expect(bondOf(s, '2')).toEqual({ level: 2, kind: null });
  });

  it('moves the whole party and every own bond of a hero on an "all" change, within -5..5', () => {
    const s = applyRelation({ attitude: 4, bonds: { '2': { level: -1, kind: null } } }, { seat: 'all', delta: 2, kind: null });
    expect(s).toEqual({ attitude: 5, bonds: { '2': { level: 1, kind: null } } });
  });
  it('does not flip a friend into an enemy in one turn, nor an enemy into a friend', () => {
    const friend = applyRelation({ attitude: 5, bonds: { '1': { level: 5, kind: 'friend' } } }, { seat: '1', delta: -2, kind: 'hate' });
    expect(friend.bonds['1']).toEqual({ level: 3, kind: null });
    const cold = applyRelation({ attitude: 0, bonds: { '1': { level: -1, kind: null } } }, { seat: '1', delta: -2, kind: 'hate' });
    expect(cold.bonds['1']).toEqual({ level: -3, kind: 'hate' });
    const enemy = applyRelation({ attitude: -4, bonds: { '1': { level: -4, kind: 'hate' } } }, { seat: '1', delta: 2, kind: 'friend' });
    expect(enemy.bonds['1']).toEqual({ level: -2, kind: null });
  });
  it('gives every hero in the story a bond the party earned together', () => {
    const s = applyRelation({ attitude: 1, bonds: {} }, { seat: 'all', delta: 1, kind: 'friend' }, ['1']);
    expect(s.attitude).toBe(2);
    expect(s.bonds['1']).toEqual({ level: 3, kind: 'friend' });
    expect(s.bonds['2']).toBeUndefined();
  });

  it('does not turn a lover into a friend when the whole party earns friendship', () => {
    const s = applyRelation({ attitude: 5, bonds: { '1': { level: 5, kind: 'love' } } }, { seat: 'all', delta: 1, kind: 'friend' }, ['1']);
    expect(s.bonds['1']).toEqual({ level: 5, kind: 'love' });
  });

  it('keeps a change to at most two steps a turn', () => {
    expect(applyRelation({ attitude: 0, bonds: {} }, { seat: '1', delta: -5, kind: null }).bonds['1']!.level).toBe(-2);
  });

  it('love and friendship keep the hero liked; hatred keeps them hated, until the kind changes', () => {
    let s = applyRelation({ attitude: 0, bonds: {} }, { seat: '1', delta: 1, kind: 'love' });
    expect(s.bonds['1']).toEqual({ level: 3, kind: 'love' });
    s = applyRelation(s, { seat: '1', delta: -2, kind: null });
    expect(s.bonds['1']).toEqual({ level: 3, kind: 'love' });
    // Love that would turn to hatred first ends; hatred comes once the level is down.
    s = applyRelation(s, { seat: '1', delta: -2, kind: 'hate' });
    expect(s.bonds['1']).toEqual({ level: 1, kind: null });
    s = applyRelation(s, { seat: '1', delta: -2, kind: 'hate' });
    expect(s.bonds['1']).toEqual({ level: -3, kind: 'hate' });
    s = applyRelation(s, { seat: '1', delta: 2, kind: 'none' });
    expect(s.bonds['1']).toEqual({ level: -1, kind: null });
  });

  it('tells the GM how the person behaves toward this hero, in the grammatical gender of the hero', () => {
    expect(bondText({ level: 5, kind: 'love' }, 'ona')).toMatch(/^miłość: mówi do niej czule/);
    expect(bondText({ level: -4, kind: 'hate' }, 'on')).toMatch(/^nienawiść: nie chce z nim współpracować/);
    expect(bondText({ level: 0, kind: null }, 'on')).toBe('neutralny');
    expect(bondText({ level: -5, kind: null }, 'on')).toMatch(/^wrogi: odmawia pomocy/);
    expect(bondText({ level: 4, kind: null }, 'ona')).toMatch(/^oddany: ufa jej/);
  });
});
