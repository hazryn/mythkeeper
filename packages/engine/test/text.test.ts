import { describe, expect, it } from 'vitest';
import { sameAim, asksName, mendWords, echoOf, echoes, reportsSpeech, selfName, fold, nearDuplicate, overusedTics, phantomSpeech, unrevealedNames, sameGoal, sequelBondQuestion, stepToward, voicedParts, joinVoiced, restatesOpen, errandOfNow, takesUp, turnsDown, favourGoal, heroTask } from '../src/text';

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
    // The hero who did not act, parked by the one who did, turn after turn.
    const idle = ['Bożena stoi obok Kilona, obserwując całą scenę z lekkim uśmiechem na twarzy.', 'Kilon stoi blisko, obserwując pracę Bożeny.', 'Bożena stoi obok, obserwując jego działania z lekkim uśmiechem.'];
    expect(overusedTics(idle).map((t) => t.lines)).toEqual([3]);
    expect(overusedTics(idle, 2).map((t) => t.label)).toEqual(['ktoś tylko stoi obok i obserwuje („stoi obok Kilona, obserwując”)', 'lekki uśmiech']);
  });

  it('tells a player who reports what their hero says from one who says it, thinks or looks', () => {
    for (const told of [
      'Odchodzę do Eliana, uciskam mu dłoń po raz kolejny i mówię, że możemy wyruszać w tej chwili',
      'Dziękuję handlarzom, pytam ich o imiona i się z nimi żegnam',
      'Podchodzę do handlarzy, witam się z nimi i mówię, że chcę kupić zapasy na podróż',
      'Opowiadam im, co zobaczyłem w piwnicy',
      'Gwidon mówi strażnikowi, żeby się odsunął',
      'Biorę notes w skórzanej oprawie i czytam ostatnią stronę na głos.',
      'Recytuję do kamery wiersz o zupie rybnej',
    ])
      expect(reportsSpeech(told), told).toBe(true);
    for (const own of [
      'A czy macie jeszcze coś do picia, jakąś wodę w butelkach do kupna?',
      'Jak to co? Myślę, że powinieneś iść do kart, no i rozesłać ten transport.',
      'Nie muszę Ci się tłumaczyć w jaki sposób to zrobiłem, ale te szpary są już załatane',
      'Dobra, trzeba się rozliczyć z Valeriusem',
      'Zastanawiam się, czy to dobry pomysł',
      'Patrzę w stronę okna',
      'Czytam w myślach ostatnią stronę notesu',
    ])
      expect(reportsSpeech(own), own).toBe(false);
  });

  it('knows a hero line that only repeats the player', () => {
    const said = 'Jak to co? Myślę, że powinieneś iść do kart, no i rozesłać ten transport. W czym chciałem jeszcze wam tutaj pomóc? Załatałem te dziury.';
    expect(echoes('Załatałem te dziury.', said)).toBe(true);
    expect(echoes('Jak to co? Myślę, że powinieneś iść do kart, no i rozesłać ten transport.', said)).toBe(true);
    expect(echoes('Możemy ruszać w tej chwili, chłopcze.', 'mówię, że możemy wyruszać w tej chwili')).toBe(false);
    expect(echoes('Pospiesz się z tym pobieraniem.', 'Poprawiam Kilonowi kołnierz i mówię mu, żeby się pospieszył z tym pobieraniem')).toBe(false);
  });
  it('hears a person give their own name', () => {
    expect(asksName('Jak masz na imię?')).toBe(true);
    // Asking two women at once (16.12.2026).
    expect(asksName('Podchodzę do dwóch kobiet i pytam je o imiona i co tu robią')).toBe(true);
    expect(asksName('Jak się nazywacie?')).toBe(true);
    expect(asksName('Przedstaw się, nieznajomy.')).toBe(true);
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

describe('sameGoal', () => {
  it('takes a goal said again with a qualifier for the one the heroes have', () => {
    expect(sameGoal('Zdecydować los Ilse oraz dowodu przed przyjściem Czyścicieli', ['Poznać całą prawdę od Babci i zdecydować los Ilse oraz dowodu'])).toBe(true);
  });
  it('keeps goals about different things apart', () => {
    expect(sameGoal('Pomóc Kasimirowi pochować Ilse przed przyjściem Vellum Somatics', ['Poznać całą prawdę od Babci i zdecydować los Ilse oraz dowodu'])).toBe(false);
    expect(sameGoal('Odnaleźć zaginionego brata karczmarki', ['Odnaleźć klucz do piwnicy karczmy'])).toBe(false);
  });
  it('takes a journal entry said again in other words for the same', () => {
    expect(sameGoal('Windykatorzy zgodzili się na układ: oddają Babcię w zamian za bezpieczne wyjście z dowodem.', ['Czyściciele zaakceptowali propozycję Bożeny: oddanie Babci w zamian za bezpieczne wyjście z dowodem.'])).toBe(true);
    expect(sameGoal('Windykatorzy zaakceptowali warunki oddania Babci w zamian za bezpieczne wyjście z dowodem.', ['Czyściciele zaakceptowali propozycję Bożeny: oddanie Babci w zamian za bezpieczne wyjście z dowodem.'])).toBe(true);
    expect(sameGoal('Kasimir czeka w chłodni z pojemnikiem na próbki.', ['Czyściciele zaakceptowali propozycję Bożeny: oddanie Babci w zamian za bezpieczne wyjście z dowodem.'])).toBe(false);
  });

  it('mends a plural order with its ending doubled, and nothing that is right', () => {
    expect(mendWords('Jeśli chcecie uciekać, bierzciecie lewą ścieżkę i skręcajciecie przy rurach.')).toBe('Jeśli chcecie uciekać, bierzcie lewą ścieżkę i skręcajcie przy rurach.');
    expect(mendWords('Chcecie? Bierzcie. Przecięcie kabla, dziecię.')).toBe('Chcecie? Bierzcie. Przecięcie kabla, dziecię.');
    expect(mendWords('Trzy tysiąc osiemset siedemdziesiąt kredytów, a nie pięć tysiące.')).toBe('Trzy tysiące osiemset siedemdziesiąt kredytów, a nie pięć tysięcy.');
    expect(mendWords('Na trzydziestym siódmymym piętrze, przy starym kominie.')).toBe('Na trzydziestym siódmym piętrze, przy starym kominie.');
    expect(mendWords('Dwa tysiące, sto tysięcy i jeden tysiąc. Z miasta tysiące ludzi.')).toBe('Dwa tysiące, sto tysięcy i jeden tysiąc. Z miasta tysiące ludzi.');
    expect(mendWords('Zabrała ze sobą noż do alg i dwa noże.')).toBe('Zabrała ze sobą nóż do alg i dwa noże.');
    expect(mendWords('Poprawia brudny kombinez. Mężczyzna w kombinezie.')).toBe('Poprawia brudny kombinezon. Mężczyzna w kombinezonie.');
  });
});

describe('sequelBondQuestion', () => {
  const q = 'Co was łączy i dlaczego zdecydowaliście się przyjąć zlecenie z Lustra zamiast spędzić noc w Mule?';
  const legacy = [{ title: 'Abonament po śmierci', heroes: ['Kilon', 'Bożena'] }];
  it('keeps the why for heroes who come back together', () => {
    expect(sequelBondQuestion(q, legacy, ['Kilon', 'Bożena'])).toBe('Znacie się z przygody „Abonament po śmierci”. Dlaczego zdecydowaliście się przyjąć zlecenie z Lustra zamiast spędzić noc w Mule?');
    expect(sequelBondQuestion('Dokąd zmierzacie?', legacy, ['Kilon', 'Bożena'])).toBe('Znacie się z przygody „Abonament po śmierci”. Dokąd zmierzacie?');
  });
  it('asks a new party the whole question', () => {
    expect(sequelBondQuestion(q, [], ['Kilon', 'Bożena'])).toBe(q);
    expect(sequelBondQuestion(q, legacy, ['Kilon', 'Wenda'])).toBe(q);
  });
});

describe('stepToward', () => {
  const open = ['Wejść na piąty pokład Arki', 'Znajdź Yuna w dolnych sektorach'];
  it('knows a step on the way to an open goal', () => {
    expect(stepToward('Ominąć główny węzeł wentylacyjny, aby dotrzeć do szczeliny na piąty pokład', open)).toBe(true);
    expect(stepToward('Ukraść klucz, żeby otworzyć skarbiec', open)).toBe(false);
    expect(stepToward('Dotrzeć na piąty pokład', [])).toBe(false);
  });

  it('voices a long first line in two parts cut at a comma', () => {
    expect(voicedParts('Bożena poprawia kołnierz koszuli Kilona, upewniając się, że czerwień kraty dobrze prezentuje się w słabym świetle korytarza.')).toEqual(['Bożena poprawia kołnierz koszuli Kilona,', 'upewniając się, że czerwień kraty dobrze prezentuje się w słabym świetle korytarza.']);
    expect(voicedParts('Automaty do gier nie reagują na guzik; mechanizm zgrzyta i wyrzuca metalowy krążek z powrotem do środka.')).toEqual(['Automaty do gier nie reagują na guzik;', 'mechanizm zgrzyta i wyrzuca metalowy krążek z powrotem do środka.']);
    expect(voicedParts('Kilon uderza barkiem w ciężkie, metalowe drzwi prowadzące do korytarza za kasynem.')).toHaveLength(1);
    expect(voicedParts('Yun nerwowo zerka na pulsujący czerwono terminal, a jego palce szybko bębnią o obudowę portu.')).toEqual(['Yun nerwowo zerka na pulsujący czerwono terminal,', 'a jego palce szybko bębnią o obudowę portu.']);
    expect(voicedParts('Gęsta zupa rybna z kubka uderza w metalową obudowę robota i spływa po jego szarych płytach, nie wywołując żadnej reakcji.')[1]).toBe('nie wywołując żadnej reakcji.');
    // Short lines, a comma too early or too late, and a comma inside a quote stay whole.
    expect(voicedParts('Kilon podłącza czytnik do portu i wprowadza skrypt włamania.')).toHaveLength(1);
    expect(voicedParts('Tak, Kilon podłącza czytnik do portu i wprowadza skrypt włamania do starego terminalu kasyna.')).toHaveLength(1);
    expect(voicedParts('Kilon podłącza czytnik do portu i wprowadza skrypt włamania do starego terminalu, bez słowa.')).toHaveLength(1);
    expect(voicedParts('Na ścianie ktoś wydrapał „Nie ufaj nikomu, nawet sobie” i podpisał to krzywą gwiazdą nad drzwiami.')).toHaveLength(1);
    expect(voicedParts('Na ścianie ktoś wydrapał „Nie ufaj nikomu” i podpisał się krzywo, choć litery dawno wyblakły od wilgoci.')).toEqual(['Na ścianie ktoś wydrapał „Nie ufaj nikomu” i podpisał się krzywo,', 'choć litery dawno wyblakły od wilgoci.']);
  });

  it('puts a line voiced in two parts back together', () => {
    const rows = [
      { turnId: 'a', speaker: 'narrator', text: 'Bożena poprawia kołnierz koszuli Kilona,' },
      { turnId: 'a', speaker: 'narrator', text: 'upewniając się, że krata dobrze wygląda.' },
      { turnId: 'a', speaker: 'mira', text: 'Ładnie,' },
      { turnId: 'b', speaker: 'mira', text: 'Co dalej?' },
    ];
    expect(joinVoiced(rows).map((r) => r.text)).toEqual(['Bożena poprawia kołnierz koszuli Kilona, upewniając się, że krata dobrze wygląda.', 'Ładnie,', 'Co dalej?']);
  });

  it('spots a new goal that only cuts the open ones differently', () => {
    const open = ['Odzyskaj nośnik danych i opuść statek przed przybyciem jednostki Gardane.', 'Zabezpieczyć dane z terminala, zanim przyjdzie patrol z blokadą fizyczną'];
    expect(restatesOpen('Pobrać nośnik danych z terminala', open)).toBe(true);
    expect(restatesOpen('Porozmawiać z Yunem o patrolu Gardane i kwarantannie', open)).toBe(false);
    expect(restatesOpen('Uciec z nośnikiem', open)).toBe(false);
  });
});

describe('errandOfNow', () => {
  it('tells the errand the player is doing now from a goal', () => {
    expect(errandOfNow('Kupić kawę dla Dess i dowiedzieć się, kto jeździł windą', 'Kupuję dwie kawy, jedną dla Dess, i pytam kucharza, kto dziś jeździł windą.')).toBe(true);
    // A goal the player only names, or one that is no errand, stays.
    expect(errandOfNow('Kupić bilet na Arkę', 'Pytam kucharza o windę.')).toBe(false);
    expect(errandOfNow('Dostać się do zaplombowanej kapsuły 31-17', 'Idę pod kapsułę 31-17.')).toBe(false);
    expect(errandOfNow('Odnieść Jorunn zgubiony klucz', 'Biorę klucz Jorunn.')).toBe(false);
  });
});

describe('sameAim', () => {
  it('takes a goal made more exact for the same goal, and one about something else for another', () => {
    expect(sameAim('Dostarcz jednostkę priorytetową do magazynu Vellum przy nabrzeżu 4 przed 20:30', 'Dostarczyć jednostkę priorytetową do doków przy nabrzeżu 4')).toBe(true);
    expect(sameAim('Odnajdź Kwita w Mule', 'Dostarczyć jednostkę priorytetową do doków przy nabrzeżu 4')).toBe(false);
  });
});

describe('takesUp (16.12.2026: the women\'s twenty thousand and the men\'s job became the hero\'s goals)', () => {
  it('does not make a goal of what the player only asked about or turned down', () => {
    expect(takesUp('Zdobądź 20 000 kredytów na ochronę w Mule i bilet transportowy', 'Pytam się, czy mają jakiś plan, jak chcąc zdobyć pieniądze i ile im jest potrzeba, żeby uciec z tego miasta')).toBe(false);
    expect(takesUp('Pomóc mężczyznom w przejęciu kontenera K-9924', 'W sumie mam pomysł, podchodzę do tych kłócących się mężczyzn i pytam, o co chodzi, jaki mają problem.')).toBe(false);
    expect(takesUp('Pomóc mężczyznom w przejęciu kontenera K-9924', 'Mogę wam je oczywiście sprzedać, ale nie będę z wami szedł na ten kontener.')).toBe(false);
    expect(takesUp('Pomóc mężczyznom w przejęciu kontenera K-9924', 'Dobra, pomogę wam, ale nie biorę udziału w strzelaninie.')).toBe(false);
  });
  it('takes a goal the player says yes to or means to do', () => {
    expect(takesUp('Pomóc mężczyznom w przejęciu kontenera K-9924', 'Dobra, pomogę wam z tym kontenerem.')).toBe(true);
    expect(takesUp('Zdobądź 20 000 kredytów na ochronę w Mule', 'Umowa, załatwię wam tę kasę.')).toBe(true);
    expect(takesUp('Dostarczyć jednostkę priorytetową do doków przy nabrzeżu 4', 'Muszę dostarczyć tę jednostkę do doków.')).toBe(true);
  });
});

describe('favours, refusals and the narrator\'s task (16.12.2026)', () => {
  it('tells a favour from the heroes\' own aim', () => {
    expect(favourGoal('Pomóc mężczyznom w przejęciu kontenera K-9924')).toBe(true);
    expect(favourGoal('Pomóc Ines i Mayie zdobyć środki na ochronę w Mule')).toBe(true);
    expect(favourGoal('Zdobyć lek dla Mirki')).toBe(true);
    expect(favourGoal('Dowiedzieć się, kto gasi okna we wsi')).toBe(false);
    expect(favourGoal('Odnieść Mirze zgubiony kubek')).toBe(false);
  });
  it('hears a refusal and the narrator handing over the next task', () => {
    expect(turnsDown('Mogę wam je sprzedać, ale nie będę z wami szedł.')).toBe(true);
    expect(turnsDown('Pytam, o co chodzi.')).toBe(false);
    expect(heroTask('Głównym zadaniem jest teraz zanieść kamień do kapliczki')).toBe(true);
    expect(heroTask('Potrzebujemy przynajmniej dwudziestu tysięcy kredytów dla bezpieczeństwa.')).toBe(false);
  });
});
