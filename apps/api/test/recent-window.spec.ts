import { recentShown } from '../src/game/session.service';

describe('the window of last exchanges in the GM prompt', () => {
  it('only grows for a while, so the start of the prompt stays the same between turns, then jumps forward', () => {
    const first = (count: number) => count - recentShown(count);
    expect(recentShown(4)).toBe(4);
    expect(recentShown(10)).toBe(10);
    // From the 11th line on the first line shown stays put for 20 lines, then moves by 20.
    for (let n = 11; n < 30; n++) expect(first(n)).toBe(0);
    expect(first(30)).toBe(20);
    for (let n = 30; n < 50; n++) expect(first(n)).toBe(20);
    for (let n = 1; n < 200; n++) expect(recentShown(n)).toBeGreaterThanOrEqual(Math.min(n, 10));
    for (let n = 1; n < 200; n++) expect(recentShown(n)).toBeLessThanOrEqual(29);
  });
});
