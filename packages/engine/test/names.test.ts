import { describe, expect, it } from 'vitest';
import { heardNames, maskUnheard, nameLabel, nameLines, portraitCaption, roleCaption, saysName, unheardNames } from '../src/names';

const osmy = { id: 'osmy', name: 'Kostek Wierzba', stranger: 'Chłopak w kożuchu', given: 'Kostek', family: 'Wierzba' };
const jagna = { id: 'jagna', name: 'Jagna Mrozowa', stranger: 'Karczmarka', given: 'Jagna', family: 'Mrozowa' };
const jarosz = { id: 'jarosz', name: 'Jarosz' };

describe('names the table learns by hearing them', () => {
  it('recognises a name in any case, mobile e included', () => {
    for (const t of ['Ósmy wpis należy do Kostka Wierzby.', 'Kostek kiwa głową.', 'Podaj to Kostkowi.']) expect(saysName(t, 'Kostek')).toBe(true);
    for (const t of ['Jagnę boli głowa.', 'Bez Jagny nikt nie przeżyje.', 'Jagno, otwórz!']) expect(saysName(t, 'Jagna')).toBe(true);
    expect(saysName('Siedzi tu pan Szczygła brat.', 'Szczygieł')).toBe(true);
  });

  it('does not take other words for a name', () => {
    expect(saysName('Rzucam kostką do gry.', 'Kostek')).toBe(false);
    expect(saysName('Wierzę ci, chłopcze.', 'Wierzba')).toBe(false);
    expect(saysName('Kostnica stoi za wzgórzem.', 'Kostek')).toBe(false);
  });

  it('learns the first name and the surname separately, and never forgets them', () => {
    let known = {};
    known = { ...known, ...heardNames([osmy, jagna, jarosz], known, 'Chłopak szepcze: Kostek. Tak mnie wołali.') };
    expect(known).toEqual({ osmy: { given: true, family: false } });
    known = { ...known, ...heardNames([osmy, jagna], known, 'Karczmarka milczy.') };
    expect(heardNames([osmy, jagna], known, 'Nic nowego.')).toEqual({});
    known = { ...known, ...heardNames([osmy], known, 'W księdze stoi: Kostek Wierzba.') };
    expect(known).toEqual({ osmy: { given: true, family: true } });
  });

  it('keeps a riddle name unknown when only the narration says it: the person themselves or a hero has to', () => {
    const riddle = { ...osmy, nameIsMystery: true };
    expect(heardNames([riddle], {}, 'Poborca wskazuje w księdze imię Kostek.', 'narrator')).toEqual({});
    expect(heardNames([riddle], {}, 'Kostek? Nie znam.', 'jagna')).toEqual({});
    expect(heardNames([riddle], {}, 'Kostek. Tak mnie wołali.', 'osmy')).toEqual({ osmy: { given: true, family: false } });
    expect(heardNames([riddle], {}, 'Twoje imię to Kostek Wierzba.', 'seat:2')).toEqual({ osmy: { given: true, family: true } });
    // Anyone else's name is heard from anyone, as before.
    expect(heardNames([riddle, jagna], {}, 'Jagna i Kostek.', 'narrator')).toEqual({ jagna: { given: true, family: false } });
  });

  it('shows the stranger until a name is heard, then the first name and the surname on their own lines', () => {
    expect(nameLines(osmy, undefined)).toEqual(['Chłopak w kożuchu', null]);
    expect(nameLines(osmy, { given: true, family: false })).toEqual(['Kostek', null]);
    expect(nameLines(osmy, { given: true, family: true })).toEqual(['Kostek', 'Wierzba']);
    expect(nameLabel(jagna, { given: false, family: true })).toBe('Karczmarka Mrozowa');
    expect(nameLabel({ id: 'rhee', name: 'Paxton Rhee', given: 'Paxton', family: 'Rhee', stranger: 'Mężczyzna w szarym garniturze' }, { given: false, family: true })).toBe('Rhee');
    expect(nameLines(jarosz, undefined)).toEqual(['Jarosz', null]);
  });

  it('lists what is still unheard', () => {
    expect(unheardNames(osmy, { given: true, family: false })).toEqual(['Wierzba']);
    expect(unheardNames(jarosz, undefined)).toEqual([]);
  });
});

describe('portraitCaption', () => {
  it('leaves no caption that says nothing of what someone does (16.12.2026)', () => {
    for (const r of ['Zmęczony przechodzień', 'Użytkownik tabletu z wszczepem oka', 'Jedna z kobiet siedzących przy stoliku', 'Siostra Ines', 'Potężny mężczyzna za ladą', 'Ósmy gość, którego nikt nie pamięta', 'Nieznajomy obserwujący otoczenie', '']) expect([r, portraitCaption(r)]).toEqual([r, '']);
  });
  it('keeps a caption that tells a trade, an office or a band', () => {
    expect(portraitCaption('Barman')).toBe('Barman');
    expect(portraitCaption('Karczmarka w Dun Morvah, z ludu Fenrów')).toBe('Karczmarka');
    expect(portraitCaption('Członek gangu Palce')).toBe('Członek gangu');
    expect(portraitCaption('Dyrektorka Vellum Somatics')).toBe('Dyrektorka');
  });
});

describe('roleCaption', () => {
  it('cuts a role to a short caption under a portrait', () => {
    expect(roleCaption('Karczmarka w Dun Morvah, z ludu Fenrów')).toBe('Karczmarka');
    expect(roleCaption('Królewski poborca podatku od dusz')).toBe('Poborca');
    expect(roleCaption('Milcząca zakonnica z klasztoru w Calvaren, z ludu Nyrathów')).toBe('Zakonnica');
    expect(roleCaption('Ósmy gość, którego nikt nie pamięta')).toBe('Gość');
    expect(roleCaption('wędrowny handlarz relikwii wątpliwego pochodzenia, z ludu Skaari')).toBe('Handlarz');
    expect(roleCaption('Stary kowal')).toBe('Kowal');
    expect(roleCaption('Wiedźma')).toBe('Wiedźma');
    // A member alone says nothing: the body goes with it.
    expect(roleCaption('Członek Rady Pokładowej, odpowiedzialny za bezpieczeństwo.')).toBe('Członek Rady');
    expect(roleCaption('')).toBe('');
  });

  it('keeps nouns that end like adjectives and drops adjectives that look like nouns', () => {
    expect(roleCaption('Dozorczyni pięter 30–35 w Ulu 14, z ramienia Mavik Habitat')).toBe('Dozorczyni');
    expect(roleCaption('Zmarła laborantka Vellum z kapsuły 31-17')).toBe('Laborantka');
    expect(roleCaption('Dziewiętnastoletnia nurka z kapsuły 31-20, sąsiadka Ilse')).toBe('Nurka');
    expect(roleCaption('Pani domu')).toBe('Pani');
    expect(roleCaption('Siostra kowala')).toBe('Siostra');
    expect(roleCaption('Brat zmarłej Ilse, pompiarz z Pompowni Siedem')).toBe('Brat');
    expect(roleCaption('Przedstawia się jako specjalista Vellum Somatics do spraw opieki pośmiertnej, naprawdę dowódca czyścicieli')).toBe('Specjalista');
  });
});

describe('names the narrator must not say before the table hears them', () => {
  const kethra = { id: 'kethra', name: 'Kethra Vethak', stranger: 'Krasnoludzka kurierka', given: 'Kethra', family: 'Vethak', aliases: ['Kethra', 'kurierka', 'krasnoludka'] };
  const jorunn = { id: 'jagna', name: 'Jorunn Frosthild', stranger: 'Karczmarka', given: 'Jorunn', family: 'Frosthild', aliases: ['Jorunn', 'karczmarka', 'gospodyni'] };
  const ssavrin = { id: 'wawrzyn', name: 'Ssavrin od Relikwii', stranger: 'Handlarz relikwii', given: 'Ssavrin', aliases: ['Ssavrin', 'handlarz'] };
  const all = [kethra, jorunn, ssavrin];

  it('drops a name that follows a word of the role', () => {
    expect(maskUnheard('Karczmarka Jorunn przestaje wąchać powietrze.', all, {})).toBe('Karczmarka przestaje wąchać powietrze.');
    expect(maskUnheard('Dzwonek w skrzynce handlarza Ssavrina wydaje dźwięk.', all, {})).toBe('Dzwonek w skrzynce handlarza wydaje dźwięk.');
  });

  it('puts the stranger label in place of a bare name in the nominative', () => {
    expect(maskUnheard('Kethra Vethak spogląda na ciebie spod brwi.', all, {})).toBe('Krasnoludzka kurierka spogląda na ciebie spod brwi.');
    expect(maskUnheard('Patrzy na was Kethra, blada jak ściana.', all, {})).toBe('Patrzy na was krasnoludzka kurierka, blada jak ściana.');
  });

  it('cuts the stranger label before a place the sentence already says', () => {
    const kasimir = { id: 'kasimir', name: 'Kasimir', stranger: 'mężczyzna pod drzwiami 31-17', given: 'Kasimir', aliases: ['Kasimir'] };
    expect(maskUnheard('Przy windzie wisi domofon, a pod drzwiami 31-17 stoi Kasimir.', [kasimir], {})).toBe('Przy windzie wisi domofon, a pod drzwiami 31-17 stoi mężczyzna.');
    expect(maskUnheard('Przy windzie stoi Kasimir.', [kasimir], {})).toBe('Przy windzie stoi mężczyzna pod drzwiami 31-17.');
    const hanu = { id: 'hanu', name: 'Stary Hanu', stranger: 'Kucharz z baru na parterze', given: 'Hanu', aliases: ['Hanu'] };
    expect(maskUnheard('Za ladą stoi Hanu.', [hanu], {}, 'Bar Pod Rurą')).toBe('Za ladą stoi kucharz.');
    expect(maskUnheard('Za ladą stoi Hanu.', [hanu], {}, 'Korytarz piętra 31')).toBe('Za ladą stoi kucharz z baru na parterze.');
    // A word of the full name before the hidden one stays with it, not glued to the label.
    expect(maskUnheard('Bożena dociera do baru Pod Rurą Starego Hanu.', [hanu], {}, 'Bar Pod Rurą')).toBe('Bożena dociera do baru Pod Rurą Starego.');
  });

  it('keeps what the table already heard and leaves other people alone', () => {
    expect(maskUnheard('Kethra Vethak kiwa głową.', all, { kethra: { given: true, family: true } })).toBe('Kethra Vethak kiwa głową.');
    expect(maskUnheard('Kethra Vethak kiwa głową.', all, { kethra: { given: true, family: false } })).toBe('Kethra kiwa głową.');
    expect(maskUnheard('Gwidon patrzy na Bożenę.', all, {})).toBe('Gwidon patrzy na Bożenę.');
  });

  it('counts a nickname from the name as the name heard, and shows the nickname', () => {
    const dess = { id: 'dozorczyni', name: 'Odessa „Dess” Marlowe', stranger: 'Dozorczyni', given: 'Odessa', family: 'Marlowe', aliases: ['Dess'] };
    const heard = heardNames([dess], {}, 'A co do mnie, jestem Dess.', 'dozorczyni');
    expect(heard).toEqual({ dozorczyni: { given: true, family: false, nick: true } });
    expect(nameLines(dess, heard.dozorczyni)).toEqual(['Dess', null]);
    expect(nameLines(dess, { given: true, family: false })).toEqual(['Odessa', null]);
    expect(heardNames([dess], heard, 'Dess kiwa głową.')).toEqual({});
  });
});
