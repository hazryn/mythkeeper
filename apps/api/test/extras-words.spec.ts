import { sameStranger } from '../src/game/extras.service';
import { callsPlace, goesWith, leftBehind, walksOff } from '../src/game/turn.service';

/** Who an improvised label is, and who talks as one of those on the way. */
describe('extras words', () => {
  it('takes a label for someone the adventure has only on words that say who they are, not on age or sex alone', () => {
    expect(sameStranger('Dziewczynka z latarnią', 'Dziewczynka z latarnią')).toBe(true);
    expect(sameStranger('Stary strażnik', 'Stary strażnik')).toBe(true);
    expect(sameStranger('Młoda kobieta', 'Młoda kobieta w czerwieni')).toBe(false);
    expect(sameStranger('Stary mężczyzna', 'Stary mężczyzna z blizną')).toBe(false);
  });
  it('does not take "we will not go" for going along', () => {
    expect(goesWith('Jeśli pójdziemy tędy, dojdziemy przed zmrokiem.')).toBe(true);
    expect(goesWith('Idę z wami.')).toBe(true);
    expect(goesWith('Nie pójdziemy z wami, my tu zostajemy.')).toBe(false);
    expect(goesWith('Nie idę z tobą.')).toBe(false);
  });
  it('reads "nie ma już X" as X gone, but not a line that only says X has no time', () => {
    const ilse = { id: 'ilse', name: 'Ilse Varga', stranger: 'Głos z domofonu', aliases: ['Ilse'] };
    expect(leftBehind('Nie ma już głosu Ilse ani szumu maszynowni.', ilse)).toBe(true);
    expect(leftBehind('W barze nie ma Ilse.', ilse)).toBe(true);
    expect(leftBehind('Ilse, nie ma już czasu!', ilse)).toBe(false);
    expect(leftBehind('Nie ma już czasu, Ilse.', ilse)).toBe(false);
    expect(leftBehind('Ilse mówi z głośnika.', ilse)).toBe(false);
  });
  it('does not leave behind someone a hero stays with', () => {
    const juno = { id: 'juno', name: 'Juno', aliases: [] };
    expect(leftBehind('Ja zostaję z Juno na randce we dwoje.', juno)).toBe(false);
    expect(leftBehind('Kilon zostaje z Juno przy ladzie, a Mira zostaje w gospodzie.', juno)).toBe(false);
    expect(leftBehind('Zostawiacie Juno przy ladzie.', juno)).toBe(true);
  });
  it('leaves no one behind on a word of their description, only on their name or whole label', () => {
    const juno = { id: 'juno', name: 'Juno Abara', stranger: 'Dziewczyna z kapsuły 31-20', aliases: ['Juno', 'nurka', 'dziewczyna z 31-20', 'ta mała od kabli', 'Meduza'] };
    expect(leftBehind('Kapsuła pozostaje ciemna, a ty czujesz, jak ciężar odpływa wraz z jej oddechem.', juno)).toBe(false);
    expect(leftBehind('Meduza zostaje w kapsule.', juno)).toBe(true);
    expect(leftBehind('Zostawiacie dziewczynę z kapsuły 31-20 przy drzwiach.', juno)).toBe(true);
    expect(walksOff('narrator: Ktoś z kapsuły obok wychodzi na korytarz.', juno)).toBe(false);
  });
  it('sees someone walk out of the place, the last word about them deciding', () => {
    const kasimir = { id: 'kasimir', name: 'Kasimir Varga', aliases: ['Kasimir'] };
    const juno = { id: 'juno', name: 'Juno', aliases: [] };
    const out = 'narrator: Klęka na chwilę przed wyjściem z baru.\nkasimir: Do zobaczenia rano.\nnarrator: Kasimir wychodzi w deszczową noc, a jego sylwetka wtapia się w mrok.\nnarrator: Juno siada ciężko na stołku.';
    expect(walksOff(out, kasimir)).toBe(true);
    expect(walksOff(out, juno)).toBe(false);
    // Watching someone go is not going; going with the heroes is not walking off; coming back undoes it.
    expect(walksOff('narrator: Juno patrzy, jak Kasimir wychodzi.', juno)).toBe(false);
    expect(walksOff('narrator: Kasimir wychodzi z wami na ulicę.', kasimir)).toBe(false);
    expect(walksOff('narrator: Kasimir wychodzi.\nnarrator: Po chwili Kasimir wraca z dwoma kubkami.', kasimir)).toBe(false);
    expect(walksOff('narrator: Kasimir wychodzi na chwilę.\nkasimir: Już jestem.', kasimir)).toBe(false);
    // The player's own words are a wish, not the story.
    expect(walksOff('seat:1: Kasimir niech wychodzi.\nnarrator: Kasimir kręci głową.', kasimir)).toBe(false);
    // "przed wyjściem", a smile gone from a face: no one walks out.
    expect(walksOff('narrator: Uśmiech znika z twarzy Juno.', juno)).toBe(false);
  });
  it('names a far place only by the first word of its name and every number in it', () => {
    expect(callsPlace('Wracamy do baru na kluski.', 'Bar Pod Rurą')).toBe(true);
    expect(callsPlace('Razem z Juno idziemy do kapsuły sypialnej.', 'Kapsuła 31-17')).toBe(false);
    expect(callsPlace('Idziemy do kapsuły 31-17 po notes.', 'Kapsuła 31-17')).toBe(true);
    expect(callsPlace('Wjeżdżacie na korytarz.', 'Korytarz piętra 31')).toBe(false);
    expect(callsPlace('Wychodzicie na korytarz trzydziestego pierwszego, numer 31 na drzwiach.', 'Korytarz piętra 31')).toBe(true);
  });
});
