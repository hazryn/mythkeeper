import { describe, expect, it } from 'vitest';
import { asksName, echoOf, echoes, reportsSpeech, selfName, fold, nearDuplicate, overusedTics, phantomSpeech, unrevealedNames } from '../src/text';

describe('text', () => {
  it('folds Polish letters', () => {
    expect(fold('Łódź Żółć')).toBe('lodz zolc');
  });

  it('spots a rephrased journal note', () => {
    const journal = ['Sny o drzewach z twarzami.', 'Notes z listą imion w chacie.'];
    expect(nearDuplicate('Sny o drzewach z twarzami powracają.', journal)).toBe(true);
    expect(nearDuplicate('W chacie leży notes z listą imion', journal)).toBe(true);
    expect(nearDuplicate('Mira reaguje nerwowo na imiona z notesu.', journal)).toBe(false);
    expect(nearDuplicate('Przesłuchać Wita o znikaniu imion.', journal)).toBe(false);
    expect(nearDuplicate('', journal)).toBe(false);
  });
});

describe('echoOf', () => {
  const gm = ['Halina pochyla się w twoją stronę, a jej twarz w tej nienaturalnej ciszy wydaje się nieruchoma.', 'Łódź wróciła do portu sama, dryfując jak duch bez właściciela.'];

  it('recognises the table voice picked up by a phone, even partly and with recogniser mistakes', () => {
    expect(echoOf('łódź wróciła do portu sama dryfując jak duch', gm)).toBe(true);
    expect(echoOf('Halina pochyla się w twoją stronę a jej twarz', gm)).toBe(true);
  });

  it('lets through a player who repeats names and places from the narration', () => {
    expect(echoOf('Pytam Halinę, czemu łódź wróciła sama', gm)).toBe(false);
    expect(echoOf('Idę do portu obejrzeć łódź', gm)).toBe(false);
    expect(echoOf('Tak', gm)).toBe(false);
    expect(echoOf('Idziemy do latarni nad zatoką', ['Czy idziecie do latarni nad zatoką, zanim mgła zgęstnieje?'])).toBe(false);
  });
});

describe('phantomSpeech', () => {
  it('catches what the recogniser invents from noise', () => {
    expect(phantomSpeech('Napisy stworzone przez społeczność Amara.org')).toBe(true);
    expect(phantomSpeech('Dziękuję za uwagę.')).toBe(true);
    expect(phantomSpeech(' ... ')).toBe(true);
    expect(phantomSpeech('[Muzyka]')).toBe(true);
    expect(phantomSpeech('Muzyka.')).toBe(true);
    expect(phantomSpeech('(śmiech)')).toBe(true);
  });

  it('keeps real speech', () => {
    expect(phantomSpeech('Dziękuję, Halino. Idę na przystań.')).toBe(false);
    expect(phantomSpeech('Tak')).toBe(false);
  });
});

describe('unrevealedNames', () => {
  const hidden = ['Pełne imię Kostka jest wpisane w starej księdze gości w piwnicy.', 'Siostra Milena widziała go jako dziecko.'];
  it('catches a name only the hidden notes know, in any of its forms', () => {
    expect(unrevealedNames('Imię Kostek pozostaje czytelne w stajni.', hidden, 'Mszczysław pochyla się nad żłobem, lód zakrywa litery.')).toEqual(['Kostek']);
  });
  it('lets the name through once someone at the table has said it', () => {
    expect(unrevealedNames('Imię Kostek pozostaje czytelne w stajni.', hidden, 'Jagna: Kostka pamiętam, chudy był jak tyczka.')).toEqual([]);
    expect(unrevealedNames('Serce pochodzi z Epoki Splotu.', ['To urządzenie z Epoki Splotu.'], 'Na kamieniu wyryto: zbudowano w Epoce Splotu.')).toEqual([]);
  });
  it('does not take the first word of a sentence in the notes for a name', () => {
    expect(unrevealedNames('Ktoś zostawił ślady przy studni.', ['Ktoś zabiera ludzi nocą. „Niech nikt nie zostanie zapomniany” to rozkaz.'], 'Mira nalewa piwo.')).toEqual([]);
  });
  it('ignores names the players know and capitalised words that are no secret', () => {
    expect(unrevealedNames('Siostra Milena podnosi tabliczkę w Stajni.', hidden, 'Siostra Milena siedzi przy kominku.')).toEqual([]);
  });
});

describe('nearWord', () => {
  it('takes a misspelt label for the same word', async () => {
    const { nearWord } = await import('../src/text');
    expect(nearWord('Mężyczna', 'Mężczyzna')).toBe(true);
    expect(nearWord('Starzec', 'starzec')).toBe(true);
    expect(nearWord('Mężczyzna', 'Kobieta')).toBe(false);
    expect(nearWord('Olav', 'Olaf')).toBe(true);
    expect(nearWord('Skard', 'Olav')).toBe(false);
  });

  it('finds the stock gestures the narration keeps repeating, in any declined form', () => {
    const lines = ['Chłopak mówi drżącym głosem.', 'Jego palce drżą na pergaminie.', 'Kupiec gwałtownie się odwraca.', 'Drżące dłonie zaciskają się na kuflu.', 'Ogień trzaska w kominku.'];
    expect(overusedTics(lines)).toEqual([{ label: 'drżenie (drżące dłonie, drżący głos)', lines: 3 }]);
    expect(overusedTics(lines, 1).map((t) => t.lines)).toEqual([3, 1, 1]);
    expect(overusedTics(['Ogień trzaska.', 'Wiatr wyje.'])).toEqual([]);
  });

  it('tells a player who reports what their hero says from one who says it, thinks or looks', () => {
    for (const told of [
      'Odchodzę do Eliana, uciskam mu dłoń po raz kolejny i mówię, że możemy wyruszać w tej chwili',
      'Dziękuję handlarzom, pytam ich o imiona i się z nimi żegnam',
      'Podchodzę do handlarzy, witam się z nimi i mówię, że chcę kupić zapasy na podróż',
      'Opowiadam im, co zobaczyłem w piwnicy',
      'Gwidon mówi strażnikowi, żeby się odsunął',
    ])
      expect(reportsSpeech(told), told).toBe(true);
    for (const own of [
      'A czy macie jeszcze coś do picia, jakąś wodę w butelkach do kupna?',
      'Jak to co? Myślę, że powinieneś iść do kart, no i rozesłać ten transport.',
      'Nie muszę Ci się tłumaczyć w jaki sposób to zrobiłem, ale te szpary są już załatane',
      'Dobra, trzeba się rozliczyć z Valeriusem',
      'Zastanawiam się, czy to dobry pomysł',
      'Patrzę w stronę okna',
    ])
      expect(reportsSpeech(own), own).toBe(false);
  });

  it('knows a hero line that only repeats the player', () => {
    const said = 'Jak to co? Myślę, że powinieneś iść do kart, no i rozesłać ten transport. W czym chciałem jeszcze wam tutaj pomóc? Załatałem te dziury.';
    expect(echoes('Załatałem te dziury.', said)).toBe(true);
    expect(echoes('Jak to co? Myślę, że powinieneś iść do kart, no i rozesłać ten transport.', said)).toBe(true);
    expect(echoes('Możemy ruszać w tej chwili, chłopcze.', 'mówię, że możemy wyruszać w tej chwili')).toBe(false);
  });
  it('hears a person give their own name', () => {
    expect(asksName('Jak masz na imię?')).toBe(true);
    expect(asksName('Dokąd jedziesz?')).toBe(false);
    expect(selfName('Jaromir z Zakrzynia. I nie pytaj o drogę, bo jej już nie ma.', true)).toBe('Jaromir');
    expect(selfName('Jaromir z Zakrzynia.', false)).toBeNull();
    expect(selfName('Nazywam się Kostek i nic więcej ci nie powiem.', false)).toBe('Kostek');
    expect(selfName('Mów mi Wilk.', false)).toBe('Wilk');
    expect(selfName('Nieważne.', true)).toBeNull();
    expect(selfName('Nie twoja sprawa.', true)).toBeNull();
    expect(selfName('Jestem tylko woźnicą.', true)).toBeNull();
  });
});
