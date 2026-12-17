import { describe, expect, it } from 'vitest';
import { NarrationStreamParser, cleanSpeech, dropTallies, parseNarration, unletter } from '../src/narration';

const aliases = { mira: 'mira', 'mira venn': 'mira', wit: 'wit', grabarz: 'wit' };

describe('parseNarration', () => {
  it('splits speakers and keeps whole sentences', () => {
    const text = 'NARRATOR: Mira patrzy na kubek długo. Bardzo długo, jakby szukała w nim odpowiedzi.\nMIRA: „Nie wiem. Od tygodnia stawiam go co wieczór. Ręka sama sięga.”\nNARRATOR: Za oknem gaśnie latarnia.';
    expect(parseNarration(text, { aliases })).toEqual([
      { speaker: 'narrator', text: 'Mira patrzy na kubek długo.' },
      { speaker: 'narrator', text: 'Bardzo długo, jakby szukała w nim odpowiedzi.' },
      { speaker: 'mira', text: 'Nie wiem. Od tygodnia stawiam go co wieczór.' },
      { speaker: 'mira', text: 'Ręka sama sięga.' },
      { speaker: 'narrator', text: 'Za oknem gaśnie latarnia.' },
    ]);
  });

  it('resolves names, full names and markdown-decorated labels', () => {
    const out = parseNarration('**Mira Venn:** Płacicie z góry.\n*Grabarz*: Ja przyjmuję też po śmierci.', { aliases });
    expect(out.map((s) => s.speaker)).toEqual(['mira', 'wit']);
    expect(out[1].text).toBe('Ja przyjmuję też po śmierci.');
  });

  it('continues with the previous speaker when a line has no prefix', () => {
    const out = parseNarration('WIT: Zapisuję tych, których nikt nie pamięta.\nKtoś musi to robić, prawda?', { aliases });
    expect(out.every((s) => s.speaker === 'wit')).toBe(true);
  });

  it('falls back to narrator for unknown speakers and lines without any prefix', () => {
    const out = parseNarration('Deszcz bębni o szyby, a ogień w kominku przygasa.\nKOWAL: Co się gapicie?', { aliases });
    expect(out[0].speaker).toBe('narrator');
    expect(out[1]).toEqual({ speaker: 'extra:Kowal', text: 'Co się gapicie?' });
  });

  it('gives an unlisted extra their own line without reading the label aloud, and keeps colons in ordinary prose', () => {
    const out = parseNarration('MĘŻCZYZNA PRZY OKNIE: Mgła idzie.\nStarzec: Możesz wołać mnie Vorn, synu.\nNARRATOR: Ktoś przy drzwiach szepcze: nie powinna była zgasnąć.', { aliases });
    expect(out).toEqual([
      { speaker: 'extra:Mężczyzna przy oknie', text: 'Mgła idzie.' },
      { speaker: 'extra:Starzec', text: 'Możesz wołać mnie Vorn, synu.' },
      { speaker: 'narrator', text: 'Ktoś przy drzwiach szepcze: nie powinna była zgasnąć.' },
    ]);
  });

  it('takes a label with a door number as the speaker, but not a clock time at the start of prose', () => {
    const out = parseNarration('MĘŻCZYZNA POD DRZWIAMI 31-17: Przyszliście?\nO 3:17 dzwonią wszystkie domofony na piętrze.\nNARRATOR: Na kartce stoi: NIE ODBIERAĆ O 3:17.', { aliases });
    expect(out).toEqual([
      { speaker: 'extra:Mężczyzna pod drzwiami 31-17', text: 'Przyszliście?' },
      { speaker: 'narrator', text: 'O 3:17 dzwonią wszystkie domofony na piętrze.' },
      { speaker: 'narrator', text: 'Na kartce stoi: Nie odbierać O 3:17.' },
    ]);
  });

  it('merges very short sentences of the same speaker', () => {
    const out = parseNarration('NARRATOR: Cisza. Nikt nie wstaje. Mira przestaje się uśmiechać.', { aliases });
    expect(out).toEqual([{ speaker: 'narrator', text: 'Cisza. Nikt nie wstaje. Mira przestaje się uśmiechać.' }]);
  });
});

describe('NarrationStreamParser', () => {
  it('emits the first sentence before the stream ends, token by token', () => {
    const parser = new NarrationStreamParser({ aliases });
    const text = 'NARRATOR: W gospodzie pachnie chlebem i mokrym psem. Mira stawia przed wami trzy kubki.\nMIRA: Siadajcie.';
    const emitted: { at: number; speaker: string }[] = [];
    let i = 0;
    for (const token of text.match(/.{1,3}/gs)!) {
      i += token.length;
      for (const seg of parser.push(token)) emitted.push({ at: i, speaker: seg.speaker });
    }
    for (const seg of parser.end()) emitted.push({ at: i, speaker: seg.speaker });
    expect(emitted[0].at).toBeLessThan(text.indexOf('Mira stawia') + 3);
    expect(emitted.map((e) => e.speaker)).toEqual(['narrator', 'narrator', 'mira']);
  });

  it('handles a speaker prefix split across chunks', () => {
    const parser = new NarrationStreamParser({ aliases });
    const out = [...parser.push('MI'), ...parser.push('RA: Dobry '), ...parser.push('wieczór, wędrowcy. Siadajcie.'), ...parser.end()];
    expect(out).toEqual([
      { speaker: 'mira', text: 'Dobry wieczór, wędrowcy.' },
      { speaker: 'mira', text: 'Siadajcie.' },
    ]);
  });
});

describe('cleanSpeech', () => {
  it('strips markdown, wrapping quotes and leading dashes', () => {
    expect(cleanSpeech('**„Nie powinna była zgasnąć.”**')).toBe('Nie powinna była zgasnąć.');
    expect(cleanSpeech('- Siadajcie')).toBe('Siadajcie');
    expect(cleanSpeech('"Ja" i "ty"')).toBe('"Ja" i "ty"');
    expect(cleanSpeech('„Nie wiem. Od tygodnia')).toBe('Nie wiem. Od tygodnia');
    expect(cleanSpeech('sama sięga.”')).toBe('sama sięga.');
  });
});

describe('dropTallies: the GM never says health or strain points', () => {
  it('takes the count out of a sentence and keeps the rest', () => {
    expect(dropTallies('Czujesz, jak krew zaczyna spływać po skórze, a twoje zdrowie spada do sześciu punktów.')).toBe('Czujesz, jak krew zaczyna spływać po skórze.');
    expect(dropTallies('Twoje zdrowie pozostaje na poziomie sześciu punktów, a ból w ciele wciąż jest wyraźny.')).toBe('Ból w ciele wciąż jest wyraźny.');
  });

  it('keeps the count in an answer about the game, where it is what was asked (17.12.2026)', () => {
    const said = (keepTallies: boolean) => { const p = new NarrationStreamParser({ aliases: {}, keepTallies }); return [...p.push('NARRATOR: Masz 12 z 12 punktów zdrowia. Jesteś na poziomie 2.'), ...p.end()].map((x) => x.text).join(' '); };
    expect(said(true)).toContain('Masz 12 z 12 punktów zdrowia.');
    expect(said(false)).not.toContain('12 punktów');
  });

  it('drops a sentence that is nothing but the count', () => {
    expect(dropTallies('Wśród zapasów coś błyszczy. Twoje Napięcie Echa spada do trzech punktów. Co robisz?')).toBe('Wśród zapasów coś błyszczy. Co robisz?');
    expect(dropTallies('Zostaje ci 7 punktów życia!')).toBe('');
    expect(dropTallies('Masz zdrowie 7/20.')).toBe('');
  });

  it('leaves words about wounds and numbers about other things alone', () => {
    const fine = ['Twoje zdrowie słabnie, krew zalewa oczy.', 'Na półce stoi osiem kubków.', 'Napięcie Echa rośnie, w uszach dzwoni.', 'Trzy punkty świetlne migoczą w mroku.'];
    for (const t of fine) expect(dropTallies(t)).toBe(t);
  });

  it('applies to everything the parser hands to the voice', () => {
    expect(parseNarration('NARRATOR: Kły rozdzierają ramię. Zdrowie spada do 6 punktów.\nMIRA: Trzymaj się!', { aliases })).toEqual([
      { speaker: 'narrator', text: 'Kły rozdzierają ramię.' },
      { speaker: 'mira', text: 'Trzymaj się!' },
    ]);
  });
});

describe('misspelled speaker labels', () => {
  const cast = { osmy: 'osmy', 'ósmy gość': 'osmy', mira: 'mira', ambrozy: 'ambrozy', 'ambroży': 'ambrozy' };
  it('gives a line with a typo in the name to that person, and never reads the label aloud', () => {
    expect(parseNarration('Osmyy: Dziękuję, że nie krzyczałaś przy tej dziurze.', { aliases: cast })).toEqual([{ speaker: 'osmy', text: 'Dziękuję, że nie krzyczałaś przy tej dziurze.' }]);
    expect(parseNarration('AMBROZZY: Spis się zgadza, siedem nazwisk, ani jednego więcej.', { aliases: cast })).toEqual([{ speaker: 'ambrozy', text: 'Spis się zgadza, siedem nazwisk, ani jednego więcej.' }]);
  });
  it('gives a line under a misspelt label of several words to that person ("Mężyczna w grubym kurtorze", 16.12.2026)', () => {
    const bar = { 'mężczyzna w grubym kurtorze': 'x-gruby', 'drugi mężczyzna w grubym kurtorze': 'x-drugi', 'mężczyzna w kurtce': 'x-kurtka' };
    expect(parseNarration('Mężyczna w grubym kurtorze: Trzymaj te pięć tysięcy kredytów.', { aliases: bar })).toEqual([{ speaker: 'x-gruby', text: 'Trzymaj te pięć tysięcy kredytów.' }]);
    expect(parseNarration('DRUGI MĘŻCZYZNA W GRUBYM KURTRZE: To nasza ostatnia szansa.', { aliases: bar })).toEqual([{ speaker: 'x-drugi', text: 'To nasza ostatnia szansa.' }]);
    // Another word, not a typo, is another person: a newcomer.
    expect(parseNarration('MĘŻCZYZNA W GRUBEJ KURTCE: Spadaj stąd.', { aliases: bar })[0]!.speaker).toBe('extra:Mężczyzna w grubej kurtce');
  });
  it('leaves words that only look a little like a name to the narrator', () => {
    expect(parseNarration('Wtem: za oknem coś przemyka po śniegu, cicho i szybko.', { aliases: cast })[0]!.speaker).toBe('narrator');
  });
  it('never shows a long dash: a leading dialogue dash goes, an inner one reads as a comma', () => {
    const segs = parseNarration('NARRATOR: \u2014 Nie znam go \u2014 mówi cicho Jorunn. \u2014 Ale widzę go.', { aliases: {} });
    expect(segs.map((x) => x.text).join(' ')).not.toContain('\u2014');
    // An en dash with spaces stands for one too; a range keeps its short dash.
    expect(parseNarration('NARRATOR: Za bramą rozpościera się Blok Techniczny \u2013 pomieszczenie pełne szaf. Pięter jest 8\u201314.', { aliases: {} }).map((x) => x.text).join(' ')).toBe('Za bramą rozpościera się Blok Techniczny, pomieszczenie pełne szaf. Pięter jest 8\u201314.');
    expect(segs[0]!.text).toBe('Nie znam go, mówi cicho Jorunn.');
  });
  it('gives an unlabelled line after a character\'s line back to the narrator', () => {
    const segs = parseNarration('NYX: Czy wiesz coś więcej o takich ludziach?\nJorunn milczy przez dłuższą chwilę, a blask ognia odbija się w jej oczach.\nJAGNA: To proste rozwiązanie, i zarazem najtrudniejsze.\nAmbrel nerwowo poprawia swój kaftan.', { aliases: { nyx: 'seat:1', jagna: 'jagna', jorunn: 'jagna', ambrel: 'ambrozy' } });
    expect(segs.map((x) => x.speaker)).toEqual(['seat:1', 'narrator', 'jagna', 'narrator']);
  });
  it('drops stage directions in brackets', () => {
    const segs = parseNarration('JAGNA: (głos suchy i gardłowy) Płacisz z góry. [szeptem] Drewno osobno.', { aliases: { jagna: 'jagna' } });
    expect(segs.map((x) => x.text).join(' ')).toBe('Płacisz z góry. Drewno osobno.');
  });
  it('gives an unlabelled description after a character\'s line to the narrator, but keeps their further speech', () => {
    const text = 'KETHRA: Kethra. Z ludu Durnów.\nŚnieżyca to dla mnie tylko kolejna przeszkoda.\nKrasnoludzka kobieta poprawia ciężką skrzynkę na nadgarstku.\nPrzesuwa wzrokiem po wnętrzu karczmy.';
    const segs = parseNarration(text, { aliases: { kethra: 'kethra' } });
    expect(segs.map((x) => [x.speaker, x.text.split(' ')[0]])).toEqual([
      ['kethra', 'Kethra.'],
      ['kethra', 'Śnieżyca'],
      ['narrator', 'Krasnoludzka'],
      ['narrator', 'Przesuwa'],
    ]);
  });
  it('gives a narrator\'s aside ending in a colon to the narrator and the words after it back to the character', () => {
    const aliases = { kethra: 'kethra' };
    const expected = [
      ['kethra', 'Kamień musi być pełny. To jedyna prawda, która ma znaczenie.'],
      ['narrator', 'Wzięła głęboki oddech, a jej głos stał się jeszcze bardziej suchy:'],
      ['kethra', 'Jeśli to echo ma przestać być błędem, musi zostać zapisane.'],
    ];
    const inLine = 'KETHRA: Kamień musi być pełny. To jedyna prawda, która ma znaczenie. Wzięła głęboki oddech, a jej głos stał się jeszcze bardziej suchy: Jeśli to echo ma przestać być błędem, musi zostać zapisane.';
    const onLines = inLine.replace(' Wzięła', '\nWzięła').replace('suchy: ', 'suchy:\n');
    for (const text of [inLine, onLines]) expect(parseNarration(text, { aliases }).map((x) => [x.speaker, x.text])).toEqual(expected);
    // A colon in the character's own words is not an aside.
    expect(parseNarration('KETHRA: Powiem ci tak: kamień nie zapomina.', { aliases }).map((x) => x.speaker)).toEqual(['kethra']);
  });
  it('gives a stage direction that opens a character\'s line to the narrator', () => {
    const aliases = { kasimir: 'kasimir' };
    const text = 'KASIMIR: Przez filtr w jego gardle przebija się świst nerwowego oddechu, gdy poprawia kurtkę Związku Tamy. Vellum przysłało mi rachunek za Pulsar siostry.';
    expect(parseNarration(text, { aliases }).map((x) => [x.speaker, x.text])).toEqual([
      ['narrator', 'Przez filtr w jego gardle przebija się świst nerwowego oddechu, gdy poprawia kurtkę Związku Tamy.'],
      ['kasimir', 'Vellum przysłało mi rachunek za Pulsar siostry.'],
    ]);
    // Words about someone else, a gesture said to the listener, or a later sentence stay the character's.
    for (const said of ['KASIMIR: Jego siostra nie żyje. Ja to wiem.', 'KASIMIR: Pan się uśmiecha, a mnie nie do śmiechu.', 'KASIMIR: Nie wiem. Ona się krzywi, jak o tym mówię.']) {
      expect(parseNarration(said, { aliases }).map((x) => x.speaker)).toEqual(['kasimir']);
    }
  });
  it('gives the GM\'s closing question to the players to the narrator, even at the end of a character\'s line', () => {
    const aliases = { ines: 'ines' };
    const parts = (text: string) => parseNarration(text, { aliases }).map((x) => [x.speaker, x.text]);
    // Kobieta w jedwabiach asked "Co robisz?" in her own voice (16.12.2026).
    expect(parts('INES: Jeśli znajdziesz numer kontenera, dostaniesz premię. Co robisz?')).toEqual([['ines', 'Jeśli znajdziesz numer kontenera, dostaniesz premię.'], ['narrator', 'Co robisz?']]);
    expect(parts('INES: Premia czeka. Śruba, co robisz?')).toEqual([['ines', 'Premia czeka.'], ['narrator', 'Śruba, co robisz?']]);
    expect(parts('INES: Czas ucieka. Co dalej?')).toEqual([['ines', 'Czas ucieka.'], ['narrator', 'Co dalej?']]);
    // Her own longer question, or a line that is nothing but the question, stays hers.
    expect(parts('INES: Stój. Co robisz z moim czytnikiem?').map((x) => x[0])).toEqual(['ines']);
    expect(parts('INES: Co robisz?').map((x) => x[0])).toEqual(['ines']);
    // After something else she said, the bare question is taken for the GM's, a shout of surprise too: the narrator reading it costs less than a character asking the table.
    expect(parts('INES: Hej! Co robisz?').map((x) => x[0])).toEqual(['ines', 'narrator']);
  });
  it('reads a label with a bracketed stage direction or one in the middle of a line as a new speaker', () => {
    const aliases = { kasimir: 'kasimir', varga: 'kasimir', dess: 'dozorczyni' };
    const parts = (text: string) => parseNarration(text, { aliases }).map((x) => [x.speaker, x.text]);
    expect(parts('NARRATOR: Mężczyzna patrzy na Kilona.\nVARGA (zmęczonym głosem): To ja pisałem.')).toEqual([['narrator', 'Mężczyzna patrzy na Kilona.'], ['kasimir', 'To ja pisałem.']]);
    expect(parts('NARRATOR: Mężczyzna patrzy na Kilona. VARGA: To ja pisałem. Dess: Cisza tam!')).toEqual([['narrator', 'Mężczyzna patrzy na Kilona.'], ['kasimir', 'To ja pisałem.'], ['dozorczyni', 'Cisza tam!']]);
    expect(parts('NARRATOR: Ktoś pukał. STRAŻNIK: Otwierać!')).toEqual([['narrator', 'Ktoś pukał.'], ['extra:Strażnik', 'Otwierać!']]);
    // A colon in prose is not a label.
    expect(parts('NARRATOR: Drzwi skrzypią. Na kartce napis: Nie odbierać.').map((x) => x[0])).toEqual(['narrator']);
  });
  it('keeps a short abbreviation in capitals, but not a shouted word or a name', () => {
    const p = new NarrationStreamParser({ aliases: {}, properNouns: ['yun'] });
    const segs = [...p.push('NARRATOR: Buczy lampa UV, a na ścianie ktoś napisał NIE i YUN. Test DNA trwa.\n'), ...p.end()];
    expect(segs.map((x) => x.text).join(' ')).toBe('Buczy lampa UV, a na ścianie ktoś napisał Nie i Yun. Test DNA trwa.');
  });
  it('drops the unfinished last sentence of an answer cut at the length limit', () => {
    const p = new NarrationStreamParser({ aliases: {} });
    const segs = [...p.push('Chłopak pochyla się do przodu. Szron na rzęsach znów zaczyna osiadać, jakby każ'), ...p.end({ cut: true })];
    expect(segs.map((x) => x.text).join(' ')).toBe('Chłopak pochyla się do przodu.');
    const whole = new NarrationStreamParser({ aliases: {} });
    expect([...whole.push('Wiatr wyje'), ...whole.end()].map((x) => x.text)).toEqual(['Wiatr wyje']);
  });
  it('writes words in capitals as plain text, so the voice does not spell them, and keeps roman numerals', () => {
    const p = new NarrationStreamParser({ aliases: { jorunn: 'jagna', nyela: 'milena' } });
    const segs = [...p.push('NARRATOR: Karczmarka JORUNN odwraca się do ognia, a NYELA podnosi tabliczkę: TWOJA TOŻSAMOŚĆ ROZMYWA SIĘ, BY ON MÓGŁ ZOSTAĆ. Rozdział III się zaczyna.\n'), ...p.end()];
    expect(segs.map((x) => x.text).join(' ')).toBe('Karczmarka Jorunn odwraca się do ognia, a Nyela podnosi tabliczkę: Twoja tożsamość rozmywa się, by on mógł zostać. Rozdział III się zaczyna.');
  });
});

describe('unletter', () => {
  it('lowers second-person pronouns written with a capital inside a sentence', () => {
    expect(unletter('Chyba że lubi ten Twój ton.')).toBe('Chyba że lubi ten twój ton.');
    expect(unletter('W głębi korytarza czekają na Was systemy, a Ciebie ktoś woła.')).toBe('W głębi korytarza czekają na was systemy, a ciebie ktoś woła.');
  });
  it('keeps them at the start of a sentence and leaves other words alone', () => {
    expect(unletter('Twoja ręka drży. Wasza drużyna milczy.')).toBe('Twoja ręka drży. Wasza drużyna milczy.');
    expect(unletter('Mówi do Wyrwidęba i Tytusa.')).toBe('Mówi do Wyrwidęba i Tytusa.');
  });
});

describe('shouted labels', () => {
  it('keeps the capital of the world\'s proper names in a label written in capitals', () => {
    const p = new NarrationStreamParser({ aliases: {}, properNouns: ['vellum'] });
    const segs = [...p.push('REPREZENTANT VELLUM: Proszę podać kod autoryzacji wszczepu.\n'), ...p.end()];
    expect(segs[0]!.speaker).toBe('extra:Reprezentant Vellum');
  });
  it('takes a numbered label for one of a few alike', () => {
    const p = new NarrationStreamParser({ aliases: {} });
    const segs = [...p.push('Windykator 1: Procedura zakłócona. Proszę o wycofanie się.\n'), ...p.end()];
    expect(segs.map((s) => s.speaker)).toEqual(['extra:Windykator 1']);
  });
});

describe('sentence ends', () => {
  it('keeps a sentence whole across an ellipsis before a small letter', () => {
    const segs = parseNarration('YUN: Pamiętajcie o podłożu, tu konstrukcja ma... niestabilne parametry. Idziemy dalej korytarzem.', { aliases: { yun: 'yun' }, minSegmentLength: 1 });
    expect(segs.map((x) => x.text)).toEqual(['Pamiętajcie o podłożu, tu konstrukcja ma... niestabilne parametry.', 'Idziemy dalej korytarzem.']);
  });
});
