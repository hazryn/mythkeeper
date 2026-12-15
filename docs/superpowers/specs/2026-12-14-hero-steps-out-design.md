# Wyprowadzenie bohatera z opowieści

## Po co

Gracz chce grać dalej bez jednej z osób przy stole (np. sam, bez Bożowalecznej Bożeny), a potem móc ją przywrócić. Dziś nie ma na to sposobu: MG dalej opisuje nieobecnego bohatera, walka czeka na jego ruch, a TV pokazuje jego kartę.

## Cele

- Na TV przycisk „Ustawienia” w pasku obok „Kończymy na dziś”. Okno z listą graczy: „Wyprowadź z opowieści” (z potwierdzeniem w oknie aplikacji) albo „Przywróć”.
- Wyprowadzony bohater znika z kart na TV, z wiedzy MG (prompty), z walki i z kolejki tur. Telefon tego gracza pokazuje: „Twój bohater odpoczywa poza opowieścią”.
- Bohater (postać, poziom, przedmioty, srebro) zostaje nietknięty; powrót jednym kliknięciem.
- Wyjście i powrót zapisują wpis w dzienniku („Bożowaleczna Bożena odłącza się od drużyny.” / „... wraca do drużyny.”), żeby narrator to widział w historii.

## Poza zakresem

- Usuwanie miejsca przy stole albo bohatera z bazy.
- Wyprowadzanie w trakcie tworzenia bohatera (przycisk tylko dla gotowych bohaterów w fazie gry).
- Inne ustawienia w tym oknie (na razie tylko gracze).

## Podejścia

1. **Flaga na miejscu przy stole + istniejący filtr `inStory`** (wybrane). Seat dostaje `away` (bool, migracja). `inStory` zwraca false dla `away`, a tura, walka, prompty i przypomnienia już filtrują przez `inStory`. Mała zmiana, odwracalna.
2. Usunięcie miejsca (seat) z kampanii. Odrzucone: kasuje historię tej postaci w kampanii, nie da się wrócić.
3. Ukrycie tylko w UI. Odrzucone: MG i walka nadal liczyłyby bohatera.

## Jak (decyzje)

- Kolumna `seats.away boolean default false`, migracja z generatora.
- `inStory(s)` = jest postać, gotowa i nie `away`. Przejrzeć miejsca używające `l.seats` bez `inStory`, które dotyczą gry (np. pomocnik w teście, zapis ran po walce), i dodać filtr tam, gdzie chodzi o obecnych bohaterów.
- Endpoint `PUT /api/campaigns/:id/seats/:seatNo/away` z `{ away: boolean }`, przez kolejkę sesji (`session.enqueue`), z broadcastem stanu. Odmowa, gdy to ostatni obecny bohater albo trwa tura MG.
- `SeatView.away` w stanie; TV filtruje karty, okno ustawień na TV; telefon pokazuje ekran odpoczynku.
- W trakcie walki: wyprowadzony bohater wypada z listy stojących (`standing`), więc runda nie czeka na niego.

## Dla wykonawcy

Wygląd okna ustawień zgodny z istniejącymi modalami (`CommonConfirm`, styl `btn`), teksty UI po polsku.
