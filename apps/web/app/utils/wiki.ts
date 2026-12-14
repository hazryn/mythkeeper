import type { WikiKind } from '@mythkeeper/engine';

/** Headings of the wiki index, in the order they are shown. */
export const WIKI_SECTIONS: { kind: WikiKind; label: string }[] = [
  { kind: 'world', label: 'Świat' },
  { kind: 'region', label: 'Krainy' },
  { kind: 'place', label: 'Miejsca' },
  { kind: 'people', label: 'Ludy' },
  { kind: 'person', label: 'Postacie' },
  { kind: 'history', label: 'Dzieje' },
  { kind: 'faith', label: 'Wierzenia' },
  { kind: 'magic', label: 'Magia' },
  { kind: 'faction', label: 'Stronnictwa' },
  { kind: 'creature', label: 'Istoty' },
  { kind: 'rules', label: 'Zasady' },
  { kind: 'other', label: 'Inne' },
];

export const WIKI_KIND_LABEL = Object.fromEntries(WIKI_SECTIONS.map((s) => [s.kind, s.label])) as Record<WikiKind, string>;
