import { z } from 'zod';

/**
 * Sounds the table plays when the narrator mentions them: the bell over the inn door rings as the narrator says it does. A cue is the id of a one-shot file in the world's audio folder (audio/sfx-<cue>.ogg); a world without that file simply has no such cue.
 */
export interface SoundCue {
  cue: string;
  /** Every pattern has to match one sentence of the line. */
  all: RegExp[];
  /** A sentence that also matches this is about something else ("wycie wiatru" is no wolf). */
  not?: RegExp;
}

// Polish word starts: a letter must not stand right before the stem ("odzwonić" is no bell, "spuka" is no knock).
const w = (stem: string) => new RegExp(`(?<!\\p{L})(?:${stem})`, 'iu');

export const SOUND_CUES: SoundCue[] = [
  { cue: 'bell', all: [w('(?:za)?dzwoni|dzwonienie|dzwonieni')] },
  // A bell that is only held, hidden or looked at makes no sound: the sentence has to say it rings.
  { cue: 'bell', all: [w('dzwon|dzwonek|dzwonk|dzwoneczk'), w('brzęcz|brzęk|dźwięk|ton(?!\\p{L})|rozbrzmi|zabrzmi|drg|dzyń|pobrzęk|zadźwięcz|dźwięcz')] },
  { cue: 'knock', all: [w('(?:za)?puk(?:a|ał|ała|ali|ają|anie|nięci)|kołat|łomot(?:anie|ał|ze)? (?:do|w) drzwi|walen\\p{L}* (?:do|w) drzwi')] },
  { cue: 'door', all: [w('drzwi'), w('skrzyp|otw(?:ier|or|ar)|uchyl|trzas|zatrzas|zamknął|zamknęła|zamknęli|zamyka|stan\\p{L}* otworem')], not: w('(?:za)?puk|kołat') },
  { cue: 'thunder', all: [w('grzmot|grzmi|zagrzmi|piorun')] },
  { cue: 'howl', all: [w('wilk|wilcz|wilczy'), w('(?:za)?wy(?:je|ją|ł|ła|ło|li|ły|cie|cia|ciem|wa|wają)(?!\\p{L})')] },
  { cue: 'mugs', all: [w('toast|stuk\\p{L}* (?:się )?(?:kufl|kubk|kielich|kubkami|kuflami)|brzęk\\p{L}* (?:kufl|kubk|szkł|kielich)|wznos\\p{L}* (?:kufel|kufl|kubek|kielich)')] },
  { cue: 'sword', all: [w('dob(?:ywa|ył|yła|yli|yły|ędzie|ądź)|wyciąg\\p{L}*|wyszarp\\p{L}*'), w('miecz|ostrz|broń|broni|szabl|tasak|sztylet|głowni')] },
  { cue: 'sword', all: [w('(?:szczęk|zgrzyt)\\p{L}* stali')] },
  { cue: 'horse', all: [w('(?:za)?rż(?:y|ą|ał|ała|ały|enie|enia|eniem)')] },
  { cue: 'gust', all: [w('podmuch|poryw\\p{L}* wiatr|wichur|zawiej')] },
  { cue: 'gust', all: [w('wiatr|zamieć|zawieruch'), w('zawy|uderz|szarp|wdziera|wdarł|wpada|wpadł|łomocz|targa|smaga|świszcz')] },
];

// "Nikt nie puka", "nie wyciągają żadnej broni": a sound right after a negation is one that does not happen.
const NEGATION = /(?<!\p{L})(?:nie|ani|bez)\s+(?:\p{L}+\s+)?$/iu;

/** Whether the sentence says the sound happens: the words are there and not right after a negation. */
function heard(sentence: string, pattern: RegExp): boolean {
  const g = new RegExp(pattern.source, 'giu');
  for (const m of sentence.matchAll(g)) if (!NEGATION.test(sentence.slice(0, m.index))) return true;
  return false;
}

/** A turn plays only a couple of cues, never the same one twice: the bell rings once, not at every mention. */
export const MAX_CUES_PER_TURN = 2;

/**
 * One track of a world's audio pack (audio/audio.yaml). Only cues matter to the engine: a cue track may bring its own words, so a world can have sounds the built-in list does not know (a gunshot, a siren) or hear a built-in one differently (a door that hisses open).
 */
export const audioTrackSchema = z
  .object({
    id: z.string(),
    kind: z.string().optional(),
    cue: z.boolean().optional(),
    /** Alternatives; each is a list of Polish regex fragments that must all be found in one sentence, every one at the start of a word. */
    words: z.array(z.array(z.string()).min(1)).optional(),
    /** A fragment that, found in the sentence, keeps the cue silent. */
    not: z.string().optional(),
  })
  .passthrough();
export const audioPackSchema = z.object({ tracks: z.array(audioTrackSchema).default([]) }).passthrough();
export type AudioPack = z.infer<typeof audioPackSchema>;

/**
 * The cue rules of a world's audio pack, in the pack's order: a cue track with words gets exactly those, one without words the built-in patterns of its id (an unknown id without words is never heard). Throws on a fragment that is not a valid pattern.
 */
export function audioCueRules(pack: AudioPack): SoundCue[] {
  const rules: SoundCue[] = [];
  for (const t of pack.tracks) {
    if (!t.cue || !t.id.startsWith('sfx-')) continue;
    const cue = t.id.slice(4);
    if (!t.words?.length) {
      rules.push(...SOUND_CUES.filter((c) => c.cue === cue));
      continue;
    }
    const not = t.not ? w(t.not) : undefined;
    for (const alt of t.words) rules.push({ cue, all: alt.map(w), ...(not ? { not } : {}) });
  }
  return rules;
}

/**
 * The cue a narrator line calls for, out of those the world has files for, skipping the ones this turn has already played; null when there is none. Picks the first sentence that names a sound. The rules default to the built-in Polish ones; a world with an audio pack passes its own (audioCueRules).
 */
export function soundCue(text: string, available: ReadonlySet<string>, played: ReadonlySet<string> = new Set(), rules: readonly SoundCue[] = SOUND_CUES): string | null {
  if (played.size >= MAX_CUES_PER_TURN) return null;
  for (const sentence of text.split(/(?<=[.!?…])\s+/u)) {
    for (const c of rules) {
      if (!available.has(c.cue) || played.has(c.cue)) continue;
      if (c.not?.test(sentence)) continue;
      if (c.all.every((p) => heard(sentence, p))) return c.cue;
    }
  }
  return null;
}
