import { lacking, lackLine } from '../src/game/belongings';

describe('lacking', () => {
  const kilon = ['Skaner ręczny', 'Nóż sprężynowy', 'Bukłak z wodą ×2'];
  const others = [{ name: 'Bożena', held: ['Pigułki nasenne ×3', 'Latarka'] }];
  const scene = 'Bar Pod Neonem. Na ladzie stoją puste kubki, a pod ścianą leży zwój liny.';

  it('finds a thing another hero carries (Kilon sold the pills Bożena had, 16.12.2026)', () => {
    expect(lacking(['pigułki'], 'Sprzedaję Juno pigułki za sto kredytów', kilon, others, scene)).toEqual([{ thing: 'pigułki', holder: 'Bożena' }]);
  });

  it('lets a hero use what they carry, in any form of the word', () => {
    expect(lacking(['noża', 'bukłak'], 'Przecinam taśmę nożem i piję z bukłaka', kilon, others, scene)).toEqual([]);
  });

  it('finds a thing nobody has and the scene never showed', () => {
    expect(lacking(['granat'], 'Rzucam granat pod drzwi', kilon, others, scene)).toEqual([{ thing: 'granat', holder: null }]);
  });

  it('lets a hero use what lies in the scene or what they take there and then', () => {
    expect(lacking(['lina'], 'Schodzę po linie do piwnicy', kilon, others, scene)).toEqual([]);
    expect(lacking(['łom'], 'Biorę łom zza lady i podważam kratę', kilon, others, scene)).toEqual([]);
  });

  it('a thing another hero carries is missing even when the player takes it', () => {
    expect(lacking(['latarka'], 'Biorę latarkę i świecę w szyb', kilon, others, scene)).toEqual([{ thing: 'latarka', holder: 'Bożena' }]);
  });

  it('leaves money, the body and potions to their own rules', () => {
    expect(lacking(['kredyty', 'ręka', 'mikstura lecznicza'], 'Płacę i piję miksturę', kilon, others, scene, ['mikstura lecznicza', 'mikstura'])).toEqual([]);
  });

  it('tells the GM nothing happens with the thing, and who has it', () => {
    const line = lackLine('Kilon', [{ thing: 'pigułki', holder: 'Bożena' }]);
    expect(line).toContain('pigułki (ma to Bożena, nie Kilon)');
    expect(line).toContain('nie dzieje się wcale');
  });
});
