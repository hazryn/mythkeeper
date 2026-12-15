import { describe, expect, it } from 'vitest';
import { MAX_CUES_PER_TURN, SOUND_CUES, audioCueRules, audioPackSchema, soundCue } from '../src/cues';

const all = new Set(SOUND_CUES.map((c) => c.cue));

describe('soundCue', () => {
  it('rings the bell the narrator speaks of', () => {
    expect(soundCue('Dzwonek nad drzwiami brzęczy cicho, gdy wchodzicie do środka.', all)).toBe('bell');
  });

  it('knows the sounds of a tavern night', () => {
    expect(soundCue('Ktoś głośno puka do drzwi karczmy.', all)).toBe('knock');
    expect(soundCue('Drzwi skrzypią i do izby wpada śnieg.', all)).toBe('door');
    expect(soundCue('Nad przełęczą przetacza się grzmot.', all)).toBe('thunder');
    expect(soundCue('Gdzieś w lesie zawył wilk.', all)).toBe('howl');
    expect(soundCue('Kupcy stukają się kuflami.', all)).toBe('mugs');
    expect(soundCue('Najemnik powoli dobywa miecza.', all)).toBe('sword');
    expect(soundCue('W stajni niespokojnie rży koń.', all)).toBe('horse');
    expect(soundCue('Nagły podmuch gasi świece.', all)).toBe('gust');
  });

  it('hears no wolf in the wind and no sound in a mere mention', () => {
    expect(soundCue('Wycie wiatru nie milknie ani na chwilę.', all)).toBeNull();
    expect(soundCue('Z lasu wyłania się wilk.', all)).toBeNull();
    expect(soundCue('Drzwi są z ciężkiego dębu.', all)).toBeNull();
    expect(soundCue('Karczmarka parska śmiechem.', all)).toBeNull();
  });

  it('plays a knock, not a door, when somebody knocks on the door', () => {
    expect(soundCue('Ktoś zapukał w drzwi.', all)).toBe('knock');
  });

  it('plays only the sounds the world has files for', () => {
    expect(soundCue('Dzwonek nad drzwiami brzęczy.', new Set(['door']))).toBeNull();
  });

  it('plays a sound once a turn and only a couple of them', () => {
    expect(soundCue('Znów dzwoni dzwonek.', all, new Set(['bell']))).toBeNull();
    const played = new Set(['bell', 'door']);
    expect(played.size).toBe(MAX_CUES_PER_TURN);
    expect(soundCue('Grzmi.', all, played)).toBeNull();
  });
});

describe('soundCue on what the narrator only mentions', () => {
  it('rings no bell that is only held or hidden', () => {
    expect(soundCue('Handlarz chowa dzwonek pod kożuchem.', all)).toBeNull();
    expect(soundCue('Dzwonek handlarza wydaje krótki, przejmujący dźwięk.', all)).toBe('bell');
  });

  it('plays nothing that does not happen', () => {
    expect(soundCue('Siedzą tyłem do traktu i nie wyciągają żadnej broni.', all)).toBeNull();
    expect(soundCue('Nikt nie puka do drzwi.', all)).toBeNull();
  });
});

describe('audioCueRules', () => {
  const pack = audioPackSchema.parse({
    tracks: [
      { id: 'music-title', kind: 'music' },
      { id: 'sfx-gunshot', kind: 'sfx', cue: true, words: [['strzał(?!k)|wystrzał|strzel']] },
      { id: 'sfx-door', kind: 'sfx', cue: true, words: [['drzwi|właz', 'sycz|syk|rozsuw|otw(?:ier|or|ar)']], not: '(?:za)?puk' },
      { id: 'sfx-thunder', kind: 'sfx', cue: true },
      { id: 'sfx-dice', kind: 'sfx' },
    ],
  });
  const rules = audioCueRules(pack);
  const files = new Set(['gunshot', 'door', 'thunder', 'bell']);

  it('hears the sounds a world brings with its own words', () => {
    expect(soundCue('Z dołu pada strzał i ktoś krzyczy.', files, new Set(), rules)).toBe('gunshot');
    expect(soundCue('Drzwi windy rozsuwają się z sykiem.', files, new Set(), rules)).toBe('door');
  });

  it('lets the world words replace the built-in ones of the same cue', () => {
    expect(soundCue('Drzwi skrzypią cicho.', files, new Set(), rules)).toBeNull();
    expect(soundCue('Ktoś puka, drzwi się otwierają.', files, new Set(), rules)).toBeNull();
  });

  it('keeps the built-in words for a cue track without its own, and no cue the pack does not list', () => {
    expect(soundCue('Nad wieżami przetacza się grzmot.', files, new Set(), rules)).toBe('thunder');
    expect(soundCue('Dzwonek nad drzwiami brzęczy cicho.', files, new Set(), rules)).toBeNull();
  });

  it('reads the Kalvera audio pack', async () => {
    const { readFileSync } = await import('node:fs');
    const { parse } = await import('yaml');
    const kalvera = audioCueRules(audioPackSchema.parse(parse(readFileSync(new URL('../../../content/worlds/kalvera/audio/audio.yaml', import.meta.url), 'utf8'))));
    const ids = new Set(kalvera.map((r) => r.cue));
    expect(soundCue('Domofon przy drzwiach brzęczy natarczywie.', ids, new Set(), kalvera)).toBe('ring');
    expect(soundCue('Nad kanałem nisko przelatuje dron.', ids, new Set(), kalvera)).toBe('drone');
    expect(soundCue('Gdzieś w dole wyje syrena.', ids, new Set(), kalvera)).toBe('siren');
    expect(soundCue('Ktoś głośno puka do drzwi kapsuły.', ids, new Set(), kalvera)).toBe('knock');
  });
});
