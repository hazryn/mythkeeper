import { resolve } from 'node:path';
import { loadLibrary } from '@mythkeeper/engine';
import { adventureConceptMessages, type AdventureSetting } from '../src/llm/adventure-prompts';
import { carried, gmRules } from '../src/llm/prompts';
import { isMoney } from '../src/game/mechanics.service';

/** The words a world brings to the prompts: Eryndor keeps its dark-fantasy wording, Kalvera gets its own. */
describe('world words in the prompts', () => {
  const lib = loadLibrary(resolve(__dirname, '..', '..', '..', 'content'));
  const eryndor = lib.worlds.get('eryndor')!.world;
  const kalvera = lib.worlds.get('kalvera')!.world;

  it('puts the world rule on names and the world own rules into the GM rules, with the ruleset money', () => {
    const e = gmRules(eryndor, lib.rulesets.get('d20-mythkeeper')!.terms);
    expect(e).toContain('\nŚWIAT\n- Imiona i nazwy, które wymyślasz, brzmią jak z fantasy (Borvin, Jorunn, Selvareth), nigdy jak polskie (Jagna, Bogumił, Brzeziny). Ludzie przeważają, ale bywają też przedstawiciele innych ludów świata.\n\nROZSTRZYGNIĘCIA');
    expect(e).toContain('trzydzieści sześć srebrnych koron');
    const k = gmRules(kalvera, lib.rulesets.get('d20-kalvera')!.terms);
    expect(k).toContain('trzydzieści sześć kredytów');
    expect(k).toContain('portowego megamiasta');
    expect(k).toContain('To świat technologii, nie magii');
    expect(k).not.toContain('brzmią jak z fantasy');
  });

  it('gives the adventure writer the world tone and names', () => {
    const setting = (w: typeof eryndor): AdventureSetting => ({ worldName: w.name, worldSummary: w.summary, place: { name: 'Ul 14', regionName: 'Pierścień', about: 'Wieża kapsuł.' }, gm: w.gm });
    const lore = { place: null, region: null, peoples: [], factions: [], creatures: [] };
    const e = adventureConceptMessages(setting(eryndor), lore as never, null, []).map((m) => m.content).join('\n');
    expect(e).toContain('Ton: mroczna baśń. Świat nie jest zły, świat jest ranny');
    expect(e).toContain('(Echo, istota, stronnictwo, czyjaś wina)');
    const k = adventureConceptMessages(setting(kalvera), lore as never, null, []).map((m) => m.content).join('\n');
    expect(k).toContain('Ton: neonowy noir');
    expect(k).not.toContain('Echo, istota');
  });

  it('knows the money of both worlds, so a banknote is no thing for the pack', () => {
    for (const m of ['Sakiewka z monetami', 'Banknotówka Związku Tamy', 'Czip z kredytami', 'Portfel']) expect([m, isMoney(m)]).toEqual([m, true]);
    for (const t of ['Klucz do kapsuły 31-17', 'Notes laborantki', 'Bukłak z wodą']) expect([t, isMoney(t)]).toEqual([t, false]);
  });

  it('leaves the healing potions out of the equipment by the ruleset word', () => {
    const r = lib.rulesets.get('d20-mythkeeper')!;
    expect(carried(r, ['Kij', '2 mikstury lecznicze'])).toEqual(['Kij']);
    expect(carried(lib.rulesets.get('d20-kalvera')!, ['Skalpel', 'Opatrunki żelowe'])).toEqual(['Skalpel', 'Opatrunki żelowe']);
  });
});
