# Księgowy: skutki tury z dowodami

## Po co

Po każdej turze jeden skryba wypełnia JSON z 25 polami (dziennik, relacje, cele, ruch, pieniądze, przedmioty, podpowiedzi, obrazki i inne): ok. 6 tys. tokenów wejścia, 400 wyjścia, 15–20 s. Skutki, które zmieniają stan gry, giną w tym tłumie. W grze testowej 15.12.2026 zawiodło po kolei: zaliczka 50 kr nie doszła, wypłata 200 kr nie doszła, cel „wejść do kapsuły” nie zamknął się, Kasimir i dziewczyna z kapsuły dołączyli do drużyny, choć nikt ich nie zabrał. Każdy z tych błędów łatałem heurystyką w kodzie (`consents`, `claimsPay`, `claimsDone`, `aboutGoal`, `comesAlong`), a każda heurystyka to kolejne wyjątki.

Gracz ma mieć pewność, że to, co padło w opowieści, zostało zapisane, a to, co nie padło, nie zostało.

## Cel

- Osobne, krótkie wywołanie modelu, **księgowy**, wypisuje tylko skutki, które zmieniają stan gry: pieniądze, przedmioty, środki (eliksiry, medpaki), osiągnięte cele, dołączenie i odejście towarzyszy.
- Każdy wpis ma **dowód**: dosłowny cytat z tej tury. Kod sprawdza dowód i bez niego nic nie zmienia.
- Kod, a nie model, decyduje o zasadach: zgoda gracza na wydatek, kwota w cytacie, cel istnieje i jest otwarty, postać jest obecna.
- Księgowy rusza zaraz po napisaniu narracji, zanim lektor skończy czytać; reszta skryby idzie po nim.

## Poza zakresem

- Imiona: rozpoznaje je kod z tekstu (`heardNames`, `introductions`), deterministycznie; zostają bez zmian.
- Głosy postaci (parser narracji), ruch między miejscami, kto jest w scenie, walka, dziennik, relacje, podpowiedzi, obrazy, reputacja, dni: zostają w skrybie.
- Strukturalna narracja (JSON zamiast linii z etykietami): osobny temat na później.

## Czego nie wolno zepsuć

- Księgowy nie może wydłużyć czasu do pierwszego głosu: rusza po narracji (`onText`), a narracja nie czeka na niego.
- Bez dowodu żadnej zmiany: lepiej pominąć wpłatę i zalogować to, niż dopisać pieniądze, których w opowieści nie było.
- Gracz nigdy nie traci pieniędzy ani rzeczy bez własnej zgody wypowiedzianej przy stole (wyjątek: rzecz zużyta, zgubiona, zniszczona, wyraźnie pokazana w narracji).

## Podejścia (rozważone)

1. **Osobny księgowy z dowodami** (wybrane przez Przemka): małe ścisłe wywołanie, cytaty sprawdzane w kodzie, reszta skryby bez tych pól. Koszt: jedno dodatkowe, ale krótkie wywołanie.
2. Znaczniki w narracji (`[ZAPŁATA 50 → Kilon]`) czytane przez kod: brak dodatkowego wywołania, ale model 12B zapomina znaczników albo rozdaje za hojnie, a znaczniki trzeba wycinać z głosu.
3. Dowody dopisane do obecnego skryby: najtańsze, ale zostaje przeładowany prompt, który dziś zawodzi.

## Projekt

### Schemat (engine, `protocol.ts`)

```ts
ledgerSchema = {
  coins:     [{ seat: '1'|'2', delta: int (-1000..1000, ≠0), evidence: string, consent: string|null }] max 3
  items:     [{ seat, name, count: 1..50, gone: bool, evidence, consent: string|null }] max 3
  elixirs:   [{ seat, id, count: -5..5 (≠0), evidence, consent: string|null }] max 3
  goalsDone: [{ id: int, evidence }] max 3
  companions:[{ npc: id, join: bool, evidence }] max 2
}
```

`evidence` to dosłowny fragment tej tury pokazujący, że to się stało (narracja albo słowa gracza). `consent` to dosłowny fragment słów gracza, w którym zgadza się na wydatek albo wymianę; null, gdy niepotrzebny.

### Prompt

Krótki, osobny (`ledgerMessages`):

- system z regułami i przykładami: płacę albo kupuję oznacza wpis z ujemnym `delta` i `consent`; zaliczka i wypłata oznaczają dodatnie `delta`; obietnica zapłaty i podana cena to nie wpis;
- stan: sakiewki i ekwipunek bohaterów, lista środków z cenami, otwarte cele z numerami (cel rozdziału też, z numerem 0), obecni z identyfikatorami, obecni towarzysze;
- ta tura: słowa gracza i narracja.

Szacunek: 1,5–2,5 tys. tokenów wejścia, ok. 100 wyjścia.

### Weryfikacja (engine, czysta funkcja `verifyLedger`)

Wejście: wpisy, tekst tury rozbity na słowa gracza i linie GM, stan (sakiewki, ekwipunek, cele, obecni, towarzysze). Wyjście: przyjęte wpisy i odrzucone z powodem (do logu).

- **Cytat:** `evidence` i `consent` muszą występować w turze po normalizacji (wielkość liter, białe znaki, cudzysłowy, myślniki, końcowa interpunkcja). Cytat z wielokropkiem („…”, „...”) dzieli się na kawałki; każdy kawałek co najmniej 8-znakowy musi występować w turze, w tej kolejności.
- **Pieniądze:** kwota musi być w `evidence` cyframi albo słownie (`polishNumber`, w tym odmiany „pięćdziesiąt”, „dwieście”). Ujemne `delta` wymaga `consent` ze słów gracza. Dodatnie `delta` bez nic w zamian nie wymaga zgody. Wydatek ponad stan sakiewki jest odrzucany.
- **Przedmioty i środki:** zysk przy jednoczesnym wydatku (wymiana) wymaga `consent`; utrata (`gone`) bez zgody tylko, gdy `evidence` pochodzi z narracji. Przedmiot-pieniądz (`isMoney`) zamieniany jest na monety, jak dziś.
- **Cele:** `id` otwartego celu. Cel 0 (rozdziału) nie jest tu zamykany, bo zamyka się z rozdziałem. `evidence` musi pochodzić z narracji (sama deklaracja gracza „zrobione” nie wystarczy). Wpis przechodzi jeszcze przez obecne drugie spojrzenie (`confirmed`), ale tylko ten jeden cel, bez heurystycznego „dotknięcia”.
- **Towarzysze:** `npc` musi być obecny (przy dołączeniu) albo być towarzyszem (przy odejściu), limit `MAX_COMPANIONS`.

### Przepływ w turze

`onText` (narracja napisana) → księgowy → `verifyLedger` → `settleTrades` i zapis celów oraz towarzyszy → skryba bez pól księgowego. Skryba nadal ustala ruch i obecnych; towarzysze od księgowego są dla niego wejściem.

Heurystyki `consents`, `claimsPay`, `claimsDone`, `aboutGoal` i dodawanie towarzyszy przez `comesAlong` przestają decydować i znikają z tej ścieżki. `leftBehind` (ktoś zostaje w starym miejscu przy ruchu) zostaje w logice obecnych, bo dotyczy ruchu, nie księgowego. Pola `coins`, `items`, `elixirs`, `goalsDone` znikają ze schematu skryby.

Gdy księgowy się wysypie (po jednej ponownej próbie, jak każde `json()`), tura nie zmienia pieniędzy, rzeczy, celów ani towarzyszy, a log mówi o tym wprost. Zgodnie z zasadą: bez dowodu żadnej zmiany.

### Pomiar

Zestaw przypadków z gry testowej 15.12.2026 (`transcript_entries` kampanii e9b81989) i z istniejących testów: zaliczka 50 kr, wypłata 200 kr po prośbie, „zabieram te miski”, „wychodzę z kapsuły”, zamknięcie celu bez imion, zakup medpaka, cena bez zgody. Skrypt puszcza prawdziwą gemmę na każdy przypadek, porównuje z oczekiwanym wynikiem po weryfikacji i mierzy czas. Cel: wszystkie przypadki zgodne, księgowy poniżej 8 s.

### Testy

- engine: `verifyLedger` (cytaty, kwoty słownie, zgoda, sakiewka, cele, towarzysze);
- API game-flow: wpłata bez zgody przechodzi, wydatek bez zgody nie, cel zamknięty z dowodem, towarzysz z dowodem i bez;
- FakeLlm dostaje odpowiedź księgowego.

## Decyzje do sprawdzenia (moje)

- Imiona zostają poza księgowym (kod robi to już deterministycznie).
- Cel rozdziału nie zamyka się przez księgowego, tylko z rozdziałem.
- Przy błędzie księgowego tura nie zmienia tych rzeczy wcale (zamiast wracać do heurystyk); log to pokazuje.
- Drugie spojrzenie na cel zostaje, ale tylko dla celu wskazanego z dowodem.
