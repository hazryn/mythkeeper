import { itemSlug } from '../src/game/item-art.service';

describe('item pictures', () => {
  it('names the file after the item, without Polish letters or punctuation', () => {
    expect(itemSlug('Fokus Echa (stary pierścień)')).toBe('fokus-echa-stary-pierscien');
    expect(itemSlug('Księga szeptów')).toBe('ksiega-szeptow');
    expect(itemSlug('  Racje na trzy dni! ')).toBe('racje-na-trzy-dni');
  });
});
