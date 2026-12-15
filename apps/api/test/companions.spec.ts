import { comesAlong } from '../src/game/turn.service';

/** Who goes along with the heroes: a person taken along, not a thing taken at someone's request, nor a room left behind. */
describe('companions', () => {
  const kasimir = { id: 'kasimir', name: 'Kasimir Varga', stranger: 'Mężczyzna pod drzwiami 31-17', given: 'Kasimir', aliases: ['Kasimir', 'Varga', 'brat Ilse'] };
  const girl = { id: 'x-dziewczyna-z-kapsuly', name: 'Dziewczyna z kapsuły', stranger: 'Dziewczyna z kapsuły', aliases: ['dziewczyna'] };
  const elian = { id: 'x-najmlodszy-z-mezczyzn', name: 'Elian', given: 'Elian', stranger: 'Najmłodszy z mężczyzn', aliases: ['Elian'] };
  const mirella = { id: 'mirella', name: 'Mirella Venn', given: 'Mirella', stranger: 'Gospodyni', aliases: ['Mirella'] };

  it('takes along a person the heroes go with or take with them', () => {
    expect(comesAlong('Idę z Elianem do wozu.', elian)).toBe(true);
    expect(comesAlong('Wychodzimy razem z Mirellą.', mirella)).toBe(true);
    expect(comesAlong('Zabieram Kasimira ze sobą na dół.', kasimir)).toBe(true);
    expect(comesAlong('Idę z dziewczyną do windy.', girl)).toBe(true);
  });

  it('does not take along someone a thing is taken for, nor someone named after the room the hero leaves', () => {
    expect(comesAlong('Dobra, na prośbę Kasimira zabieram te miski i je mu daję.', kasimir)).toBe(false);
    expect(comesAlong('Kradnę ten notatnik i wychodzę z kapsuły, żeby dać go mężczyźnie.', girl)).toBe(false);
    expect(comesAlong('Kradnę ten notatnik i wychodzę z kapsuły, żeby dać go mężczyźnie.', kasimir)).toBe(false);
  });
});
