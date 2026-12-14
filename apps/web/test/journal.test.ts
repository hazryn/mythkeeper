import { describe, expect, it } from 'vitest';
import type { JournalLine } from '@mythkeeper/engine';
import { journalParts } from '../app/utils/journal';

let next = 0;
const line = (kind: JournalLine['kind'], text: string, seat: JournalLine['seat'] = 'all'): JournalLine => ({ id: ++next, seat, kind, text, createdAt: '2026-12-13T00:00:00.000Z' });

describe('journalParts', () => {
  it('puts every entry under the chapter it was written in, newest chapter and newest entry first', () => {
    const journal = [line('chapter', 'I. Przybysze'), line('clue', 'Mira stawia pusty kubek'), line('quest', 'Znaleźć Wita'), line('chapter', 'II. Zgaszone okna'), line('clue', 'Klucz Eleny')];
    const parts = journalParts(journal, 1);
    expect(parts.map((p) => [p.head?.text, p.items.map((i) => i.text)])).toEqual([
      ['II. Zgaszone okna', ['Klucz Eleny']],
      ['I. Przybysze', ['Znaleźć Wita', 'Mira stawia pusty kubek']],
    ]);
  });

  it('shows a player only the shared entries and their own, and keeps a new chapter that has nothing yet', () => {
    const journal = [line('chapter', 'I. Stypa'), line('note', 'Tylko dla drugiego', '2'), line('note', 'Dla mnie', '1'), line('chapter', 'II. Cisza')];
    const parts = journalParts(journal, 1);
    expect(parts.map((p) => [p.head?.text, p.items.map((i) => i.text)])).toEqual([
      ['II. Cisza', []],
      ['I. Stypa', ['Dla mnie']],
    ]);
  });

  it('keeps entries from before any heading (older campaigns) in a part of their own, at the bottom', () => {
    const parts = journalParts([line('clue', 'Stary trop'), line('chapter', 'II. Cisza'), line('clue', 'Nowy trop')], 2);
    expect(parts.map((p) => p.head?.text ?? null)).toEqual(['II. Cisza', null]);
    expect(parts[1].items.map((i) => i.text)).toEqual(['Stary trop']);
  });

  it('is empty for an empty journal', () => {
    expect(journalParts([], 1)).toEqual([]);
  });
});
