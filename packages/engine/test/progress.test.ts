import { describe, expect, it } from 'vitest';
import { buildCharacter, skillBonus } from '../src/character';
import { shortRest } from '../src/combat';
import { CHAPTER_XP, LEVEL_XP, MASTERY_LEVEL, MAX_ATTRIBUTE, MAX_LEVEL, POINTS_PER_LEVEL, gainXp, levelFor, levelProgress, purchaseBlocked, purchaseCost, spendPoints, xpToNext } from '../src/progress';
import { ruleset } from './helpers';

const make = (archetype: string, strength: 'str' | 'agi' | 'end' | 'wit' | 'per' | 'cha') =>
  buildCharacter(ruleset, {
    name: 'Test',
    archetype,
    ancestry: ruleset.ancestries[0].id,
    strength,
    extraSkills: [],
    profile: { concept: '', backstory: '', appearance: '', personality: '', fear: '', goal: '', pronouns: 'on' },
  });

describe('progression', () => {
  it('maps experience to levels and reports what is missing', () => {
    expect(levelFor(0)).toBe(1);
    expect(levelFor(LEVEL_XP[1] - 1)).toBe(1);
    expect(levelFor(LEVEL_XP[1])).toBe(2);
    expect(levelFor(99999)).toBe(MAX_LEVEL);
    expect(xpToNext({ xp: 1, level: 1 })).toBe(LEVEL_XP[1] - 1);
    expect(xpToNext({ xp: 99999, level: MAX_LEVEL })).toBeNull();
    expect(CHAPTER_XP).toBeGreaterThan(1);
    expect(levelProgress({ xp: 0, level: 1 })).toBe(0);
    expect(levelProgress({ xp: LEVEL_XP[1] + 1, level: 2 })).toBeCloseTo(1 / (LEVEL_XP[2] - LEVEL_XP[1]));
    expect(levelProgress({ xp: 99999, level: MAX_LEVEL })).toBe(1);
  });

  it('is slow: twenty levels, each dearer than the last', () => {
    expect(MAX_LEVEL).toBe(20);
    expect(LEVEL_XP.slice(0, 5)).toEqual([0, 6, 14, 24, 36]);
    for (let i = 2; i < LEVEL_XP.length; i++) expect(LEVEL_XP[i] - LEVEL_XP[i - 1]).toBeGreaterThan(LEVEL_XP[i - 1] - LEVEL_XP[i - 2]);
    // The first campaign gave 18 experience and took the old curve to its top; now that is level 3.
    expect(levelFor(18)).toBe(3);
    expect(LEVEL_XP[MAX_LEVEL - 1]).toBeGreaterThan(400);
  });

  it('adds 4 + Endurance health per level and points to spend, never an attribute on its own', () => {
    const s = make('straznik', 'str');
    const before = { ...s.attributes };
    const hpMax = s.hpMax;
    const ups = gainXp(ruleset, s, LEVEL_XP[1]);
    expect(ups).toEqual([{ level: 2, hpGain: 4 + s.attributes.end, points: POINTS_PER_LEVEL }]);
    expect(s.hpMax).toBe(hpMax + 4 + s.attributes.end);
    expect(s.attributes).toEqual(before);
    expect(s.points).toBe(POINTS_PER_LEVEL);
    expect(gainXp(ruleset, s, 0)).toEqual([]);
  });

  it('can jump several levels at once and stops at the top', () => {
    const s = make('uczony', 'wit');
    const ups = gainXp(ruleset, s, LEVEL_XP[4]);
    expect(ups.map((u) => u.level)).toEqual([2, 3, 4, 5]);
    expect(s.points).toBe(4 * POINTS_PER_LEVEL);
    gainXp(ruleset, s, 99999);
    expect(s.level).toBe(MAX_LEVEL);
    expect(gainXp(ruleset, s, 50)).toEqual([]);
  });

  it('raises maximum health but leaves a hero on the edge down', () => {
    const s = make('straznik', 'str');
    s.hp = 0;
    const hpMax = s.hpMax;
    const [up] = gainXp(ruleset, s, LEVEL_XP[1]);
    expect(s.hpMax).toBe(hpMax + up.hpGain);
    expect(s.hp).toBe(0);
  });

  it('spends points on attributes, dearer as they climb, with health, Echo and defense in step', () => {
    const s = make('uczony', 'wit');
    s.points = 20;
    const { hpMax, echoMax, defense } = s;
    const end = s.attributes.end;
    expect(purchaseCost(ruleset, s, { kind: 'attribute', key: 'end' })).toBe(Math.max(2, end + 1));
    spendPoints(ruleset, s, { kind: 'attribute', key: 'end' });
    expect(s.attributes.end).toBe(end + 1);
    expect(s.hpMax).toBe(hpMax + ruleset.hpPerEndurance);
    spendPoints(ruleset, s, { kind: 'attribute', key: 'wit' });
    expect(s.echoMax).toBe(echoMax + 1);
    spendPoints(ruleset, s, { kind: 'attribute', key: 'agi' });
    expect(s.defense).toBe(defense + 1);
    s.attributes.cha = MAX_ATTRIBUTE;
    expect(purchaseBlocked(ruleset, s, { kind: 'attribute', key: 'cha' })).toMatch(/Wyżej/);
    s.points = 1;
    expect(() => spendPoints(ruleset, s, { kind: 'attribute', key: 'str' })).toThrow('Za mało punktów.');
    expect(s.points).toBe(1);
  });

  it('trains a skill for a point and masters it from level 5, and the roll feels it', () => {
    const s = make('straznik', 'str');
    s.points = 5;
    const skill = ruleset.skills.find((k) => !s.trained.includes(k.key))!.key;
    const base = skillBonus(ruleset, s, skill);
    expect(purchaseBlocked(ruleset, s, { kind: 'master', key: skill })).toMatch(/Najpierw/);
    spendPoints(ruleset, s, { kind: 'train', key: skill });
    expect(skillBonus(ruleset, s, skill)).toBe(base + ruleset.trainedBonus);
    expect(purchaseBlocked(ruleset, s, { kind: 'master', key: skill })).toMatch(new RegExp(`poziomu ${MASTERY_LEVEL}`));
    s.level = MASTERY_LEVEL;
    spendPoints(ruleset, s, { kind: 'master', key: skill });
    expect(skillBonus(ruleset, s, skill)).toBe(base + 2 * ruleset.trainedBonus);
    expect(s.points).toBe(2);
    expect(purchaseBlocked(ruleset, s, { kind: 'train', key: skill })).toMatch(/już/);
  });

  it('a short rest heals k6 + Endurance and eases strain by one, keeping daily abilities spent', () => {
    const s = make('uzdrowiciel', 'end');
    s.hp = 1;
    s.echoStrain = 3;
    s.spent = { 'rece-uzdrowiciela': 2 };
    const healed = shortRest(s, () => 0.5);
    expect(healed).toBe(4 + s.attributes.end);
    expect(s.echoStrain).toBe(2);
    expect(s.spent).toEqual({ 'rece-uzdrowiciela': 2 });
  });
});
