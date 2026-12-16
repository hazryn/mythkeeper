import type { CreatorDraftView, CreatorOption, CreatorView } from '@mythkeeper/engine';
import type { ContentService, PackBundle } from '../content/content.service';
import type { CreatorState } from '../entities/seat.entity';

export const SURPRISE = 'surprise';
export const CONFIRM_YES = 'yes';
export const CONFIRM_NO = 'no';
/** The player accepts the finished hero: the story may start. */
export const HERO_READY = 'ready';

export const CONCEPT_EXAMPLES = [
  'Lira, była złodziejka, która ukradła nie to, co trzeba',
  'Borys, młynarz, któremu młyn szepcze po nocach',
  'Wenda, zielarka uciekająca przed długami u wiedźmy',
  'Ignacy, kleryk, który zgubił wiarę i parasol',
  'Dobrosława, najemniczka, która nienawidzi lasów',
  'Zbyszko, grabarz-amator z talentem do pogrzebów',
];

/** The world's own examples of who a hero might be, or the shared ones. */
export function conceptExamples(bundle: Pick<PackBundle, 'world'>): string[] {
  const own = bundle.world.world.gm.conceptExamples;
  return own?.length ? own : CONCEPT_EXAMPLES;
}

export function emptyDraft(): CreatorDraftView {
  return { name: null, archetype: null, ancestry: null, strength: null, concept: null, appearance: null, fear: null, pronouns: null };
}

export function creatorOptions(bundle: PackBundle, content: ContentService, state: CreatorState): CreatorOption[] {
  const r = bundle.ruleset;
  const surprise: CreatorOption = { id: SURPRISE, label: 'Zaskocz mnie' };
  switch (state.stage) {
    case 'concept': {
      const seed = state.history.length;
      const examples = conceptExamples(bundle);
      const picks = [0, 1, 2].map((i) => examples[(seed * 3 + i) % examples.length]);
      return [...picks.map((p, i) => ({ id: `example-${i}`, label: p })), surprise];
    }
    case 'archetype':
      return [...r.archetypes.map((a) => ({ id: a.id, label: a.name, hint: a.description, art: content.assetUrl(content.rulesetDir(r.id), a.art) })), surprise];
    case 'ancestry':
      return [...r.ancestries.map((a) => ({ id: a.id, label: a.name, hint: a.description, art: content.assetUrl(content.rulesetDir(r.id), a.art) })), surprise];
    case 'strength':
      return [...r.attributes.map((a) => ({ id: a.key, label: a.name, hint: a.description })), surprise];
    case 'details':
      return [surprise];
    case 'confirm':
      return [
        { id: CONFIRM_YES, label: 'Tak, to mój bohater' },
        { id: CONFIRM_NO, label: 'Chcę coś zmienić' },
      ];
    default:
      return [];
  }
}

export function creatorView(bundle: PackBundle, content: ContentService, state: CreatorState): CreatorView {
  return { stage: state.stage, ready: state.ready !== false, say: state.say, draft: state.draft, options: creatorOptions(bundle, content, state) };
}
