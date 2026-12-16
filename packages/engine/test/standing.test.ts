import { describe, expect, it } from 'vitest';
import { applyStanding, standingLabel, STANDING_MAX } from '../src/standing';

const factions = [
  { id: 'zakon', allies: ['trakty'], foes: ['gasiciele', 'krag'] },
  { id: 'gasiciele', allies: [], foes: ['zakon'] },
  { id: 'krag', allies: [], foes: ['zakon'] },
  { id: 'trakty', allies: ['zakon'], foes: [] },
];

describe('faction standing', () => {
  it('a small help stays with that faction; a great service sours its foes and warms its allies', () => {
    const small = applyStanding({}, factions, [{ faction: 'zakon', delta: 1 }]);
    expect(small.standing).toEqual({ zakon: 1 });
    const great = applyStanding({}, factions, [{ faction: 'zakon', delta: 2 }]);
    expect(great.standing).toEqual({ zakon: 2, gasiciele: -1, krag: -1, trakty: 1 });
    expect(great.changes.map((c) => c.cause)).toEqual(['direct', 'foe', 'foe', 'ally']);
  });

  it('harm does not ripple, unknown factions are ignored, deltas and totals are capped', () => {
    expect(applyStanding({ zakon: 1 }, factions, [{ faction: 'zakon', delta: -1 }, { faction: 'nikt', delta: 2 }]).standing).toEqual({});
    expect(applyStanding({}, factions, [{ faction: 'gasiciele', delta: -9 }]).standing).toEqual({ gasiciele: -2 });
    expect(applyStanding({ trakty: STANDING_MAX }, factions, [{ faction: 'trakty', delta: 2 }]).changes).toEqual([{ faction: 'zakon', delta: 1, cause: 'ally', value: 1 }]);
  });

  it('a faction the heroes dealt with directly is not also moved by a ripple', () => {
    expect(applyStanding({}, factions, [{ faction: 'zakon', delta: 2 }, { faction: 'gasiciele', delta: 1 }]).standing).toEqual({ zakon: 2, gasiciele: 1, krag: -1, trakty: 1 });
  });

  it('names the standing in a word', () => {
    expect([-5, -2, -1, 0, 1, 2, 4].map(standingLabel)).toEqual(['wrogowie', 'nieufni', 'chłodni', 'obojętni', 'przychylni', 'życzliwi', 'sprzymierzeńcy']);
  });
});
