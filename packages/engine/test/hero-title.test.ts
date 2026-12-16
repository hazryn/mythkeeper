import { describe, expect, it } from 'vitest';
import { heroTitle } from '../src/ruleset';

describe('heroTitle', () => {
  it('names a path or a people in the hero\'s grammatical gender', () => {
    const szwacz = { name: 'Szwacz', nameFem: 'Szwaczka' };
    expect(heroTitle(szwacz, 'ona')).toBe('Szwaczka');
    expect(heroTitle(szwacz, 'on')).toBe('Szwacz');
    expect(heroTitle({ name: 'Widmo' }, 'ona')).toBe('Widmo');
    expect(heroTitle(undefined, 'ona')).toBeUndefined();
  });
});
