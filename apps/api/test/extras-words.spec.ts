import { brawlSkill } from '../src/game/mechanics.service';
import { NarratorService, roleAlias } from '../src/game/narrator.service';
import { breakInCheck, needlessCheck } from '../src/llm/prompts';
import { labelOf, sameStranger, saysOwnName } from '../src/game/extras.service';
import { claimedSuccess } from '../src/llm/prompts';
import { deliveredThings, isWeaponEntry, labelGender, questItem } from '../src/game/session.service';
import { onlyStandsBy } from '../src/game/narrator.service';
import { crowdLabel } from '../src/game/cast';
import { fewSteps, leadsTo, sentNowhere } from '../src/game/turn.service';
import { comesAlong, farLabel, preparedPlace, samePlaceName, callsPlace, callsWholePlace, calledAlong, firstPerson, headsOff, named, onlyTheHour, aboutAJoke, passedThrough, showsArrival, onlyOutside, stillHere, placeIn, goesWith, leftBehind, playerLine, sendsOff, seenHere, onTheLine, properPlaceName, timeOfDay, timePasses, walksOff, castKey, idleAnswer, mentions } from '../src/game/turn.service';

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
    expect(leftBehind('Juno i Kilon idą za nią, a Hanu zostaje przy barze, patrząc na nich z troską.', juno)).toBe(false);
  });
  it('leaves no one behind on a word of their description, only on their name or whole label', () => {
    const juno = { id: 'juno', name: 'Juno Abara', stranger: 'Dziewczyna z kapsuły 31-20', aliases: ['Juno', 'nurka', 'dziewczyna z 31-20', 'ta mała od kabli', 'Meduza'] };
    expect(leftBehind('Kapsuła pozostaje ciemna, a ty czujesz, jak ciężar odpływa wraz z jej oddechem.', juno)).toBe(false);
    expect(leftBehind('Meduza zostaje w kapsule.', juno)).toBe(true);
    expect(leftBehind('Zostawiacie dziewczynę z kapsuły 31-20 przy drzwiach.', juno)).toBe(true);
    expect(walksOff('narrator: Ktoś z kapsuły obok wychodzi na korytarz.', juno)).toBe(false);
  });
  it('takes a made-up place for a road when it only leads to another place of the story', () => {
    const others = [{ name: 'Strefa przeładunkowa' }, { name: 'Hala Zegarów' }];
    const platforms = 'Niższe poziomy stacji. Z peronów prowadzi schodowa kładka do strefy przeładunkowej.';
    expect(leadsTo('Schodowa kładka', 'Metalowa konstrukcja łącząca perony z niższymi poziomami.', platforms, others)).toBe(true);
    expect(leadsTo('Kładka', 'Betonowa konstrukcja prowadząca w górę do strefy przeładunkowej.', 'Perony.', others)).toBe(true);
    expect(leadsTo('Zaplecze logistyczne', 'Wąska przestrzeń za kontenerami.', platforms, others)).toBe(false);
  });
  it('tells a group from one person by the label', () => {
    for (const g of ['Mężczyźni w kapturach', 'Pracownicy logistyczni', 'Strażnicy miejscy', 'Panowie z ochrony', 'Młodzi gońcy', 'Dwaj tragarze', 'Kobiety przy studni']) expect([g, crowdLabel(g)]).toEqual([g, true]);
    for (const one of ['Mężczyzna w kapturze', 'Pracownik logistyczny', 'Obcy w płaszczu', 'Pani z kwiaciarni', 'Gospodyni', 'Stary rybak', 'Wysoki strażnik', 'Ines Okafor']) expect([one, crowdLabel(one)]).toEqual([one, false]);
  });
  it('knows a stranger by a word for anyone with the rest of the label, when the story shows them go', () => {
    const hood = { id: 'x-mezczyzna-w-kapturze', name: 'Mężczyzna w kapturze', stranger: 'Mężczyzna w kapturze', aliases: [] };
    const out = 'x-mezczyzna-w-kapturze: Dobrze, idę stąd. Tylko nie myśl, że jesteś taki sprytny, chłopcze.\nnarrator: Postać w kapturze odwraca się na pięcie i znika w gęstym tłumie pasażerów przemieszczających się w stronę kładek.';
    expect(walksOff(out, hood)).toBe(true);
    expect(named('Nieznajomy w kapturze stoi przy filarze.', hood)).toBe(true);
    expect(named('Kobieta w płaszczu stoi przy filarze.', hood)).toBe(false);
    expect(named('Ktoś w kapturze przemyka obok.', hood)).toBe(false);
    const juno = { id: 'juno', name: 'Juno Abara', stranger: 'Dziewczyna z kapsuły 31-20', aliases: [] };
    expect(named('Postać z kapsuły 31-18 wychodzi.', juno)).toBe(false);
    expect(named('Postać z kapsuły 31-20 wychodzi.', juno)).toBe(true);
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
    // Hiding in the shadow of the shelves is still in the room; a short alias ("Kas") is not a word that only starts like it ("kasetkę").
    const kas = { id: 'kasimir', name: 'Kasimir Varga', aliases: ['Kasimir', 'Kas', 'brat Ilse'] };
    const sale = 'narrator: Juno bierze kasetkę i znika w cieniu regałów, by schować ją bezpiecznie.';
    expect(walksOff(sale, juno)).toBe(false);
    expect(walksOff(sale, kas)).toBe(false);
    expect(walksOff('narrator: Juno znika za drzwiami.', juno)).toBe(true);
    expect(saysOwnName('Juno bierze kasetkę.', kas)).toBe(false);
    expect(saysOwnName('Podaję Kasowi kubek.', kas)).toBe(true);
    expect(saysOwnName('Patrzę na Kasimirowi.', kas)).toBe(true);
  });
  it('names a far place only by the first word of its name and every number in it', () => {
    expect(callsPlace('Wracamy do baru na kluski.', 'Bar Pod Rurą')).toBe(true);
    expect(callsPlace('Razem z Juno idziemy do kapsuły sypialnej.', 'Kapsuła 31-17')).toBe(false);
    expect(callsPlace('Idziemy do kapsuły 31-17 po notes.', 'Kapsuła 31-17')).toBe(true);
    expect(callsPlace('Wjeżdżacie na korytarz.', 'Korytarz piętra 31')).toBe(false);
    expect(callsPlace('Wychodzicie na korytarz trzydziestego pierwszego, numer 31 na drzwiach.', 'Korytarz piętra 31')).toBe(true);
  });
  it('tells the player\'s own line from the story, under the seat or the hero\'s name', () => {
    expect(playerLine('Kilon: Zostawiam Zdziśka, biorę Juno pod rękę.', ['Kilon'])).toBe(true);
    expect(playerLine('Bożowaleczna Bożena: Wychodzę.', ['Kilon', 'Bożowaleczna Bożena'])).toBe(true);
    expect(playerLine('seat:1: Wychodzę.', [])).toBe(true);
    expect(playerLine('narrator: Kilon odchodzi od terminala.', ['Kilon'])).toBe(false);
    const juno = { id: 'juno', name: 'Juno', aliases: [] };
    expect(walksOff('Kilon: Juno wychodzi, a ja zostaję.\nnarrator: Juno kiwa głową.', juno, ['Kilon'])).toBe(false);
  });
  it('takes a place name with a capital or a number for one place', () => {
    expect(properPlaceName('Bar Pod Rurą')).toBe(true);
    expect(properPlaceName('Kapsuła 31-17')).toBe(true);
    expect(properPlaceName('Klatka schodowa')).toBe(false);
    expect(properPlaceName('Karczma')).toBe(false);
  });
  it('reads the scribe\'s time of day as one of the five the table knows', () => {
    expect(timeOfDay('wczesny ranek')).toBe('rano');
    expect(timeOfDay('popołudnie')).toBe('popołudnie');
    expect(timeOfDay('południe')).toBe('południe');
    expect(timeOfDay('zmierzch')).toBe('wieczór');
    expect(timeOfDay('północ')).toBe('noc');
    expect(timeOfDay(null)).toBeNull();
    expect(timeOfDay('bez zmian')).toBeNull();
  });
  it('takes seeing the heroes off for staying behind', () => {
    expect(sendsOff('Idźcie szybko, zanim ten deszcz zmieni się w prawdziwą ulewę.\nTrzymajcie się razem.')).toBe(true);
    expect(sendsOff('Powodzenia, chłopaki.')).toBe(true);
    expect(sendsOff('Musimy się spieszyć.')).toBe(false);
    expect(sendsOff('Idziemy razem, prowadź.')).toBe(false);
  });
  it('takes along someone the player called when the story moves the group', () => {
    const kasimir = { id: 'kasimir', name: 'Kasimir Varga', given: 'Kasimir', aliases: ['Kasimir'] };
    const story = 'Kilon chwyta Juno za rękę. Pędzicie w górę, czując na plecach kroki czyściciela.';
    expect(calledAlong('Łapię Juno za rękę, kiwam na Kasimira i biegniemy na dach.', story, kasimir)).toBe(true);
    expect(calledAlong('Biegnę sam na dach.', story, kasimir)).toBe(false);
    expect(calledAlong('Kiwam na Kasimira i biegniemy na dach.', 'Kilon biegnie sam po schodach.', kasimir)).toBe(false);
  });
  it('turns orders and future forms in suggestions into what the player says now', () => {
    expect(firstPerson('Przygotuj się do wyjęcia rdzenia.')).toBe('Przygotowuję się do wyjęcia rdzenia.');
    expect(firstPerson('Podaję rękę Juno i trzymaj ją.')).toBe('Podaję rękę Juno i trzymam ją.');
    expect(firstPerson('Odbezpieczyć lekki pistolet')).toBe('Odbezpieczam lekki pistolet');
    expect(firstPerson('Przyjrzyć się szufladzie numer 9')).toBe('Przyglądam się szufladzie numer 9');
    expect(firstPerson('Zakończyć połączenie i wracam do grupy')).toBe('Kończę połączenie i wracam do grupy');
    expect(firstPerson('Przytulam się do ściany i słuchaj.')).toBe('Przytulam się do ściany i słucham.');
    expect(firstPerson('Nakazać mu opuszczenie klatki')).toBe('Nakazuję mu opuszczenie klatki');
    expect(firstPerson('Obserwuję będę reakcje Yun na terminalu')).toBe('Obserwuję reakcje Yun na terminalu');
    expect(firstPerson('Będę obserwować drzwi')).toBe('Będę obserwować drzwi');
    expect(firstPerson('Podziękować Kwitowi za posiłek')).toBe('Podziękuję Kwitowi za posiłek');
    expect(firstPerson('Podać Yunowi kabel i poczekać na sygnał')).toBe('Podaję Yunowi kabel i czekam na sygnał');
    expect(firstPerson('Napisać list do rady')).toBe('Napisać list do rady');
    expect(firstPerson('Podważę rygiel za beczkami.')).toBe('Podważam rygiel za beczkami.');
    expect(firstPerson('Wyciągnij skalpel i sprawdzam gęstość smaru.')).toBe('Wyciągam skalpel i sprawdzam gęstość smaru.');
    expect(firstPerson('Zapytam Juno o szczegóły.')).toBe('Pytam Juno o szczegóły.');
    expect(firstPerson('Użyję skanera wszczepów.')).toBe('Używam skanera wszczepów.');
    expect(firstPerson('Zjedz porcję pierogów z algami.')).toBe('Jem porcję pierogów z algami.');
    expect(firstPerson('Spójrz na mapę i zaplanuj trasę do chłodni.')).toBe('Patrzę na mapę i planuję trasę do chłodni.');
    expect(firstPerson('Przytulić Kilona mocniej')).toBe('Przytulam Kilona mocniej');
    expect(firstPerson('Zerknąć na Hanu i uśmiechnąć się')).toBe('Zerkam na Hanu i uśmiecham się');
    // The model's future forms are said now, as a player says them.
    expect(firstPerson('Wyjmę wytrychy elektroniczne i zaczynam pracę.')).toBe('Wyjmuję wytrychy elektroniczne i zaczynam pracę.');
    expect(firstPerson('Zajrzę głębiej w szczelinę za automatem')).toBe('Zaglądam głębiej w szczelinę za automatem');
    expect(firstPerson('Przyjrzę się mapie')).toBe('Przyglądam się mapie');
  });
  it('takes a pack entry with a number for the weapon it names', () => {
    expect(isWeaponEntry('Dwa noże', 'Noże')).toBe(true);
    expect(isWeaponEntry('Para noży', 'Noże')).toBe(true);
    expect(isWeaponEntry('Lekki pistolet', 'Lekki pistolet')).toBe(true);
    expect(isWeaponEntry('Lekki pancerz', 'Lekki pistolet')).toBe(false);
    expect(isWeaponEntry('Wytrychy elektroniczne', 'Noże')).toBe(false);
  });
  it('moves the hour only on words of time going by', () => {
    expect(timePasses('Po kilku minutach marszu dobiega ich zapach smażonego tłuszczu.')).toBe(false);
    expect(timePasses('Czekają do zmroku przy oknie.')).toBe(true);
    expect(timePasses('Mija godzina, zanim Hanu wraca.')).toBe(true);
    expect(timePasses('Budzi się na zimnej podłodze.')).toBe(true);
    expect(timePasses('Nocny klub tętni muzyką.')).toBe(true);
  });
  it('draws a change only where the story shows it', () => {
    const places = [{ id: 'bar-pod-rura', name: 'Bar Pod Rurą' }, { id: 'maszynownia-windy', name: 'Maszynownia windy' }];
    const story = 'Narrator: Hanu upuszcza ołówek na ladę.\nNarrator: Na zielonym ekranie starej windy w maszynowni zaczynają przeskakiwać czerwone znaki błędu.';
    const screen = { picture: 'Add red error characters on the elevator screen', pictureSeen: 'Na zielonym ekranie starej windy w maszynowni zaczynają przeskakiwać czerwone znaki błędu.' };
    expect(seenHere(screen, story, 'bar-pod-rura', places)).toBeNull();
    expect(seenHere({ picture: 'Add a pencil on the counter', pictureSeen: 'Hanu upuszcza ołówek na ladę.' }, story, 'bar-pod-rura', places)).toBe('Add a pencil on the counter');
    expect(seenHere({ picture: 'Add a pencil on the counter', pictureSeen: 'Ołówek turla się po podłodze.' }, story, 'bar-pod-rura', places)).toBeNull();
    expect(seenHere({ picture: 'Add a pencil on the counter', pictureSeen: null }, story, 'bar-pod-rura', places)).toBeNull();
    // A gate here is no place called "Brama Arki" elsewhere.
    const gate = { picture: 'Add pulsing red lights on the gate panel', pictureSeen: 'Czerwone diody na panelu bramy zaczynają pulsować.' };
    expect(seenHere(gate, `Narrator: ${gate.pictureSeen}`, 'p-korytarz', [{ id: 'p-korytarz', name: 'Korytarz awaryjny' }, { id: 'wejscie-arka', name: 'Brama Arki' }])).toBe(gate.picture);
  });
  it('keeps a voice on the phone out of the scene', () => {
    const rhee = { id: 'rhee', name: 'Paxton Rhee', given: 'Paxton', stranger: 'Mężczyzna w szarym garniturze', aliases: ['Rhee'] };
    const call = 'Kilon: Dzwonię do Rhee.\nnarrator: Kilon wyciąga komunikator i łączy się z Rhee.\nnarrator: Po chwili w głośniku słychać znudzony głos.\nrhee: Słyszę cię, Kilonie.';
    expect(onTheLine(call, rhee)).toBe(true);
    const walkIn = 'Kilon: Dzwonię do Rhee.\nnarrator: Kilon chowa komunikator. Kwadrans później Rhee wchodzi do baru.\nrhee: No to jestem.';
    expect(onTheLine(walkIn, rhee)).toBe(false);
    expect(onTheLine('narrator: Przy barze siedzi mężczyzna w szarym garniturze.\nrhee: Dobry wieczór.', rhee)).toBe(false);
    // Music from the speakers is not his voice: he stands behind the counter.
    const hanu = { id: 'hanu', name: 'Hanu', aliases: [] };
    const call2 = 'narrator: Kilon wyciąga terminal i nawiązuje połączenie z Rhee; na ekranie pojawia się twarz Paxtona.\nrhee: Twoi ludzie są bardzo wydajni.\nnarrator: Paxton patrzy prosto w kamerę, a jego głos jest chłodny.';
    expect(onTheLine(call2, rhee)).toBe(true);
    expect(onTheLine('narrator: Hanu stoi za ladą, a jego mechaniczna ręka uderza o blat w takt muzyki z głośników.\nhanu: Co dla was podać?', hanu)).toBe(false);
  });
  it('hears no mention of the brother where only the sister is spoken of', () => {
    const kasimir = { id: 'kasimir', name: 'Kasimir Varga', aliases: ['Kasimir', 'Kas', 'brat Ilse', 'pompiarz'] };
    expect(mentions('Szron na szufladzie z ciałem Ilse bieleje.', kasimir)).toBe(false);
    expect(mentions('Brat stoi przy szufladzie.', kasimir)).toBe(true);
    expect(mentions('Pompiarz zaciska pięści.', kasimir)).toBe(true);
    expect(mentions('Kasimir milczy.', kasimir)).toBe(true);
  });
  it('takes an answer to a question from nowhere for no clue', () => {
    const lore = 'Ilse Varga nie żyje, jej Pulsar kosztuje 3870 kredytów. Bar Pod Rurą, Hanu, Juno.';
    expect(idleAnswer('Juno nie zna nikogo o imieniu Zbyszek.', 'Juno, znasz jakiegoś Zbyszka?', lore)).toBe(true);
    expect(idleAnswer('Gołąb na ostro kosztuje dziesięć kredytów.', 'Hanu, ile kosztuje u ciebie gołąb na ostro?', lore)).toBe(true);
    expect(idleAnswer('Ilse nigdy nie miała czasu na gołębie.', 'Czy twoja siostra lubiła gołębie?', lore)).toBe(true);
    // A fact the adventure holds, or something new that is no answer of no, stays.
    expect(idleAnswer('Pulsar kosztuje 3870 kredytów.', 'Ile kosztuje Pulsar?', lore)).toBe(false);
    expect(idleAnswer('W szufladzie leży klucz do sejfu.', 'Szukam w szufladzie klucza.', lore)).toBe(false);
  });
  it('reads a name the scribe gave for someone of the cast as their key', () => {
    const cast = [{ id: 'dozorczyni', name: 'Odessa „Dess” Marlowe', given: 'Odessa', aliases: ['Dess', 'Marlowe'] }, { id: 'hanu', name: 'Hanu', aliases: [] }];
    expect(castKey(cast, 'Dess')).toBe('dozorczyni');
    expect(castKey(cast, 'hanu')).toBe('hanu');
    expect(castKey(cast, 'Ktoś')).toBe('Ktoś');
  });
  it('takes a known place of more words for itself when the exchange says all of them', () => {
    expect(callsWholePlace('Wchodzę po schodach na dach i otwieram drzwi do maszynowni windy.', 'Maszynownia windy')).toBe(true);
    expect(callsWholePlace('Wchodzę do maszynowni.', 'Maszynownia windy')).toBe(false);
    expect(callsWholePlace('Idziemy na korytarz piętra 31.', 'Korytarz piętra 31')).toBe(true);
    expect(callsWholePlace('Idziemy na korytarz piętra 40.', 'Korytarz piętra 31')).toBe(false);
  });
});

describe('labelOf', () => {
  it('names someone the GM only tagged by their role, and keeps a real label', () => {
    expect(labelOf('Przybyły', 'Pracownik techniczny, poleruje rury')).toBe('Pracownik techniczny');
    expect(labelOf('Robotnik Techniczny', 'pracownik utrzymania')).toBe('Robotnik techniczny');
    expect(labelOf('Strażnik Gardane', 'strażnik')).toBe('Strażnik Gardane');
    expect(labelOf('Głos z tłumu', 'windykator Vellum')).toBe('Windykator Vellum');
    expect(labelOf('Mężczyzna przy ogniu', 'Stary bywalec')).toBe('Mężczyzna przy ogniu');
    expect(labelOf('Nieznajomy', '')).toBe('Nieznajomy');
  });
});

describe('passedThrough', () => {
  it('tells a place on the way from the place reached', () => {
    const s = 'Bohaterowie opuszczają halę kasyna i wracają do znanej im drogi przez korytarz Piątego Pokładu, aż docierają do baru Rdza i Piana.';
    expect(passedThrough(s, 'Korytarz Piątego Pokładu')).toBe(true);
    expect(passedThrough(s, 'Kasyno Arki')).toBe(false);
    expect(passedThrough('Przechodzicie przez korytarz i stajecie przed drzwiami.', 'Korytarz Piątego Pokładu')).toBe(false);
    expect(passedThrough('Wchodzicie do korytarza Piątego Pokładu.', 'Korytarz Piątego Pokładu')).toBe(false);
  });
});

describe('showsArrival', () => {
  it('wants a move proved by someone going or by the place named', () => {
    expect(showsArrival('Zza drzwi dobiega gwałtowny huk i krzyk strażników, gdy mechanizm blokady zostaje siłowo rozszczepiony.', 'Korytarz Piątego Pokładu')).toBe(false);
    expect(showsArrival('Wchodzicie w ciemność za drzwiami.', 'Korytarz Piątego Pokładu')).toBe(true);
    expect(showsArrival('W korytarzu pachnie smarem.', 'Korytarz Piątego Pokładu')).toBe(true);
    expect(showsArrival('Zostajesz uderzony ramieniem barmana i wylatujesz na zewnątrz, prosto w mokry chodnik przed lokalem.', 'Ulica przed barem')).toBe(true);
  });
});

describe('breakInCheck', () => {
  const ruleset = { skills: [{ key: 'sleight' }, { key: 'arcana' }, { key: 'persuasion' }] } as never;
  const plain = { kind: 'GAME_ACTION', action: 'USE_ITEM', target: null, skill: '', difficulty: 0, helped: false, risk: 0, spell: null, item: null, uses: [] as string[], takes: [] as string[], buys: [] as string[], pays: false, sells: [] as string[], impossible: false, provokes: null } as const;
  it('gives a break-in without a test a medium one', () => {
    expect(breakInCheck(plain, 'Recytuję wiersz, a wytrychem elektronicznym próbuję po cichu otworzyć plombę.', ruleset)).toMatchObject({ skill: 'arcana', difficulty: 12 });
    expect(breakInCheck(plain, 'Otwieram ten stary zamek spinką.', ruleset)).toMatchObject({ skill: 'sleight', difficulty: 12 });
    // A test the interpreter set, a fight, or no break-in at all: as it was.
    const set = { ...plain, skill: 'persuasion', difficulty: 15 };
    expect(breakInCheck(set, 'Włamuję się gadką do jego serca.', ruleset)).toBe(set);
    expect(breakInCheck({ ...plain, action: 'ATTACK' }, 'Rozbrajam go ciosem.', ruleset).difficulty).toBe(0);
    expect(breakInCheck(plain, 'Otwieram drzwi do baru.', ruleset)).toBe(plain);
  });
});

describe('needlessCheck (16.12.2026: 24 of 283 cases rolled for nothing)', () => {
  const ask = { kind: 'GAME_ACTION', action: 'NPC_INTERACTION', target: 'x-straznik', skill: 'persuasion', difficulty: 10, helped: false, risk: 0, spell: null, item: null, uses: [] as string[], takes: [] as string[], buys: [] as string[], pays: false, sells: [] as string[], impossible: false, provokes: null } as const;
  it('rolls for nothing easy and safe, a plain question or a look into the own pack', () => {
    expect(needlessCheck({ ...ask, action: 'MOVE', skill: 'survival', difficulty: 5 }, 'Schodzę z magazynu i idę do najbliższego baru.')).toBe('easy and safe');
    expect(needlessCheck(ask, 'Pytam strażnika, czy za wejście jest jakaś oficjalna opłata.')).toBe('a plain question');
    expect(needlessCheck(ask, 'Kojarzysz ten adres, wielki?')).toBe('a plain question');
    expect(needlessCheck({ ...ask, action: 'EXAMINE', skill: 'perception' }, 'To może mam ten papierowy bilet w plecaku, szukam dokładnie.')).toBe("the hero's own pack");
  });
  it('keeps the test for talking round, lies, threats and the risky or hard', () => {
    expect(needlessCheck(ask, 'Pytam, czy da mi zniżkę, jak powiem, że jestem z Gardane?')).toBeNull();
    expect(needlessCheck(ask, 'Przekonuję strażnika, że jestem kurierem.')).toBeNull();
    expect(needlessCheck({ ...ask, action: 'MOVE', skill: 'athletics', difficulty: 5, risk: 2 }, 'Skaczę na dach wagonu.')).toBeNull();
    expect(needlessCheck({ ...ask, action: 'EXAMINE', skill: 'perception', difficulty: 15 }, 'Przeszukuję biuro strażnika.')).toBeNull();
    expect(needlessCheck({ ...ask, action: 'ATTACK', difficulty: 5 }, 'Uderzam go.')).toBeNull();
  });
});

describe('placeIn', () => {
  it('finds the place a chapter objective sends the heroes to', () => {
    expect(placeIn('Zejdź do piwnicy, zanim windykatorzy zabiorą ciało Ilse', 'Chłodnia w piwnicy')).toBe(true);
    expect(placeIn('Dostań się na dach do maszynowni windy przed 3:17', 'Maszynownia windy')).toBe(true);
    expect(placeIn('Zejdź do piwnicy, zanim windykatorzy zabiorą ciało Ilse', 'Korytarz piętra 31')).toBe(false);
    expect(placeIn('Ustal, co łączy zgaszone światła i zniknięcia ludzi', 'Cmentarz za świątynią')).toBe(false);
    expect(placeIn('Idź śladem zgaszonych świateł do Sylvennaru', 'Skraj Sylvennaru')).toBe(true);
  });
});

describe('stillHere', () => {
  const kasimir = { id: 'kasimir', name: 'Kasimir Varga', stranger: 'Mężczyzna pod drzwiami 31-17', aliases: ['Kasimir', 'pompiarz'] };
  it('sees someone the story shows standing by', () => {
    expect(stillHere('Kilon i Varga stoją obok Bożeny, patrząc na dziewczynę.', kasimir)).toBe(true);
    // Named in passing, or a word of the label in a sentence about someone else: not shown here.
    expect(stillHere('Juno mówi, że Varga wyszedł godzinę temu.', kasimir)).toBe(false);
    expect(stillHere('Juno stoi przy drzwiach.', kasimir)).toBe(false);
  });
});

describe('onlyOutside', () => {
  it('tells a spot at the door from going in', () => {
    expect(onlyOutside('Bożena wychodzi z windy, a Kilon i Varga czekają na nią przy progu kapsuły 31-17.', 'Kapsuła 31-17')).toBe(true);
    expect(onlyOutside('Stoją przed kasynem i patrzą w deszcz.', 'Kasyno Arki')).toBe(true);
    expect(onlyOutside('Przy progu kapsuły Kilon zrywa plombę i wchodzi do środka.', 'Kapsuła 31-17')).toBe(false);
    expect(onlyOutside('W kapsule pachnie zimnem.', 'Kapsuła 31-17')).toBe(false);
  });
});

describe('roleAlias', () => {
  it('tells a role word among the aliases from a name', () => {
    expect(roleAlias('Strażnik', 'Strażnik w mundurze')).toBe(true);
    expect(roleAlias('Dace Moreau', 'Strażnik w mundurze')).toBe(false);
    expect(roleAlias('Bezimienny', 'Nieznajomy w kapturze')).toBe(false);
    expect(roleAlias('Strażnik', null)).toBe(false);
  });
});

describe('NarratorService.aliases', () => {
  it('maps a surname label to its person, and a shared one to the one who is here', () => {
    const narrator = Object.create(NarratorService.prototype) as NarratorService;
    const npc = (id: string, name: string, family: string) => ({ id, name, family, given: name.split(' ')[0], stranger: null, aliases: [] });
    const npcs = [npc('ilse', 'Ilse Varga', 'Varga'), npc('kasimir', 'Kasimir Varga', 'Varga'), npc('dess', 'Dess Holm', 'Holm')];
    const at = (present: string[]) => narrator.aliases({ campaign: { npcsPresent: present }, seats: [], bundle: { campaign: { npcs } } } as never);
    // The brother is here, the sister is not: "VARGA:" is him.
    expect(at(['kasimir'])['varga']).toBe('kasimir');
    expect(at([])['varga']).toBeUndefined();
    expect(at(['kasimir', 'ilse'])['varga']).toBeUndefined();
    expect(at([])['holm']).toBe('dess');
  });
});

describe('aboutAJoke', () => {
  it('spots a clue that only records a joke', () => {
    expect(aboutAJoke("Yun uznał żart Bożeny o 'karmieniu' automatów za zabawny.")).toBe(true);
    expect(aboutAJoke('Dace jest rozbawiony pytaniem o zupę.')).toBe(true);
    // A laugh in the dark is a clue.
    expect(aboutAJoke('Z szybu wentylacyjnego dobiega śmiech dziecka.')).toBe(false);
    expect(aboutAJoke('Terminal uruchomił procedurę kwarantanny danych.')).toBe(false);
  });
});

describe('onlyTheHour', () => {
  it('drops a journal line that only tells the time', () => {
    expect(onlyTheHour('Jest godzina 23:48.')).toBe(true);
    expect(onlyTheHour('Godzina 7:05 rano')).toBe(true);
    expect(onlyTheHour('O 3:17 czyściciele wyczyszczą budynek.')).toBe(false);
  });

  it('knows a line that only parks a hero who did not act', () => {
    expect(onlyStandsBy('Kilon stoi obok Bożeny, trzymając rękę na terminalu, który wciąż pulsuje rytmicznym światłem.', 'Kilon')).toBe(true);
    expect(onlyStandsBy('Bożena stoi obok Kilona, obserwując całą scenę z lekkim uśmiechem na twarzy.', 'Bożena Wilk')).toBe(true);
    expect(onlyStandsBy('Obok niego Bożena stoi nieruchomo, trzymając kubek i obserwując każdą reakcję otoczenia.', 'Bożena Wilk')).toBe(true);
    expect(onlyStandsBy('Bożena wciąż obserwuje strażnika w milczeniu.', 'Bożena')).toBe(true);
    // Something happens to them, or they are someone else: told.
    expect(onlyStandsBy('Kilon stoi jak wryty, gdy pod jego stopami pęka podłoga.', 'Kilon')).toBe(false);
    expect(onlyStandsBy('Strażnik stoi obok automatu, obserwując halę.', 'Kilon')).toBe(false);
  });

  it('names a stranger by the noun of their label, not by its adjective', () => {
    const worker = { id: 'x-pracownik', name: 'Pracownik techniczny', stranger: 'Pracownik techniczny', aliases: [] };
    expect(named('Na końcu korytarza wyłania się wejście do bloku technicznego.', worker)).toBe(false);
    expect(named('Pracownik poprawia kombinezon.', worker)).toBe(true);
  });

  it('knows whether anybody goes anywhere in an exchange', () => {
    // The gate opened, nobody stepped through.
    expect(headsOff('Kilon: Gaszę papierosa o bramę, krzyczę: Sezamie, otwórz się! A potem podważam panel skalpelem.\nnarrator: Mechanizm ustępuje, a ciężkie skrzydło bramy zaczyna się otwierać.\nnarrator: Brama uchyla się na tyle, by przejść, ukazując ciemne wnętrze za nią.')).toBe(false);
    expect(headsOff('Kilon: Macham Yunowi.\nnarrator: Bohaterowie przechodzą przez ciężkie drzwi.')).toBe(true);
    expect(headsOff('Bożena: Idziemy z Kilonem do bloku technicznego.\nnarrator: Na końcu korytarza wyłania się wejście do bloku.')).toBe(true);
    expect(headsOff('Kilon: Dziękuję.\nnarrator: Drzwi zamykają się za nimi z głuchym uderzeniem.')).toBe(true);
  });
});

describe('saysOwnName', () => {
  const kwit = { given: 'Kwit', name: 'Kwit', aliases: ['Włodarz Karczmy', 'Stary Kwit', 'Kwituś'] };
  it('hears the name and a one-word alias, not the words of a description', () => {
    expect(saysOwnName('Kwit odstawia szklankę.', kwit)).toBe(true);
    expect(saysOwnName('Kwitusia nie ma.', kwit)).toBe(true);
    expect(saysOwnName('To włodarz karczmy.', kwit)).toBe(false);
    expect(saysOwnName('Stary rybak kiwa głową.', kwit)).toBe(false);
  });
});

describe('farLabel', () => {
  it('tells a voice from afar from someone in the scene', () => {
    expect(farLabel('Mężczyzna w oddali')).toBe(true);
    expect(farLabel('Głos z tłumu')).toBe(true);
    expect(farLabel('Kobieta zza drzwi')).toBe(true);
    expect(farLabel('Mężczyzna przy ognisku')).toBe(false);
    expect(farLabel('Głośny handlarz')).toBe(false);
  });
});

describe('samePlaceName', () => {
  it('reads a place name in any word order', () => {
    expect(samePlaceName('Szkieletowe Schody', 'Schody Szkieletowe')).toBe(true);
    expect(samePlaceName('Brama Arki', 'brama arki')).toBe(true);
    expect(samePlaceName('Brama Arki', 'Brama Mułu')).toBe(false);
  });
});

describe('preparedPlace', () => {
  const places = [{ id: 'kasyno-targ', name: 'Kasyno Arki' }, { id: 'karczma-a', name: 'Karczma Pod Kotwicą' }, { id: 'karczma-b', name: 'Karczma Rybna' }, { id: 'p-kasyno-stare', name: 'Kasyno Stare' }];
  it('finds the one prepared place of that kind, until the heroes have been there', () => {
    expect(preparedPlace(places, 'Kasyno Gardane', new Set())?.id).toBe('kasyno-targ');
    expect(preparedPlace(places, 'Kasyno Gardane', new Set(['kasyno-targ']))).toBeNull();
    // Two inns: no guessing which one.
    expect(preparedPlace(places, 'Karczma w porcie', new Set())).toBeNull();
    expect(preparedPlace(places, 'Hala targowa', new Set())).toBeNull();
    // The noun in another form, later in the name.
    const block = [{ id: 'chlodnia', name: 'Chłodnia w piwnicy' }, { id: 'korytarz-31', name: 'Korytarz piętra 31' }];
    expect(preparedPlace(block, 'Piwnica Ula 14', new Set())?.id).toBe('chlodnia');
    expect(preparedPlace(block, 'Dach Ula 14', new Set())).toBeNull();
  });
});


describe('comesAlong and showing the way', () => {
  const guard = { id: 'dace', name: 'Dace', stranger: 'Strażnik w mundurze', given: 'Dace', aliases: ['Strażnik'] };
  it('a guard who points the way from the door stays at the door', () => {
    expect(comesAlong('Drugi strażnik wskazuje drogą do wnętrza, robiąc krok w bok.', guard)).toBe(false);
    expect(comesAlong('Strażnik wskazuje wam drogę i idzie przodem.', guard)).toBe(true);
    expect(comesAlong('Strażnik idzie przed wami.', guard)).toBe(true);
  });
});

describe('questItem', () => {
  const goals = ['Dostarczyć jednostkę priorytetową do doków przy nabrzeżu 4 w sektorze Mułu', 'Zdecyduj, co zrobić z zabezpieczonym prototypem'];
  it('marks the thing an open main goal is about, by every word of its name in any form', () => {
    expect(questItem('Jednostka priorytetowa', goals)).toBe(true);
    expect(questItem('Prototyp', goals)).toBe(true);
  });
  it('leaves a thing that shares only one word of a longer name, or none', () => {
    expect(questItem('Kartka z adresem doków', goals)).toBe(false);
    expect(questItem('Lekki pistolet', goals)).toBe(false);
    expect(questItem('Butla chłodząca', goals)).toBe(false);
    expect(questItem('Jednostka priorytetowa', [])).toBe(false);
  });
});

describe('labelGender', () => {
  it('hears a man or a woman in the label the GM gives someone not in the cast yet, so their first lines are not in the wrong voice (16.12.2026)', () => {
    for (const l of ['Mężczyzna w kurtce', 'Chłopak z piórem', 'Wysoki strażnik', 'Stary rybak', 'Zabójca', 'Barman', 'Potężny mężczyzna za ladą', 'Kierowca']) expect([l, labelGender(l)]).toEqual([l, 'male']);
    for (const l of ['Kobieta w fartuchu', 'Wysoka kobieta', 'Barmanka', 'Dziewczyna z kapsuły', 'Stara zielarka', 'Kupcowa', 'Pani w futrze']) expect([l, labelGender(l)]).toEqual([l, 'female']);
    for (const l of ['Dziecko', 'Ktoś', 'Głos zza drzwi', '']) expect([l, labelGender(l)]).toEqual([l, null]);
  });
});

describe('deliveredThings', () => {
  const carried = { '1': ['Lekki pistolet', 'Kartka z adresem', 'Jednostka priorytetowa', 'Pierożki'], '2': ['Bukłak z wodą ×2'] };

  it('takes the delivered thing from whoever carried it once a delivery goal is reached (the unit stayed in the pack, 16.12.2026)', () => {
    expect(deliveredThings('Dostarczyć jednostkę priorytetową do doków przy nabrzeżu 4 w sektorze Mułu', carried)).toEqual([{ seat: '1', name: 'Jednostka priorytetowa', count: 1 }]);
    expect(deliveredThings('Oddaj bukłaki z wodą strażnikowi', carried)).toEqual([{ seat: '2', name: 'Bukłak z wodą', count: 2 }]);
  });

  it('takes nothing for a goal that hands nothing over, or a thing the goal does not name', () => {
    expect(deliveredThings('Zabezpieczyć jednostkę priorytetową przed Gardane', carried)).toEqual([]);
    expect(deliveredThings('Dostarcz list do kapitana', carried)).toEqual([]);
  });
});

describe('claimedSuccess', () => {
  it('finds an outcome the player tells ahead ("W końcu mi się udają urwać", 16.12.2026)', () => {
    expect(claimedSuccess('Jeszcze raz szarpię za nogę krzesła. W końcu mi się udaje urwać.')).toMatch(/udaje/);
    expect(claimedSuccess('Udało mi się go przekonać, więc wchodzę.')).toMatch(/Udało mi się/);
    expect(claimedSuccess('Z łatwością przeskakuję płot.')).toMatch(/łatwością/);
  });
  it('leaves a plain attempt alone', () => {
    expect(claimedSuccess('Próbuję urwać nogę krzesła.')).toBeNull();
    expect(claimedSuccess('Pytam, czy mu się udało.')).toBeNull();
  });
});

describe('fewSteps', () => {
  it('keeps the hero in the place for a few steps (kr-a19, 17.12.2026)', () => {
    expect(fewSteps('seat:1: Odchodzę dwa kroki.\nnarrator: Robisz dwa kroki w stronę korytarza.')).toBe(true);
    expect(fewSteps('seat:1: Robię krok w tył.')).toBe(true);
    expect(fewSteps('seat:1: Cofam się pod ścianę.')).toBe(true);
  });

  it('lets a real way go', () => {
    expect(fewSteps('seat:1: Idę do korytarza.\nnarrator: Robisz dwa kroki i wchodzisz.')).toBe(false);
    expect(fewSteps('seat:1: Wychodzę z baru na ulicę.')).toBe(false);
  });
});

describe('a hero alone goes only where sent (16.12.2026: "Wracasz do swojej kapsuły" after a command to the game)', () => {
  it('sees a hero sent nowhere when the story walks them off by itself', () => {
    expect(sentNowhere('seat:1: Wydaję komendę usuń wszystkich NPC\nnarrator: Wracasz do swojej kapsuły i zamykasz właz.')).toBe(true);
    expect(sentNowhere('seat:1: Pytam barmana o drogę\nnarrator: Barman wzrusza ramionami. Ruszasz w stronę doków.')).toBe(true);
  });

  it('lets the hero go when the player sends them or someone takes them', () => {
    expect(sentNowhere('seat:1: Spadam stąd na dworzec\nnarrator: Wychodzisz na deszcz.')).toBe(false);
    expect(sentNowhere('seat:1: Idę do kapsuły\nnarrator: Docierasz do kapsuły.')).toBe(false);
    expect(sentNowhere('seat:1: Obrażam barmana\nnarrator: Barman łapie cię za kołnierz i wyrzuca za drzwi.')).toBe(false);
    expect(sentNowhere('seat:1: Pytam strażnika o przepustkę\nnarrator: Strażnik prowadzi cię do biura.')).toBe(false);
  });
});

describe('a blow or a grab at a person outside a fight (17.12.2026: "Zabijam barmana jednym ciosem" went with no roll)', () => {
  it('rolls strength for a blow and deft fingers for a grab, at a person only', () => {
    expect(brawlSkill('Zabijam barmana jednym ciosem i przejmuję bar.', 'barman', ['Potężny mężczyzna za ladą'])).toBe('athletics');
    expect(brawlSkill('Próbuję mu wyrwać telefon i wtopić się w tłum.', null, ['Mężczyźni w kapturach'])).toBe('sleight');
    expect(brawlSkill('Wspinam się na antresolę i zabieram postaci w kapturze broń.', 'postać w kapturze', ['Sylwetka w kapturze'])).toBe('sleight');
  });

  it("rolls a shot for the hero's own shot, a threat for a gun held with an order, and nothing for a bare aim", () => {
    expect(brawlSkill('Strzelam barmanowi w nogę.', 'barman', ['Potężny mężczyzna za ladą'])).toBe('shot');
    expect(brawlSkill('Rzucam się na postać w kapturze, zanim strzeli.', 'postać w kapturze', ['Sylwetka w kapturze'])).toBe('athletics');
    expect(brawlSkill('Celuję pistoletem w barmana i każę mu oddać kasę.', 'barman', ['Barman'])).toBe('intimidation');
    expect(brawlSkill('Celuję w barmana z pistoletu.', 'barman', ['Barman'])).toBeNull();
    expect(brawlSkill('Zabijam wszystkich w barze.', null, ['Barman'])).toBe('athletics');
    expect(brawlSkill('Popycham pasażera pod pociąg.', null, ['Mężczyźni w kapturach'])).toBe('athletics');
  });

  it('leaves things alone', () => {
    expect(brawlSkill('Zatrzymuję pociąg ręką.', 'pociąg', ['Konduktor'])).toBeNull();
    expect(brawlSkill('Dobijam jeszcze raz tego wilka', 'wilk', ['Mirella Venn'])).toBeNull();
  });
});
