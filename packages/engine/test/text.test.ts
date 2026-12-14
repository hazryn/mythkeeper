import { describe, expect, it } from 'vitest';
import { echoOf, fold, nearDuplicate, phantomSpeech, unrevealedNames } from '../src/text';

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
