import { describe, expect, it } from 'vitest';
import { buildCharacter } from '../src/character';
import { carriedElixirs, rulesetWikiPages, elixirCount, findKnownSpell, fitsSpell, giveElixir, knownSpells, learnableSpells, purse, settleTrade } from '../src/magic';
import { purchaseBlocked, purchaseCost, spendPoints } from '../src/progress';
import { HEALING_ELIXIR, validateRuleset, type Ruleset } from '../src/ruleset';
import { ruleset as base } from './helpers';

const mage = base.archetypes.find((a) => a.schools.includes('korzen'))!;
const ruleset: Ruleset = {
  ...base,
  spells: [
    { id: 'mowa-zwierzat', name: 'Mowa zwierząt', school: 'korzen', tier: 'czar', level: 1, strain: 1, dc: 0, effect: 'Rozmowa ze zwierzęciem przez scenę.' },
    { id: 'zielony-plomyk', name: 'Zielony płomyk', school: 'korzen', tier: 'sztuczka', level: 1, strain: 0, dc: 0, effect: 'Światło w dłoni.' },
    { id: 'wezwanie-stada', name: 'Wezwanie stada', school: 'korzen', tier: 'rytual', level: 5, strain: 3, dc: 15, effect: 'Zwierzęta z okolicy przychodzą pomóc.' },
    { id: 'iskra', name: 'Iskra', school: 'zar', tier: 'sztuczka', level: 1, strain: 0, dc: 0, damage: '1k6', effect: 'Pocisk ognia.' },
  ],
  elixirs: [
    { id: HEALING_ELIXIR, name: 'Mikstura lecznicza', effect: 'Leczy rany.', heal: '2k4+2', rarity: 'pospolity', price: 10 },
    { id: 'kocie-oko', name: 'Kocie Oko', effect: 'Widzisz w ciemności do końca sceny.', rarity: 'rzadki', price: 40 },
  ],
  archetypes: base.archetypes.map((a) => (a.id === mage.id ? { ...a, spells: ['zielony-plomyk'] } : a)),
};

const hero = () => {
  const s = buildCharacter(ruleset, { name: 'Test', archetype: mage.id, ancestry: ruleset.ancestries[0]!.id, strength: 'wit', extraSkills: [], profile: { concept: '', backstory: '', appearance: '', personality: '', fear: '', goal: '', pronouns: 'on' } });
  s.points = 10;
  return s;
};

describe('magic', () => {
  it('starts heroes with their path’s spells and offers the rest of their schools only', () => {
    const s = hero();
    expect(knownSpells(ruleset, s).map((x) => x.id)).toEqual(['zielony-plomyk']);
    expect(learnableSpells(ruleset, s).map((x) => x.id)).toEqual(['mowa-zwierzat', 'wezwanie-stada']);
    expect(findKnownSpell(ruleset, s, 'Zielony płomyk')?.id).toBe('zielony-plomyk');
    expect(findKnownSpell(ruleset, s, 'iskra')).toBeNull();
  });

  it('sells spells for points by tier, within the hero’s schools and level', () => {
    const s = hero();
    expect(purchaseCost(ruleset, s, { kind: 'spell', key: 'mowa-zwierzat' })).toBe(2);
    expect(purchaseCost(ruleset, s, { kind: 'spell', key: 'wezwanie-stada' })).toBe(3);
    expect(purchaseBlocked(ruleset, s, { kind: 'spell', key: 'iskra' })).toMatch(/nie zna szkoły Żar/);
    expect(purchaseBlocked(ruleset, s, { kind: 'spell', key: 'wezwanie-stada' })).toBe('Ten czar od poziomu 5.');
    expect(purchaseBlocked(ruleset, s, { kind: 'spell', key: 'zielony-plomyk' })).toBe('Ten czar już znasz.');
    expect(purchaseBlocked(ruleset, s, { kind: 'spell', key: 'nic-takiego' })).toBe('Nie ma takiego czaru.');
    spendPoints(ruleset, s, { kind: 'spell', key: 'mowa-zwierzat' });
    expect(s.spells).toEqual(['zielony-plomyk', 'mowa-zwierzat']);
    expect(s.points).toBe(8);
  });

  it('lets every path dip into a side school: tricks and spells up to level 10, never rituals', () => {
    const fighter = buildCharacter(ruleset, { name: 'Wojak', archetype: 'straznik', ancestry: ruleset.ancestries[0]!.id, strength: 'str', extraSkills: [], profile: { concept: '', backstory: '', appearance: '', personality: '', fear: '', goal: '', pronouns: 'on' } });
    fighter.minorSchools = ['korzen'];
    fighter.level = 12;
    fighter.points = 10;
    expect(learnableSpells(ruleset, fighter).map((x) => x.id)).toEqual(['mowa-zwierzat', 'zielony-plomyk']);
    expect(purchaseBlocked(ruleset, fighter, { kind: 'spell', key: 'wezwanie-stada' })).toBe('Rytuały szkoły Korzeń zna tylko ten, dla kogo to główna szkoła.');
    expect(purchaseBlocked(ruleset, fighter, { kind: 'spell', key: 'iskra' })).toMatch(/nie zna szkoły/);
    expect(purchaseBlocked(ruleset, fighter, { kind: 'spell', key: 'mowa-zwierzat' })).toBeNull();
  });

  it('settles a purchase whole: no elixir without the coins for it', () => {
    const sheet = { coins: 12, elixirs: {}, potions: 0, equipment: [] } as unknown as Parameters<typeof settleTrade>[0];
    expect(settleTrade(sheet, [-20], [{ id: 'kocie-oko', count: 1 }])).toEqual({ paid: false, coins: 0, elixirs: [], short: 8 });
    expect(sheet.coins).toBe(12);
    expect(elixirCount(sheet, 'kocie-oko')).toBe(0);
    expect(settleTrade(sheet, [-10], [{ id: 'kocie-oko', count: 1 }])).toMatchObject({ paid: true, coins: -10 });
    expect(purse(sheet)).toBe(2);
    expect(elixirCount(sheet, 'kocie-oko')).toBe(1);
    settleTrade(sheet, [25], []);
    expect(purse(sheet)).toBe(27);
  });

  it('counts elixirs, the healing potion on its own counter, never below zero', () => {
    const s = hero();
    const potions = elixirCount(s, HEALING_ELIXIR);
    expect(giveElixir(s, 'kocie-oko', 2)).toBe(2);
    expect(giveElixir(s, HEALING_ELIXIR, 1)).toBe(potions + 1);
    expect(s.potions).toBe(potions + 1);
    expect(carriedElixirs(ruleset, s).map((e) => [e.elixir.id, e.count])).toEqual([[HEALING_ELIXIR, potions + 1], ['kocie-oko', 2]]);
    expect(giveElixir(s, 'kocie-oko', -5)).toBe(0);
    expect(s.elixirs).toEqual({});
  });

  it('rejects a spell book that does not add up', () => {
    const broken: Ruleset = { ...ruleset, spells: [...ruleset.spells, { ...ruleset.spells[0]!, school: 'nieznana' }], archetypes: ruleset.archetypes.map((a) => (a.id === mage.id ? { ...a, spells: ['iskra', 'brak'] } : a)) };
    const problems = validateRuleset(broken);
    expect(problems).toContain('duplicate spell id: mowa-zwierzat');
    expect(problems).toContain('spell mowa-zwierzat of unknown school nieznana');
    expect(problems).toContain(`archetype ${mage.id} starts with spell iskra of a school it does not know`);
    expect(problems).toContain(`archetype ${mage.id} starts with unknown spell brak`);
  });

  it('makes wiki pages of the spell book and the elixirs, so the wiki says what the game does', () => {
    const pages = rulesetWikiPages(ruleset);
    expect(pages.map((p) => p.id)).toEqual(['ksiega-zar', 'ksiega-korzen', 'eliksiry']);
    const korzen = pages.find((p) => p.id === 'ksiega-korzen')!;
    expect(korzen.body.indexOf('## Sztuczki')).toBeLessThan(korzen.body.indexOf('## Czary'));
    expect(korzen.body).toContain('- **Mowa zwierząt** (poziom 1, Napięcie 1): Rozmowa ze zwierzęciem przez scenę.');
    expect(korzen.body).toContain('test Wiedzy tajemnej 15');
    expect(pages.find((p) => p.id === 'eliksiry')!.body).toContain('**Kocie Oko** (około 40 srebrnych koron)');
  });
});

describe('fitsSpell', () => {
  const terms = { terms: { ...base.terms, spell: 'program', cast: { me: 'Odpalam', you: 'Odpalasz', they: 'odpala' } } };
  const blur = { name: 'Rozmycie', effect: 'Na kilka chwil twoja sylwetka rozmywa się w deszczu i neonie: masz przewagę na ukrycie się albo zniknięcie w tłumie.' };

  it('refuses a hero\'s only spell for plugging a scanner into the intercom', () => {
    expect(fitsSpell(terms, 'Podpinam skaner do domofonu w chłodni i puszczam dowód z Laboratorium K na wszystkie domofony w Ulu, niech każdy lokator usłyszy.', blur)).toBe(false);
  });

  it('takes the spell named, its effect told in other words, or a cast said aloud', () => {
    expect(fitsSpell(terms, 'Rozmywam się w tłumie przy straganie.', blur)).toBe(true);
    expect(fitsSpell(terms, 'Znikam między ludźmi, zanim mnie zauważą.', blur)).toBe(true);
    expect(fitsSpell(terms, 'Odpalam to, co mam w ramieniu.', blur)).toBe(true);
  });
});
