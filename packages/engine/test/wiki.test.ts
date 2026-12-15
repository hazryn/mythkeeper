import { describe, expect, it } from 'vitest';
import { gmText, parseWiki, plainWiki, playerText, relevantPages, wikiLinks } from '../src/wiki';

const page = `## Fenrowie

Wilczy lud z [[varkhen|gór Varkhenu]]. Strzegą przełęczy, jak **stado**, i *nigdy* nie zostawiają swoich. Zobacz też [[fenrhaug]].

- Honor stada
- Pieśń na [[fenrhaug]]

:::gm
Prawdziwy powód: pilnują wejścia do [[tharnhal]].
:::

> Stado pamięta.`;

describe('wiki', () => {
  it('hides the Game Master secrets from the players and keeps them for the AI', () => {
    expect(playerText(page)).not.toContain('Prawdziwy powód');
    expect(playerText(page)).toContain('Stado pamięta.');
    expect(gmText(page)).toContain('Prawdziwy powód: pilnują wejścia');
    expect(gmText(page)).not.toContain(':::');
  });

  it('finds the links once each and turns them into words for the model', () => {
    expect(wikiLinks(page)).toEqual(['varkhen', 'fenrhaug', 'tharnhal']);
    expect(plainWiki('Do [[fenrhaug]] i [[varkhen|gór]], **szybko**.', (id) => (id === 'fenrhaug' ? 'Fenrhaug' : undefined))).toBe('Do Fenrhaug i gór, szybko.');
  });

  it('parses headings, paragraphs, lists, quotes and inline marks into blocks', () => {
    const blocks = parseWiki(playerText(page), (id) => ({ fenrhaug: 'Fenrhaug' })[id]);
    expect(blocks.map((b) => b.t)).toEqual(['heading', 'paragraph', 'list', 'quote']);
    const para = blocks[1] as Extract<(typeof blocks)[number], { t: 'paragraph' }>;
    expect(para.inlines).toContainEqual({ t: 'link', page: 'varkhen', text: 'gór Varkhenu' });
    expect(para.inlines).toContainEqual({ t: 'link', page: 'fenrhaug', text: 'Fenrhaug' });
    expect(para.inlines).toContainEqual({ t: 'strong', text: 'stado' });
    expect(para.inlines).toContainEqual({ t: 'em', text: 'nigdy' });
    const list = blocks[2] as Extract<(typeof blocks)[number], { t: 'list' }>;
    expect(list.items).toHaveLength(2);
  });

  it('treats markup it does not know as plain text, never as HTML', () => {
    const blocks = parseWiki('<script>alert(1)</script> zwykły tekst');
    expect(blocks).toEqual([{ t: 'paragraph', inlines: [{ t: 'text', text: '<script>alert(1)</script> zwykły tekst' }] }]);
  });
});

describe('pages for the AI', () => {
  const pages = [
    { id: 'fenrowie', title: 'Fenrowie', aliases: ['wilczy lud', 'Fenr'] },
    { id: 'bryndale', title: 'Bryndale', aliases: [] },
    { id: 'sylvennar', title: 'Sylvennar', aliases: ['las'] },
    { id: 'nahl', title: 'Nahl', aliases: [] },
  ];

  it('keeps the pages always in play and adds those named in what was said, declined or not', () => {
    const got = relevantPages(pages, ['Idziemy do Bryndalu', 'Pytam o wilczy lud z gór'], ['sylvennar'], 5).map((p) => p.id);
    expect(got).toEqual(['sylvennar', 'fenrowie', 'bryndale']);
  });

  it('stops at the limit and matches names only where a word starts', () => {
    expect(relevantPages(pages, ['Fenrów spotkałem w Bryndale'], [], 1).map((p) => p.id)).toEqual(['fenrowie']);
    expect(relevantPages(pages, ['W Nahlu nikt nie pamięta', 'banahl'], [], 5).map((p) => p.id)).toEqual(['nahl']);
    expect(relevantPages(pages, ['banahl'], [], 5)).toEqual([]);
  });

  it('does not take a common word for a proper name that looks like it', () => {
    const lore = [
      { id: 'ludzie', title: 'Ludzie', aliases: ['Człowiek'] },
      { id: 'zar', title: 'Szkoła Żaru', aliases: ['Żar'] },
      { id: 'nic', title: 'Szkoła Nici', aliases: ['Nić'] },
      { id: 'ogniwa', title: 'Rada Ogniw', aliases: ['Pamiętający'] },
    ];
    const ids = (said: string) => relevantPages(lore, [said], [], 5).map((p) => p.id);
    expect(ids('Ci ludzie kłamią, a człowiek przy drzwiach milczy.')).toEqual([]);
    expect(ids('Zaraza przyszła z Żarnowca.')).toEqual([]);
    expect(ids('Nic nie widzę w tej mgle.')).toEqual([]);
    expect(ids('Czy ktoś to pamięta?')).toEqual([]);
    expect(ids('Pytam o magię Żaru i o Nić.')).toEqual(['zar', 'nic']);
    expect(ids('Pamiętający z Rady Ogniw coś wiedzą.')).toEqual(['ogniwa']);
  });

  it('reads a line typed in lower case or without Polish letters leniently', () => {
    expect(relevantPages(pages, ['idziemy do bryndalu i do nahlu'], [], 5).map((p) => p.id)).toEqual(['bryndale', 'nahl']);
    expect(relevantPages([{ id: 'zar', title: 'Szkoła Żaru', aliases: ['Żar'] }], ['pytam o zar'], [], 5).map((p) => p.id)).toEqual(['zar']);
  });
});
