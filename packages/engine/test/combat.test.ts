import { describe, expect, it } from 'vitest';
import {
  addStrain,
  applyDamage,
  findFoe,
  foesTurn,
  hazardDamage,
  heal,
  healerUsesLeft,
  heroActed,
  heroAttack,
  heroCondition,
  isEncounterOver,
  mentions,
  pickWeapon,
  potionCount,
  rest,
  spellAttack,
  startEncounter,
  weaponAttack,
  woundLabel,
  type Enemy,
} from '../src/combat';
import { buildCharacter } from '../src/character';
import type { Rng } from '../src/dice';
import { ruleset } from './helpers';

/** RNG for mixed dice: each entry is [sides, face] in the order the dice are rolled. */
function rolls(...seq: [number, number][]): Rng {
  const queue = [...seq];
  return () => {
    const next = queue.shift();
    if (!next) throw new Error('rng sequence exhausted');
    const [sides, face] = next;
    return (face - 1) / sides + 0.0001;
  };
}

const bestiary: Enemy[] = [
  { id: 'szeptacz', name: 'Szeptacz', description: '', tactics: '', threat: 1, hp: 6, defense: 11, attack: 3, damage: 'k6', attackName: 'zimny dotyk' },
  { id: 'popielnik', name: 'Popielnik', description: '', tactics: '', threat: 2, hp: 14, defense: 13, attack: 4, damage: 'k8', attackName: 'pazury z kości' },
];

const guardian = buildCharacter(ruleset, {
  name: 'Zbyszko',
  archetype: 'straznik',
  ancestry: ruleset.ancestries[0].id,
  strength: 'str',
  extraSkills: [],
  profile: { concept: '', backstory: '', appearance: '', personality: '', fear: '', goal: '', pronouns: 'on' },
});
const healer = buildCharacter(ruleset, {
  name: 'Ola',
  archetype: 'uzdrowiciel',
  ancestry: ruleset.ancestries[0].id,
  strength: 'per',
  extraSkills: [],
  profile: { concept: '', backstory: '', appearance: '', personality: '', fear: '', goal: '', pronouns: 'ona' },
});

describe('findFoe', () => {
  const enc = () => startEncounter(bestiary, ['szeptacz', 'szeptacz']);
  it('takes the numbered name the phone sends over the kind alone', () => {
    expect(findFoe(enc(), null, 'Atakuję Szeptacz 2, bronią: Miecz')?.uid).toBe('szeptacz-2');
    expect(findFoe(enc(), 'szeptacz', 'Atakuję Szeptacz 2, bronią: Miecz')?.uid).toBe('szeptacz-2');
    expect(findFoe(enc(), 'Szeptacz 1', 'Atakuję Szeptacz 2')?.uid).toBe('szeptacz-1');
    expect(findFoe(enc(), null, 'Tnę szeptacza')?.uid).toBe('szeptacz-1');
  });
});

describe('encounters', () => {
  it('numbers repeated creatures and skips unknown ids', () => {
    const enc = startEncounter(bestiary, ['szeptacz', 'szeptacz', 'popielnik', 'smok']);
    expect(enc.foes.map((f) => [f.uid, f.name])).toEqual([
      ['szeptacz-1', 'Szeptacz 1'],
      ['szeptacz-2', 'Szeptacz 2'],
      ['popielnik', 'Popielnik'],
    ]);
    expect(enc.round).toBe(1);
    expect(enc.acted).toEqual([]);
  });

  it('finds the foe a player means, falling back to the first active one', () => {
    const enc = startEncounter(bestiary, ['szeptacz', 'szeptacz', 'popielnik']);
    expect(findFoe(enc, 'szeptacz-2')?.uid).toBe('szeptacz-2');
    expect(findFoe(enc, 'popielnik')?.uid).toBe('popielnik');
    expect(findFoe(enc, 'tego popielnika z kości')?.uid).toBe('popielnik');
    enc.foes[0].hp = 0;
    expect(findFoe(enc, null)?.uid).toBe('szeptacz-2');
    expect(findFoe(enc, 'ktoś zupełnie inny')?.uid).toBe('szeptacz-2');
  });

  it('ends when every foe is down or gone', () => {
    const enc = startEncounter(bestiary, ['szeptacz', 'popielnik']);
    enc.foes[0].hp = 0;
    expect(isEncounterOver(enc)).toBe(false);
    enc.foes[1].gone = true;
    expect(isEncounterOver(enc)).toBe(true);
    expect(findFoe(enc, 'popielnik')).toBeNull();
  });
});

describe('mentions', () => {
  it('finds inflected creature names', () => {
    expect(mentions('Tnę mieczem najbliższego wilka', 'Wilk z Boru')).toBe(true);
    expect(mentions('strzelam do szeptacza', 'Szeptacz')).toBe(true);
    expect(mentions('rzucam się na rabusia', 'Rabuś z traktu')).toBe(true);
    expect(mentions('Tnę mieczem najbliższego wilka', 'Popielnik')).toBe(false);
    expect(mentions('boję się strachów', 'Strażnik Korzeni')).toBe(false);
  });
});

describe('attacks', () => {
  it('uses Strength in melee, Agility at range and the better one for finesse', () => {
    const sheet = { attributes: { str: 1, agi: 3, end: 0, wit: 0, per: 0, cha: 0 } };
    expect(weaponAttack(sheet, { id: 'm', name: 'Miecz', damage: 'k8', finesse: false, ranged: false })).toEqual({ attribute: 'str', bonus: 3, damageBonus: 1 });
    expect(weaponAttack(sheet, { id: 'l', name: 'Łuk', damage: 'k6', finesse: false, ranged: true })).toEqual({ attribute: 'agi', bonus: 5, damageBonus: 0 });
    expect(weaponAttack(sheet, { id: 's', name: 'Sztylet', damage: 'k4', finesse: true, ranged: false })).toEqual({ attribute: 'agi', bonus: 5, damageBonus: 3 });
  });

  it('picks the weapon the player names and falls back to fists', () => {
    const hunter = { weapons: ruleset.archetypes.find((a) => a.id === 'lowca')!.weapons };
    expect(pickWeapon(hunter, 'strzelam do niego').name).toBe('Kusza');
    expect(pickWeapon(hunter, 'dźgam go nożem').name).toBe('Nóż');
    expect(pickWeapon({ weapons: [] }, 'biję').name).toBe('Pięści');
  });

  it('hits on total >= Defense and applies weapon damage plus Strength', () => {
    const enc = startEncounter(bestiary, ['popielnik']);
    const sword = guardian.weapons[0];
    const bonus = weaponAttack(guardian, sword);
    const needed = 13 - bonus.bonus;
    const roll = heroAttack(guardian, sword, enc.foes[0], 0, rolls([20, needed], [8, 5]));
    expect(roll.hit).toBe(true);
    expect(roll.critical).toBe(false);
    expect(roll.damage).toBe(5 + bonus.damageBonus);
    expect(enc.foes[0].hp).toBe(14 - roll.damage);
    expect(roll.hpAfter).toBe(enc.foes[0].hp);
  });

  it('misses below Defense and on a natural 1 whatever the bonus', () => {
    const enc = startEncounter(bestiary, ['szeptacz']);
    const strong = { name: 'Siłacz', attributes: { str: 20, agi: 0, end: 0, wit: 0, per: 0, cha: 0 } };
    const miss = heroAttack(strong, guardian.weapons[0], enc.foes[0], 0, rolls([20, 1]));
    expect(miss.hit).toBe(false);
    expect(miss.damage).toBe(0);
    expect(enc.foes[0].hp).toBe(6);
  });

  it('a natural 20 always hits and rolls the damage dice twice', () => {
    const enc = startEncounter(bestiary, ['popielnik']);
    const weak = { name: 'Chuchro', attributes: { str: -2, agi: 0, end: 0, wit: 0, per: 0, cha: 0 } };
    const roll = heroAttack(weak, guardian.weapons[0], enc.foes[0], 0, rolls([20, 20], [8, 3], [8, 4]));
    expect(roll.hit).toBe(true);
    expect(roll.critical).toBe(true);
    expect(roll.damageRolls).toEqual([3, 4]);
    expect(roll.damage).toBe(7);
  });

  it('never takes a foe below zero', () => {
    const enc = startEncounter(bestiary, ['szeptacz']);
    const roll = heroAttack(guardian, guardian.weapons[0], enc.foes[0], 0, rolls([20, 19], [8, 8]));
    expect(roll.hpAfter).toBe(0);
    expect(woundLabel(roll.hpAfter, roll.hpMax)).toBe('pokonany');
  });

  it('casts offensive Echo with Reason + 2 and k8', () => {
    const enc = startEncounter(bestiary, ['szeptacz']);
    const mage = { name: 'Lira', attributes: { str: 0, agi: 0, end: 0, wit: 3, per: 0, cha: 0 } };
    const roll = spellAttack(mage, 'Żar', enc.foes[0], 0, rolls([20, 6], [8, 4]));
    expect(roll.bonus).toBe(5);
    expect(roll.hit).toBe(true);
    expect(roll.damage).toBe(4);
  });
});

describe('rounds', () => {
  it('lets the foes act once every standing hero has acted', () => {
    const enc = startEncounter(bestiary, ['szeptacz']);
    expect(heroActed(enc, 1, [1, 2])).toBe(false);
    expect(heroActed(enc, 1, [1, 2])).toBe(false);
    expect(heroActed(enc, 2, [1, 2])).toBe(true);
  });

  it('a lone hero triggers the foes after every action', () => {
    const enc = startEncounter(bestiary, ['szeptacz']);
    expect(heroActed(enc, 1, [1])).toBe(true);
  });

  it('foes attack standing heroes, then the next round starts', () => {
    const enc = startEncounter(bestiary, ['szeptacz', 'szeptacz']);
    const heroes = [
      { seatNo: 1, name: 'Zbyszko', defense: 10, hp: 0, hpMax: 14 },
      { seatNo: 2, name: 'Ola', defense: 10, hp: 9, hpMax: 12 },
    ];
    enc.acted = [2];
    // Target pick, k20, damage for each foe.
    const out = foesTurn(enc, heroes, rolls([2, 1], [20, 15], [6, 4], [2, 1], [20, 2]));
    expect(out).toHaveLength(2);
    expect(out.every((r) => r.target === 'Ola')).toBe(true);
    expect(out[0].hit).toBe(true);
    expect(out[0].damage).toBe(4);
    expect(out[1].hit).toBe(false);
    expect(heroes[1].hp).toBe(5);
    expect(heroes[0].hp).toBe(0);
    expect(enc.round).toBe(2);
    expect(enc.acted).toEqual([]);
  });

  it('stops attacking once every hero is on the edge', () => {
    const enc = startEncounter(bestiary, ['popielnik', 'szeptacz']);
    const heroes = [{ seatNo: 1, name: 'Zbyszko', defense: 10, hp: 2, hpMax: 14 }];
    const out = foesTurn(enc, heroes, rolls([1, 1], [20, 18], [8, 6]));
    expect(out).toHaveLength(1);
    expect(heroes[0].hp).toBe(0);
    expect(heroCondition(heroes[0])).toBe('na krawędzi');
  });
});

describe('harm, healing and rest', () => {
  it('hurts only on risky failures', () => {
    expect(hazardDamage(0, 'critical_failure', rolls())).toBe(0);
    expect(hazardDamage(2, 'success', rolls())).toBe(0);
    expect(hazardDamage(1, 'success_at_cost', rolls())).toBe(0);
    expect(hazardDamage(2, 'success_at_cost', rolls([6, 5]))).toBe(3);
    expect(hazardDamage(1, 'failure', rolls([4, 3]))).toBe(3);
    expect(hazardDamage(3, 'critical_failure', rolls([10, 7], [10, 2]))).toBe(9);
    // A mishap below deadly risk never puts a hero on the edge; deadly risk still can.
    expect(hazardDamage(2, 'failure', rolls([6, 6]), 4)).toBe(3);
    expect(hazardDamage(2, 'failure', rolls([6, 6]), 1)).toBe(0);
    expect(hazardDamage(3, 'failure', rolls([10, 10]), 4)).toBe(10);
  });

  it('clamps damage and healing to the sheet', () => {
    const s = { hp: 5, hpMax: 12 };
    expect(applyDamage(s, 9)).toEqual({ before: 5, after: 0 });
    expect(heal(s, 4)).toEqual({ before: 0, after: 4 });
    expect(heal(s, 40)).toEqual({ before: 4, after: 12 });
  });

  it('counts potions from the starting equipment and from the counter', () => {
    expect(healer.potions).toBe(2);
    expect(guardian.potions).toBe(0);
    expect(potionCount({ equipment: ['Sierp', '2 mikstury lecznicze', 'Mikstura z jagód'] })).toBe(3);
    expect(potionCount({ potions: 0, equipment: ['2 mikstury lecznicze'] })).toBe(0);
  });

  it('gives the healer three uses a day, restored by rest', () => {
    const sheet = structuredClone(healer);
    expect(healerUsesLeft(sheet)).toBe(3);
    sheet.spent = { 'rece-uzdrowiciela': 3 };
    expect(healerUsesLeft(sheet)).toBe(0);
    expect(healerUsesLeft(guardian)).toBe(0);
    sheet.hp = 1;
    sheet.echoStrain = 4;
    rest(sheet);
    expect(sheet.hp).toBe(sheet.hpMax);
    expect(sheet.echoStrain).toBe(0);
    expect(healerUsesLeft(sheet)).toBe(3);
  });

  it('charges the price of magic when strain goes over the maximum', () => {
    const s = { echoStrain: 5, echoMax: 6 };
    expect(addStrain(s)).toEqual({ strain: 6, price: false });
    expect(addStrain(s)).toEqual({ strain: 6, price: true });
  });
});
