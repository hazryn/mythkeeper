import { describe, expect, it } from 'vitest';
import { PLACE_LOG } from '../src/api';
import { logPlace, placeHistory } from '../src/places';

describe('place history', () => {
  it('keeps what happened in each place, skipping repeats and letting the oldest go', () => {
    let log = logPlace({}, 'karczma', [{ kind: 'clue', text: 'Kestrin zna imię Varrow.' }]);
    log = logPlace(log, 'karczma', [{ kind: 'clue', text: 'Kestrin zna imię Varrow' }, { kind: 'milestone', text: 'Odkrycie zeszytu zapomnianych imion' }]);
    expect(log.karczma).toEqual([{ kind: 'clue', text: 'Kestrin zna imię Varrow.' }, { kind: 'milestone', text: 'Odkrycie zeszytu zapomnianych imion' }]);
    const finds = ['Podkowa', 'Lampa', 'Sznur', 'Dzwonek', 'Kości', 'Klucz', 'Pierścień', 'Księga', 'Siodło', 'Nóż', 'Pióro', 'Kubek', 'Maska', 'Świeca', 'Moneta'];
    for (const f of finds) log = logPlace(log, 'stajnia', [{ kind: 'clue', text: `${f} leży w sianie` }]);
    expect(log.stajnia).toHaveLength(PLACE_LOG);
    expect(log.stajnia![0]!.text).toBe(`${finds[finds.length - PLACE_LOG]} leży w sianie`);
  });

  it('recalls the current place in full and the others in a line of turning points', () => {
    const log = {
      karczma: [{ kind: 'clue' as const, text: 'Ślady prowadzą do stajni.' }],
      stajnia: [{ kind: 'clue' as const, text: 'Koń jest spłoszony.' }, { kind: 'milestone' as const, text: 'Uwolnienie ducha Kestrina' }],
      piwnica: [{ kind: 'quest' as const, text: 'Obiecali wrócić z lampą.' }],
      gdzies: [{ kind: 'clue' as const, text: 'Miejsce spoza tej opowieści.' }],
    };
    const names: Record<string, string> = { karczma: 'Karczma', stajnia: 'Stajnia', piwnica: 'Piwnica' };
    const h = placeHistory(log, 'karczma', (id) => names[id] ?? null);
    expect(h.here).toEqual(log.karczma);
    expect(h.elsewhere).toEqual(['Stajnia: Uwolnienie ducha Kestrina.', 'Piwnica: Obiecali wrócić z lampą.']);
    expect(placeHistory(log, null, (id) => names[id] ?? null).here).toEqual([]);
  });
});
