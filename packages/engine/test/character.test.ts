import { describe, expect, it } from 'vitest';
import { CharacterBuildError, CharacterChoice, buildCharacter, skillBonus, skillName } from '../src/character';
import { ruleset } from './helpers';

const profile = { concept: 'Weteran', backstory: '', appearance: 'Blizna przez policzek', personality: '', fear: 'Ciemność', goal: '', pronouns: 'on' as const };

function choice(over: Partial<CharacterChoice>): CharacterChoice {
  return { name: 'Aren', archetype: 'straznik', ancestry: 'durn', strength: 'str', extraSkills: [], profile, ...over };
}

describe('buildCharacter', () => {
  it('builds a guardian durn with capped strength and redistributed point', () => {
    const sheet = buildCharacter(ruleset, choice({}));
    // straznik str+2 end+1, durn end+1, strength str+1 -> str 3, end 2
    expect(sheet.attributes).toEqual({ str: 3, agi: 0, end: 2, wit: 0, per: 0, cha: 0 });
    // hp = 8 + 2*2 + 4 (archetype) + 2 (durn)
    expect(sheet.hpMax).toBe(18);
    expect(sheet.hp).toBe(18);
    // defense = 10 + min(agi 0, cap 2) + medium 2 + shield 1
    expect(sheet.defense).toBe(13);
    expect(sheet.trained).toEqual(['athletics', 'intimidation', 'perception']);
    expect(sheet.abilities.map((a) => a.id)).toEqual(['oslona', 'oko-rzemieslnika']);
    expect(sheet.level).toBe(1);
  });

  it('moves points over the cap to the next archetype attribute', () => {
    // dyplomata cha+2 wit+1, aeliri wit+1, strength wit -> wit would be 3, ok; strength cha -> cha 3
    const sheet = buildCharacter(ruleset, choice({ archetype: 'tkacz-echa', ancestry: 'aeliri', strength: 'wit' }));
    // tkacz wit+2 cha+1, aeliri wit+1, strength wit+1 -> wit 4 capped to 3, overflow 1 -> cha 2
    expect(sheet.attributes.wit).toBe(3);
    expect(sheet.attributes.cha).toBe(2);
    expect(sheet.echoMax).toBe(8);
    expect(sheet.schools).toEqual(['zar', 'szept']);
  });

  it('gives humans a free attribute point and an extra trained skill', () => {
    const sheet = buildCharacter(ruleset, choice({ archetype: 'cien', ancestry: 'czlowiek', strength: 'cha', anyAttribute: 'per', extraSkills: ['perception'] }));
    expect(sheet.attributes).toMatchObject({ agi: 2, cha: 2, per: 1 });
    expect(sheet.trained).toEqual(['stealth', 'sleight', 'deception', 'perception']);
  });

  it('ignores invalid or duplicated extra skills and falls back to the first free one', () => {
    const sheet = buildCharacter(ruleset, choice({ archetype: 'cien', ancestry: 'czlowiek', strength: 'agi', extraSkills: ['stealth', 'flying'] }));
    expect(sheet.trained).toEqual(['stealth', 'sleight', 'deception', 'athletics']);
  });

  it('computes defense for heavy, light and no armour', () => {
    const healer = buildCharacter(ruleset, choice({ archetype: 'uzdrowiciel', ancestry: 'sylvar', strength: 'agi' }));
    expect(healer.defense).toBe(10 + 2);
    const rogue = buildCharacter(ruleset, choice({ archetype: 'cien', ancestry: 'sylvar', strength: 'agi' }));
    // agi 2 +1 sylvar +1 strength = 4 -> capped 3, overflow to cha
    expect(rogue.attributes.agi).toBe(3);
    expect(rogue.defense).toBe(10 + 3 + 1);
  });

  it('rejects unknown archetypes and ancestries', () => {
    expect(() => buildCharacter(ruleset, choice({ archetype: 'kosmonauta' }))).toThrow(CharacterBuildError);
    expect(() => buildCharacter(ruleset, choice({ ancestry: 'krasnolud' }))).toThrow(CharacterBuildError);
  });

  it('builds every archetype and ancestry combination without breaking the cap', () => {
    for (const a of ruleset.archetypes) {
      for (const b of ruleset.ancestries) {
        const s = buildCharacter(ruleset, choice({ archetype: a.id, ancestry: b.id, strength: 'str' }));
        expect(Math.max(...Object.values(s.attributes))).toBeLessThanOrEqual(ruleset.maxStartingAttribute);
        const total = Object.values(s.attributes).reduce((x, y) => x + y, 0);
        expect(total).toBe(3 + 1 + 1 + (b.id === 'czlowiek' ? 0 : 0));
        expect(s.hpMax).toBeGreaterThan(0);
      }
    }
  });
});

describe('skills', () => {
  it('adds attribute and trained bonus', () => {
    const sheet = buildCharacter(ruleset, choice({ archetype: 'dyplomata', ancestry: 'czlowiek', strength: 'cha', anyAttribute: 'wit' }));
    expect(skillBonus(ruleset, sheet, 'persuasion')).toBe(3 + 2);
    expect(skillBonus(ruleset, sheet, 'athletics')).toBe(2); // humans get the first free skill when none is chosen
    expect(skillBonus(ruleset, sheet, 'stealth')).toBe(0);
    expect(skillBonus(ruleset, sheet, 'unknown')).toBe(0);
    expect(skillName(ruleset, 'persuasion')).toBe('Perswazja');
    expect(skillName(ruleset, 'xyz')).toBe('xyz');
  });
});
