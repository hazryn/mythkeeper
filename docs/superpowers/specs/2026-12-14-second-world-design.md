# Drugi świat: Kalvera (neonowy noir)

## Po co

Mythkeeper miał jeden świat (Eryndor, mroczna baśń) i prompty, które po cichu zakładały fantasy: magię Echa, srebrne korony, mikstury, karczmy i imiona „jak z fantasy”. Drugi świat, w zupełnie innym gatunku, sprawdza, że świat, zasady i oprawa naprawdę są treścią, a nie kodem.

## Koncepcja

Kalvera, rok 2091: portowe megamiasto zatopione do połowy, trzymane przy życiu przez starą Tamę. Po Wielkim Przypływie miasto zbankrutowało i Aktem Powierniczym oddało się w zarząd pięciu korporacjom (Halvard, Vellum, Gardane, Orrery, Mavik). Trzy poziomy: Korona nad smogiem, Pierścień kolejek i bazarów, Muł w wodzie. Wszczepy są na abonament: kto nie płaci, temu windykator odbiera rękę albo oko. Motto: „Miasto nie jest złe. Miasto jest zadłużone.”

Ton jak w Eryndorze (groza świata, czarny humor ludzi), tylko w neonie i deszczu. Wszystko jest oryginalne: nazwy, stronnictwa, gangi, korporacje, mapa i postacie. Świadomie bez słownictwa i realiów znanych marek cyberpunkowych.

Przygoda startowa „Abonament po śmierci” (jeden wieczór, Ul 14): zmarła lokatorka trzydziestego pierwszego piętra wciąż odpowiada przez domofon, bo jej świadomość ktoś trzyma na abonamencie. Trzy rozdziały, sześć postaci, sześć miejsc (korytarz, kapsuła, bar, klatka schodowa, maszynownia windy, ukryta chłodnia).

## Zasady (d20 Kalvera)

Ten sam silnik d20 (cechy, umiejętności, testy, pancerz, pula napięcia, księga zaklęć), inna fikcja, bez nowych mechanik:

- Zręczność to Refleks, Wiedza tajemna to Systemy, Przetrwanie to Ulica, nowa umiejętność Pilotaż.
- Magia to programy i wszczepy: sześć pakietów (Włam, Zakłócenie, Ciało, Maska, Łata, Rój), około 55 programów w trzech stopniach (skrypt, program, protokół). Pakiety bojowe są oznaczone w danych flagą `offensive`.
- Napięcie Echa to Przegrzanie; cena przegrzania to krew z nosa, migotanie wszczepu albo ślad w Warstwie.
- Srebrne korony to kredyty (kr), mikstury to medpaki i stimy (10 środków), ceny dopasowane do miasta.
- Osiem ścieżek (najemnik, nurek, szwacz, łowca nagród, pośrednik, widmo, reporter, technik) i pięć ludów (kalveranin, mułowiec, koronny, seryjny, przebudowany).

## Jak wiedza o świecie trafia do MG

Tak samo jak w Eryndorze, bez zmian w kodzie: wiki z `lore/**.md` (68 stron) czyta `gmWiki`. Zawsze dostaje strony o identyfikatorach równych miejscu kampanii na mapie, jego krainie i ludom bohaterów, dlatego identyfikatory miejsc i krain na mapie oraz ludów w zasadach są zarazem identyfikatorami stron wiki (test w `content.test.ts` to pilnuje). Do tego strony nazwane w ostatnich wypowiedziach. Katalogi pakietów (`ksiega-<pakiet>`) i strona `srodki` powstają z zasad, jak księgi szkół i `eliksiry` w Eryndorze.

## Zmiany we wspólnym kodzie i dlaczego

Zasada: wszystko, co było fantasy na sztywno, przeszło do treści świata albo zasad, a Eryndor dostał w treści dokładnie swoje dotychczasowe brzmienie. Strony wiki z zasad Eryndoru są bajt w bajt takie same jak przed zmianą (sprawdzone porównaniem z silnikiem sprzed zmian).

1. **Słowa zasad (`terms` w `ruleset.yaml`, `rulesetTermsSchema`)**: waluta i jej formy, sakiewka, nazwa magii, napięcia, czaru, szkoły, stopni, mikstury, eliksiru, opis cen, tytuły ksiąg i strony eliksirów. Używają ich prompty interpretera i skryby, opisy mechaniki dla MG, strony wiki z zasad i ekran telefonu. Polskie formy (dopełniacz, narzędnik, miejscownik) są osobnymi polami, bo z jednej formy nie da się ich bezpiecznie odmienić.
2. **Pisanie MG dla świata (`gm` w `world.yaml`, `worldGmSchema`)**: brzmienie imion (dla MG i dla pisarza przygód), ton, gatunek, z czego bierze się ukryta prawda, przykłady miejsc, temat portretu bohatera, styl ikon przedmiotów i dodatkowe reguły MG. `GM_RULES` stało się funkcją `gmRules(world)`: wspólne zasady plus linia o imionach i reguły świata.
3. **Pakiety bojowe**: flaga `offensive` przy szkole; bez niej działa dawna lista `OFFENSIVE_SCHOOLS`, więc Eryndor nic nie zmienia.
4. **Mikstury startowe**: archetyp może podać `potions` wprost (Kalvera); bez tego silnik dalej liczy „2 mikstury lecznicze” z ekwipunku.
5. **Dźwięki na słowa narratora**: ścieżka w `audio.yaml` z `cue: true` może mieć własne `words` (alternatywy fragmentów wyrażeń, wszystkie w jednym zdaniu) i `not`. Gdy żadna ścieżka świata nie ma `words`, działa wbudowana polska lista (Eryndor bez zmian). Gdy ma, świat słyszy swoje dźwięki w kolejności z pliku, a ścieżka bez `words` dostaje wbudowane wzorce swojego identyfikatora. Plik czyta silnik (`loadAudioPack`), API trzyma reguły w pamięci per świat.
6. **Wybór świata**: `GET /api/content/worlds` (nazwa, tytuł, jedna linijka, okładka, liczba opowieści). Na stronie głównej przełącznik `<WorldsSwitch>`; półka z przygodami, tło, link do wiki i „Nowa przygoda” biorą wybrany świat. Rozpoczęte kampanie zostają w swoim świecie (świat wynika z pakietu kampanii, jak dotąd).
7. **Wygląd**: `html[data-world='kalvera']` w `main.css` nadpisuje te same tokeny kolorów (asfalt i petrol, magenta neonu, cyjan programów, limonka, sodowa czerwień) i kilka klas komponentów; nagłówki w Alegreya Sans, etykiety pismem maszynowym. Bez nowych fontów i zależności. `enterWorld()` ustawia atrybut na stole, telefonie, w kronice i wiki.
8. **Stan kampanii**: `worldName`, `worldTitle` i `terms` (podzbiór słów dla ekranów). Lobby, zakładka mapy, karta bohatera, walka i czary na telefonie mówią słowami świata.

Bez zmian w bazie danych i bez migracji.

## Oprawa

- Obrazy: Z-Image Turbo na ComfyUI laptopa (okładka, mapa świata, mapa przygody, miejsca, portrety, bestiariusz, ścieżki, wiki). Styl świata w `artStyle`.
- Muzyka i dźwięki: wszystko lokalnie na CPU (Strudel i synteza numpy), skrypty w `content/worlds/kalvera/audio`. Prompty Stable Audio 3 do lepszych wersji dźwięków czekają w `sa3_cues.py`, aż model trafi na laptopa.
- Narrator: istniejący głos Piper `pl_PL-gosia-medium`, przy klonach głos z biblioteki otwartych korpusów `lib-k01-mls`.

## Poza zakresem

- Własne fonty dla Kalvery (wymagałyby nowej zależności).
- Przykłady w promptach pisarza przygód („Karczmarka”, „Zamieć w Dun Morvah”) zostały wspólne; ton, imiona i miejsca już są ze świata.
