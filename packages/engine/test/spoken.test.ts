import { describe, expect, it } from 'vitest';
import { polishNumber, spokenNumbers } from '../src/spoken';

describe('polishNumber', () => {
  it('says whole numbers the Polish way', () => {
    expect(polishNumber(0)).toBe('zero');
    expect(polishNumber(17)).toBe('siedemnaście');
    expect(polishNumber(31)).toBe('trzydzieści jeden');
    expect(polishNumber(500)).toBe('pięćset');
    expect(polishNumber(1000)).toBe('tysiąc');
    expect(polishNumber(2091)).toBe('dwa tysiące dziewięćdziesiąt jeden');
    expect(polishNumber(12_000)).toBe('dwanaście tysięcy');
    expect(polishNumber(22_000)).toBe('dwadzieścia dwa tysiące');
    expect(polishNumber(4000)).toBe('cztery tysiące');
    expect(polishNumber(5_000_000)).toBe('pięć milionów');
  });
});

describe('spokenNumbers', () => {
  it('reads a door code group by group', () => {
    expect(spokenNumbers('Mężczyzna pod drzwiami 31-17 wciąż stoi w cieniu.')).toBe('Mężczyzna pod drzwiami trzydzieści jeden siedemnaście wciąż stoi w cieniu.');
  });

  it('reads clock times as hours', () => {
    expect(spokenNumbers('NIE ODBIERAĆ O 3:17')).toBe('NIE ODBIERAĆ O trzeciej siedemnaście');
    expect(spokenNumbers('Jest 3:17.')).toBe('Jest trzecia siedemnaście.');
    expect(spokenNumbers('o 2:30')).toBe('o drugiej trzydzieści');
    expect(spokenNumbers('o 23:05')).toBe('o dwudziestej trzeciej zero pięć');
    expect(spokenNumbers('o 12:00')).toBe('o dwunastej');
  });

  it('reads amounts, decimals, percents, ranges and codes with leading zeros', () => {
    expect(spokenNumbers('Kara 500 kr.')).toBe('Kara pięćset kr.');
    expect(spokenNumbers('3,5 litra')).toBe('trzy przecinek pięć litra');
    expect(spokenNumbers('50% raty')).toBe('pięćdziesiąt procent raty');
    expect(spokenNumbers('1–2 sk')).toBe('jeden do dwa sk');
    expect(spokenNumbers('agent 007')).toBe('agent zero zero siedem');
  });

  it('keeps numbers glued to letters apart and leaves text without digits alone', () => {
    expect(spokenNumbers('piętro 31B')).toBe('piętro trzydzieści jeden B');
    expect(spokenNumbers('Ul 14 i k20')).toBe('Ul czternaście i k dwadzieścia');
    const plain = 'Deszcz bębni o blachę.';
    expect(spokenNumbers(plain)).toBe(plain);
  });
});
