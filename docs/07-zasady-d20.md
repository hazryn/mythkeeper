# Zasady gry: d20 Mythkeeper v0

## Kontekst

Własny, prosty system d20 dla Mythkeepera (decyzja z rozmowy z ChatGPT: nie kopiujemy D&D 5e). Projektowany dla dwojga początkujących, którzy nie czytają podręcznika: wszystko liczy silnik, a gracze słyszą tylko „rzucę kością i dodam Twoją premię”. Ten dokument jest specyfikacją pakietu `content/rulesets/d20-mythkeeper` i modułu `packages/engine`.

Zasady projektowe:

1. **Małe liczby.** Cechy to od razu modyfikatory (od -1 do +3 na starcie), bez tabel przeliczeń.
2. **Porażka posuwa historię.** Zamiast „nic się nie dzieje” jest „sukces za cenę” albo komplikacja.
3. **Współpraca nagradzana.** Pomoc drugiego gracza daje przewagę.
4. **Śmierć tylko za zgodą.** Domyślnie bohater na 0 HP jest „na krawędzi”, a nie martwy.
5. **Liczy silnik, opowiada AI.** Model nigdy nie wymyśla wyników.

## Cechy

| Cecha | Klucz | Do czego |
|-------|-------|----------|
| **Siła** | `str` | Walka wręcz, dźwiganie, wyważanie, zastraszanie |
| **Zręczność** | `agi` | Strzelanie, uniki, skradanie, zręczne dłonie, obrona |
| **Wytrzymałość** | `end` | Zdrowie, odporność na trucizny, zimno, zmęczenie |
| **Rozum** | `wit` | Wiedza, magia Echa, medycyna, zagadki |
| **Czujność** | `per` | Spostrzegawczość, przenikliwość, przetrwanie, intuicja |
| **Charyzma** | `cha` | Perswazja, oszustwo, występy, przywództwo |

Start: wszystkie cechy 0, potem archetyp (+2 i +1), lud (+1), „mocna strona” wybrana w rozmowie (+1). Maksimum na 1. poziomie: +3.

## Umiejętności

| Umiejętność | Klucz | Cecha |
|-------------|-------|-------|
| Atletyka | `athletics` | Siła |
| Zastraszanie | `intimidation` | Siła |
| Akrobatyka | `acrobatics` | Zręczność |
| Skradanie | `stealth` | Zręczność |
| Zręczne dłonie | `sleight` | Zręczność |
| Wiedza | `lore` | Rozum |
| Wiedza tajemna | `arcana` | Rozum |
| Medycyna | `medicine` | Rozum |
| Spostrzegawczość | `perception` | Czujność |
| Przenikliwość | `insight` | Czujność |
| Przetrwanie | `survival` | Czujność |
| Perswazja | `persuasion` | Charyzma |
| Oszustwo | `deception` | Charyzma |
| Występy | `performance` | Charyzma |

Umiejętność wyszkolona daje **+2**. Premia do testu = cecha + (2, jeśli wyszkolona).

## Test

**k20 + premia ≥ trudność (ST)**

| ST | Opis | Przykład |
|----|------|----------|
| 5 | Łatwy | Przekonać pijanego chłopa, żeby postawił kolejkę |
| 10 | Średni | Przekupić nerwową gospodynię |
| 15 | Trudny | Zastraszyć weterana Edrika |
| 20 | Bardzo trudny | Okłamać Bezimiennego |

Wyniki:

| Wynik | Warunek | Skutek |
|-------|---------|--------|
| **Krytyczny sukces** | naturalne 20 | Sukces z dodatkową korzyścią |
| **Pełny sukces** | wynik ≥ ST + 5 | Sukces i coś więcej (informacja, szybciej, ciszej) |
| **Sukces** | wynik ≥ ST | Udało się |
| **Sukces za cenę** | wynik = ST - 1 albo ST - 2 | Udało się, ale z kosztem (hałas, rana, dług, podejrzenie) |
| **Porażka** | wynik < ST - 2 | Nie udało się, sytuacja się komplikuje |
| **Krytyczna porażka** | naturalne 1 | Porażka z puentą, którą NPC zapamiętają |

**Przewaga**: rzut 2k20, liczy się wyższy (pomoc drugiego gracza, dobre przygotowanie, zdolność). **Utrudnienie**: 2k20, liczy się niższy (ciemność, rana, pośpiech). Przewaga i utrudnienie się znoszą.

Kiedy test: tylko gdy wynik jest niepewny i coś od niego zależy. Rozmowa, oglądanie oczywistych rzeczy, chodzenie po karczmie nie wymagają rzutu.

## Zdrowie, obrona, odpoczynek

* **HP** = 8 + 2 × Wytrzymałość + premia archetypu. Na każdym poziomie +4 + Wytrzymałość.
* **Obrona** = 10 + Zręczność + zbroja (lekka +1, średnia +2 i Zręczność liczona najwyżej do +2, ciężka +3 bez Zręczności) + tarcza (+1).
* **Na krawędzi** (0 HP): bohater pada, nie może działać. Drugi gracz albo NPC może go podnieść (test Medycyny ST 10 albo mikstura). Gdy obaj bohaterowie są na krawędzi, scena kończy się porażką fabularną (niewola, rana na stałe, strata), a nie śmiercią. Kampania może włączyć tryb „śmiertelny” w sesji zero.
* **Krótki odpoczynek** (godzina): raz leczy k6 + Wytrzymałość, zdejmuje 1 punkt Napięcia Echa.
* **Długi odpoczynek** (noc w bezpiecznym miejscu): pełne HP, Napięcie do zera, odnowienie zdolności.

## Walka

Walka jest uproszczona i opowiadana, ale liczona uczciwie.

1. **Inicjatywa drużynowa**: najpierw działają bohaterowie (w dowolnej kolejności, ustalają między sobą), potem przeciwnicy. Jeśli bohaterowie zostali zaskoczeni, odwrotnie.
2. **Tura**: ruch i jedna akcja (atak, czar, użycie przedmiotu, test, pomoc).
3. **Atak**: k20 + Siła (wręcz) albo Zręczność (dystans i bronie finezyjne) + 2 za broń archetypu, przeciw Obronie celu. Naturalne 20 to podwójne kości obrażeń.
4. **Obrażenia**: kość broni + Siła (wręcz). Sztylet k4, krótki miecz, łuk, kostur k6, miecz, topór, kusza k8, broń dwuręczna k10.
5. **Przeciwnicy** mają prosty blok: HP, Obrona, atak, obrażenia, cel (np. „chroni gniazdo”, „ucieka przy połowie HP”), słabość i sposób uniknięcia walki.
6. **Wyjście z walki**: każdą walkę da się zakończyć inaczej niż śmiercią (ucieczka, negocjacje, odstraszenie, poddanie się). MG o tym przypomina początkującym.

Balans dla dwojga: przeciwników mniej niż w klasycznym RPG (zwykle 1–3), żadna pojedyncza porażka nie kończy walki, pomocniczy NPC, jeśli sytuacja tego wymaga.

## Gdy ktoś traci cierpliwość

Postać, którą bohater obraża, wyśmiewa, okrada na jej oczach albo której się jawnie sprzeciwia, najpierw ostrzega, a przy drugiej zaczepce działa. Przyłapana kradzież albo cios działają od razu. Silnik liczy zaczepki z ostatnich 12 tur, model wybiera reakcję pasującą do postaci, a kości rozstrzygają:

- **Odepchnięcie** i **wyrzucenie za drzwi:** test Atletyki. Trudność zależy od siły postaci: słaba 10, zwykła 15, silna 18. Udany: bohater zostaje tam, gdzie był. Nieudany: ląduje na podłodze albo na zewnątrz i obija się (k4, nigdy do zera).
- **Walka:** postać rzuca się z pięściami i dostaje własne statystyki. Dzieje się to, gdy bohater sam uderzył, nie dał się wyrzucić albo wraca po więcej. Pokonana leży ogłuszona, nie martwa.
- **Wyjście:** ktoś słaby albo tchórzliwy po prostu wychodzi.

Wyjście z miejsca w trakcie walki to ucieczka, z testem.

## Magia Echa

* Magię rzucają postacie, które znają szkołę (Tkacz Echa zna 2 szkoły na start, Uzdrowiciel zna Korzeń, inni mogą nauczyć się szkoły w trakcie kampanii).
* **Proste zaczarowanie** (iskra, odczyt emocji z przedmiotu, uspokojenie zwierzęcia): bez testu, bez kosztu.
* **Zaklęcie**: test Wiedzy tajemnej, ST zależny od siły efektu (10, 15, 20). Sukces daje efekt, a do puli **Napięcia Echa** dochodzi 1 (zaklęcie średnie) albo 2 (silne).
* **Napięcie Echa** (pula od 0 do 5 + Rozum): im wyższe, tym bliżej ceny. Przy przekroczeniu połowy MG może dodać drobny skutek (zmęczenie, szept, zgaśnięcie świecy). Przy przekroczeniu maksimum: **cena magii** (luka w pamięci, przyciągnięte Echo, anomalia). Cena jest fabularna i ciekawa, nigdy nie odbiera postaci możliwości gry.
* Szkoły: Żar, Szept, Korzeń, Próg, Nić, Popiół (opis w „Świat: Kroniki Eryndoru”).

## Archetypy

| Archetyp | Cechy | Wyszkolone | Ekwipunek startowy | Zdolność | HP |
|----------|-------|------------|--------------------|----------|----|
| **Strażnik** | Siła +2, Wytrzymałość +1 | Atletyka, Zastraszanie, Spostrzegawczość | Miecz (k8), tarcza, średnia zbroja | **Osłona**: raz na scenę przyjmuje atak wymierzony w towarzysza | +4 |
| **Wędrowiec** | Zręczność +2, Czujność +1 | Przetrwanie, Skradanie, Spostrzegawczość | Łuk (k6), sztylet, lekka zbroja, lina | **Tropiciel**: przewaga na tropienie i orientację w terenie | +2 |
| **Uczony** | Rozum +2, Czujność +1 | Wiedza, Medycyna, Wiedza tajemna | Kostur (k6), notatnik, lupa | **Przypis**: raz na sesję MG musi zdradzić prawdziwą informację o lore związaną ze sceną | +0 |
| **Tkacz Echa** | Rozum +2, Charyzma +1 | Wiedza tajemna, Przenikliwość, Wiedza | Kostur (k6), fokus Echa | **Dwie szkoły magii** i **Odczyt Echa**: raz na scenę dowiaduje się, co silnego wydarzyło się w tym miejscu | +0 |
| **Wędrowny Uzdrowiciel** | Czujność +2, Wytrzymałość +1 | Medycyna, Przenikliwość, Perswazja | Sierp (k6), torba ziół, 2 mikstury | **Ręce uzdrowiciela**: 3 razy na dzień leczy k6 + Czujność, zna szkołę Korzeń | +2 |
| **Łowca** | Zręczność +2, Siła +1 | Przetrwanie, Atletyka, Spostrzegawczość | Kusza (k8), nóż (k4), pułapka | **Znam ten gatunek**: po udanym teście Wiedzy o potworze ma przewagę w walce z nim | +2 |
| **Dyplomata** | Charyzma +2, Rozum +1 | Perswazja, Oszustwo, Przenikliwość | Rapier (k6, finezyjny), dobre ubranie, list polecający | **Język lepszy niż miecz**: raz na scenę zamienia porażkę w teście społecznym w sukces za cenę | +0 |
| **Cień** | Zręczność +2, Charyzma +1 | Skradanie, Zręczne dłonie, Oszustwo | 2 sztylety (k4, finezyjne), lekka zbroja, wytrychy | **Cios z cienia**: +k6 obrażeń, gdy atakuje z ukrycia albo z przewagą | +0 |

Archetyp nie zamyka drogi: wojownik może znać proste zaczarowania, a uczony umie się bronić.

## Ludy

| Lud | Cecha | Cecha ludu |
|-----|-------|------------|
| **Człowiek** | +1 do dowolnej | Jedna dodatkowa wyszkolona umiejętność |
| **Aeliri** | Rozum +1 | Przewaga na testy pamięci i historii, pierwsza luka w pamięci z ceny magii jest ignorowana |
| **Durn** | Wytrzymałość +1 | +2 HP, przewaga w ocenie przedmiotów, kamienia i metalu |
| **Veyr** | Czujność +1 | Wyczuwa Echa w pobliżu, raz na sesję słyszy cudze wspomnienie. NPC bywają nieufni |
| **Sylvar** | Zręczność +1 | Przewaga na Przetrwanie w lesie, proste porozumienie ze zwierzętami |

## Rozwój

* Punkty doświadczenia za kamienie milowe fabuły (odkrycie, rozwiązanie konfliktu, ważna decyzja), a nie za zabijanie.
* 5 poziomów w pierwszej kampanii. Każdy poziom: HP, co drugi poziom +1 do cechy (maksimum +4), na 3. i 5. poziomie nowa zdolność archetypu albo nowa szkoła magii.
* Bohaterowie przechodzą do kolejnych kampanii z poziomem, ekwipunkiem i historią.

## Przykład w praktyce

> Lira: „Kładę na ladzie trzy srebrniki i mówię, że reszta będzie, jak powie prawdę.” Silnik: Perswazja (Charyzma +2, wyszkolona +2 = +4), ST 10 (Mira jest chciwa, ale się boi). Pomoc Arena („Ja też dorzucę”) daje przewagę. Rzut 2k20: 7 i 14, liczy się 14. Wynik 18 ≥ 15 = pełny sukces. MG: „To będzie test perswazji. Aren Ci pomaga, więc rzucam dwiema kośćmi i biorę lepszy wynik… 18! Mira zgarnia monety szybciej, niż zdążyłaś mrugnąć…”

## Data

Ostatnia aktualizacja: 2026-12-19
