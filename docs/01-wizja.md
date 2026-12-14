# Wizja i założenia

## Kontekst

Mythkeeper (nazwa robocza) to aplikacja do grania w papierowe RPG (TTRPG), w której lokalny model AI jest Mistrzem Gry. Pomysł powstał 2026-12-12 w rozmowie z ChatGPT. Ten dokument zbiera wizję i ustalenia z tej rozmowy.

Główny cel: **para graczy ma usiąść pierwszy raz do RPG, stworzyć postacie i przeżyć wspólną przygodę bez czytania podręczników.** Żadne z nich wcześniej nie grało w TTRPG. To aplikacja ma nauczyć grać, a nie gracze mają uczyć się obsługi aplikacji.

## Jak to ma wyglądać przy stole

* Gracie razem w jednym pokoju. Główny ekran (monitor albo telewizor) to wspólny stół: ilustracja sceny, napisy narracji, portrety, mapa.
* Każde z Was ma telefon jako kartę postaci (PWA): statystyki, ekwipunek, dziennik, relacje i mikrofon.
* Mówicie normalnie, bez przycisku push-to-talk. Telefon na stole stale nasłuchuje.
* Mistrz Gry odpowiada głosem narratora, NPC mają własne, stałe głosy.
* W tle gra dynamiczna muzyka i ambient (karczma: lutnia, gwar, kominek, kufle), ściszane, gdy mówi narrator.
* Nowe lokacje i postacie dostają ilustracje generowane lokalnie w tle. Gra nigdy na nie nie czeka.
* Wszystko działa lokalnie, bez chmury i bez abonamentu.
* Klimat: mroczna baśń z prawdziwą grozą i czarnym humorem. Śmieją się ludzie, straszy świat.

Fizycznie: telefony w podstawkach 30–50 cm od graczy, głośniki skierowane tak, żeby nie grały wprost w telefony, monitor albo TV jako Game Table, komputery po Ethernecie, telefony na Wi-Fi 5/6 GHz. Bez zakupów na start. Jeśli telefony będą łapać za dużo drugiej osoby, następny zakup to dwa kierunkowe mikrofony USB.

## Zasady projektu

1. **Aplikacja jest właścicielem świata i mechaniki, AI jest narratorem.** Model nie decyduje, czy trafiłeś, ile masz HP ani czy dostałeś miecz. AI proponuje akcję, silnik gry ją waliduje, rzuca kośćmi i zapisuje skutki, a AI opisuje wynik.
2. **Dla początkujących.** Kreator postaci to rozmowa („Kim chcesz być?”), a statystyki powstają w tle. Zasady poznaje się w trakcie gry („To będzie test perswazji, rzucę k20 i dodam Twoją premię”). Zawsze można zapytać: „Co mogę teraz zrobić?”. Bez karania za nieznajomość zasad.
3. **Przygoda dla dwojga.** Więcej rozwiązań bez walki, przeciwnicy zbalansowani pod 2 postacie, osobiste wątki obojga bohaterów, wspólne decyzje z konsekwencjami. AI może dodać pomocniczego NPC, ale nie trzeciego głównego bohatera, który zabiera decyzje.
4. **Pamięć i konsekwencje.** Karczmarz po 20 godzinach pamięta, że go oszukaliście. Fakty świata są trwałe, wspomnienia NPC mogą być niepełne lub błędne. NPC nie wie rzeczy, których nie mógł się dowiedzieć.
5. **Odporność.** Każdy moduł AI jest niezależny: padnie generator grafik, gra trwa. Zawiesi się TTS, Mistrz Gry odpowiada tekstem.
6. **Groza na serio, humor na serio.** Przed kampanią krótka „sesja zero”: suwaki grozy, makabry, czarnego humoru i przemocy oraz tematy wykluczone. MG się ich trzyma, a „stop, przewiń scenę” działa zawsze.
7. **Gotowe na kolejne kampanie.** Silnik nie zna żadnej przygody: świat, kampanie i zasady to wymienne pakiety treści. Bohaterowie i skutki decyzji przechodzą do następnych kampanii w sadze.
8. **Rozmowa przy stole to nie zawsze akcja.** Aplikacja musi odróżniać komentarz między graczami („Ale fajna ta karczma”), akcję w grze („Pytam karczmarza o zaginionych”), pytanie do MG („Mistrzu, co widzę przy drzwiach?”) i ustalenia między graczami („Poczekaj, niech ona najpierw porozmawia”). To jedna z kluczowych funkcji.

## Ustalenia z rozmowy (log decyzji)

| Temat | Decyzja |
|-------|---------|
| Dla kogo | Solo i multiplayer, w V1 2 osoby w jednym pokoju |
| Styl | Hybryda: rozmowa i wyobraźnia plus wizualia (sceny, portrety, mapy) |
| Gdzie AI | Lokalnie na PC (RTX 2080 Ti 11 GB, 128 GB DDR4) |
| Drugi komputer | Serwer 64 GB DDR5 na backend i bazę (docelowo) |
| Uruchamianie | Docker Compose, z możliwością rozdzielenia na 2 maszyny |
| Rola AI | Pełnoprawny Mistrz Gry |
| Setup | `same_room`: wspólny ekran plus telefon każdego gracza |
| Głos | `gm_voice`: narrator mówi, NPC mają własne głosy |
| Mikrofony | Telefony graczy, nasłuch ciągły (hands-free) zamiast push-to-talk |
| Rozpoznawanie gracza | Kanał (czyj telefon) plus Speaker ID jako zabezpieczenie |
| Przerywanie narratora (barge-in) | V1.1 |
| Muzyka | Dynamiczny miks gotowych warstw, nie generowana na żywo |
| Animacje postaci | Poza zakresem, wystarczą statyczne ilustracje i efekty UI |
| System zasad | Własny, prosty d20 (nie kopia D&D 5e) |
| Język | Polski |
| Świat | Autorski: Eryndor (patrz „Świat: Kroniki Eryndoru”) |
| Klimat | Przygoda, tajemnica i mrok, z prawdziwą grozą i mocnym, także czarnym humorem |
| Walka | Zrównoważona: ważna, ale rzadko jedyne rozwiązanie |

## Poza zakresem V1

* Animacje postaci i generowanie 3D.
* Zaawansowany edytor map.
* Generator całych kampanii (V1 to jedna przygotowana przygoda).
* Rozpoznawanie mówców przy jednym wspólnym mikrofonie (eksperyment później).
* Gra przez Internet (V1 tylko LAN).

## Prywatność

Profile głosowe to w praktyce dane biometryczne: zgoda graczy, widoczny wskaźnik nasłuchu, wyciszenie w każdej chwili, surowe nagrania domyślnie niezapisywane, możliwość usunięcia profilu głosu.

## Data

Ostatnia aktualizacja: 2026-12-12
