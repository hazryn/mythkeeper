# Mówienie bez przycisku

## Kontekst

Lista odbiorowa V1 ma punkt „Oboje mówimy przez telefony, bez przycisku”. Do tej pory gracz trzymał przycisk na telefonie (albo stukał, żeby zacząć i skończyć). Tryb „Bez przycisku” pozwala mówić jak przy prawdziwym stole: telefon słucha cały czas i sam wysyła każde zdanie.

Przy telefonach leżących obok telewizora są trzy pułapki, na które ten tryb musi mieć odpowiedź:

1. **Echo:** telefon słyszy głos Mistrza Gry z telewizora i wysłałby go jako słowa gracza.
2. **Przesłuch:** telefon drugiego gracza słyszy pierwszego i wysłałby to samo zdanie drugi raz, jako swojego bohatera.
3. **Fantomy:** model rozpoznawania mowy dopisuje tekst do szumu (typowe po polsku: „Napisy stworzone przez społeczność Amara.org”, „Dziękuję za uwagę”).

## Jak to działa

* **Przełącznik na telefonie:** pod przyciskiem mówienia są „Bez przycisku” i „Z przyciskiem”. Wybór zapamiętuje przeglądarka. Tryb działa w trakcie gry i słucha też wtedy, gdy gracz zagląda do karty postaci albo dziennika. Kreator postaci zostaje przy przycisku. Gdy mikrofon zgaśnie sam (inna aplikacja go zajęła), telefon wraca do przycisku i mówi o tym.
* **Ucho zamiast przycisku:** duże ucho pulsuje z głośnością. Napisy pod nim: „Słucham. Mów, co robisz”, „Słyszę cię…”, „Mistrz Gry mówi, czekam”, „Mistrz Gry słucha…”. Dotknięcie wstrzymuje słuchanie (telefon, prywatna rozmowa) i wznawia je. Pauzy gracza nie zdejmuje nic poza jego dotknięciem. Gdy przeglądarka wstrzyma dźwięk (po odświeżeniu, po rozmowie na iOS), ucho pokazuje „Dotknij, by słuchać”.
* **Wykrywanie zdań (telefon):** detektor mowy uczy się szumu pokoju (kalibracja 0,6 s, potem dostrajanie: w dół szybko, w górę przez kilka sekund). Zdanie zaczyna się 14 dB nad szumem (co najmniej -45 dBFS), a kończy po 0,9 s ciszy. Krótsze niż 0,35 s głosu (kaszel, klaśnięcie) są pomijane. Równy hałas, który trwa do limitu 15 s (wentylator, czajnik), staje się nowym poziomem szumu. Nagranie zawiera 0,5 s sprzed startu, żeby nie ucinać pierwszej sylaby.
* **Bez nagrywarki przeglądarki:** dźwięk idzie przez AudioWorklet jako surowe próbki i jest wysyłany jako WAV 16 kHz mono, czyli w formacie, którego chce Whisper. Automatyczne wzmocnienie i redukcja echa mikrofonu są wyłączone, żeby głośność z dwóch telefonów dało się porównać (redukcja echa i tak nie widzi telewizora, a na telefonach włącza przetwarzanie głosu z własnym wzmocnieniem). Głośność zdania to średnia moc całego zdania z pauzami, bez końcowej ciszy.
* **Stół mówi, telefony czekają:** telewizor zgłasza przez socket (`table.voice`), kiedy gra głos, z ogonem 0,7 s na pogłos pokoju. Serwer trzyma stan na kampanię (stół mówi, jeśli mówi którykolwiek jego ekran, bo po ponownym połączeniu stare gniazdo wisi jeszcze chwilę) i rozsyła `table.speaking` tylko przy zmianie. Telefon dostaje bieżący stan przy dołączeniu. Telefon nie słucha, gdy stół mówi albo MG myśli. To, co słyszał w chwili, gdy stół zaczął mówić, wyrzuca. Własne wysyłanie nie zatyka mikrofonu, żeby odpowiedź drugiego gracza nie przepadła.
* **Sito na serwerze (tylko dla trybu bez przycisku):**
  * fantomy Whispera i sama interpunkcja odpadają (`phantomSpeech`);
  * echo: jeśli co najmniej 60% par słów z rozpoznanego zdania (od 6 słów) występuje w liniach ostatniej tury MG, to głos stołu (`echoOf`). Pojedyncze wspólne słowa nie wystarczą, a krótkie odpowiedzi nie są sprawdzane, bo gracze naturalnie powtarzają słowa pytania („Idziecie do latarni?” „Idziemy do latarni”);
  * fantomy obejmują też „[Muzyka]”, „(śmiech)” i podobne opisy dźwięków;
  * przesłuch (`CrosstalkService`): każde nagranie jest rejestrowane od razu po przyjęciu, jeszcze przed rozpoznaniem, bo krótsza, cicha kopia rozpoznaje się szybciej. Zdanie z otwartego mikrofonu czeka 1,5 s od przyjęcia, a jeśli kopia z drugiego telefonu, która przyszła razem z nim, jest jeszcze rozpoznawana, czeka na nią (najwyżej 4 s). Z dwóch prawie identycznych zdań, które przyszły w odstępie do 1,5 s, zostaje to z przycisku, a gdy oba są z otwartego mikrofonu, głośniejsze. Te same słowa powiedziane kilka sekund później to nowe zdanie, czyli najpierw narada, potem decyzja.
* **Narada to nie akcja:** interpreter wie, że wypowiedź złapał otwarty mikrofon. Przy dwóch graczach propozycje i pytania do siebie nawzajem („może pójdziemy…?”, „co myślisz?”) traktuje jako rozmowę przy stole, a działaniem jest dopiero decyzja („idziemy do…”).

Odrzucone zdania nie pokazują graczowi błędu: przy otwartym mikrofonie to normalne. Serwer zapisuje je w logu (`hands-free seat N ignored (echo|noise|crosstalk)`).

## Sprawdzone

* Niezależny przegląd kodu znalazł 10 błędów (m.in. zdanie z przycisku wracające z drugiego telefonu jako ruch drugiego bohatera, zgubiona blokada po ponownym połączeniu TV, fałszywe echo przy odpowiedziach na pytanie MG, wyścig włączania i wyłączania mikrofonu). Wszystkie są poprawione i mają testy.
* TV i telefon razem w Chromium: telefon pokazał „Mistrz Gry myśli…”, potem od pierwszego głosu „Mistrz Gry mówi, czekam”, a słuchać zaczął dopiero, gdy TV skończyła czytać (po 44 s długiej narracji).
* Chromium z prawdziwym zdaniem podanym jako mikrofon (synteza Piper): zdanie wykryte, wysłane jako WAV, rozpoznane bez błędu i zagrane, a potem telefon czekał, aż MG skończy.
* Głos MG z telewizora (synteza ostatniej linii narracji) odrzucony jako echo mimo pomyłek rozpoznawania („boskotem” zamiast „łoskotem”).
* Różowy szum: pusty wynik, nic nie poszło do stołu.
* Tryb zapamiętany po odświeżeniu. Gdy przeglądarka wstrzyma dźwięk do pierwszego dotknięcia, ucho czeka na dotknięcie.

Ludzie jeszcze tego nie sprawdzili. Progi (-45 dBFS, 14 dB nad szumem, 0,9 s ciszy) są ustawione na rozsądne wartości i trzeba je dostroić przy pierwszej prawdziwej sesji.

## Szczegóły techniczne

* **Web:**
  * `apps/web/app/utils/speech.ts`: `SpeechSegmenter`, `frameLevel`, `encodeWav` (czysty TS, testy vitest);
  * `composables/useOpenMic.ts`: AudioWorklet, bufor sprzed startu, wstrzymanie;
  * `components/play/TalkButton.vue`: tryb ucha;
  * `composables/useSay.ts`: `sendSpeech`;
  * `pages/table/[id].vue`: `table.voice`.
* **API:**
  * `src/game/crosstalk.service.ts`;
  * `campaigns.service.ts`: `screen()`;
  * `game.gateway.ts`: przekaźnik `table.voice` → `table.speaking`, tylko od gniazda, które dołączyło jako stół; stan na kampanię, wysyłany telefonom przy dołączeniu;
  * `prompts.ts`: wskazówka o otwartym mikrofonie w wiadomości użytkownika (prompt systemowy bez zmian, więc pamięć podręczna promptu działa jak wcześniej).
* **Silnik:** `text.ts`: `echoOf`, `phantomSpeech`.
* **Testy:** web `test/speech.test.ts` (10); API `test/crosstalk.spec.ts` (6) i blok „hands-free speech” w `test/game-flow.spec.ts` (4, w tym przekaźnik głosu stołu na sztucznych gniazdach); silnik `test/text.test.ts` (6). Uruchamianie: `cd apps/web && pnpm test`.

## Jak przetestować

1. `pnpm start`, TV na `https://<IP w LAN>:5065`, telefon dołączony do kampanii.
2. Na telefonie w zakładce Akcja dotknij „Bez przycisku” i zezwól na mikrofon.
3. Powiedz zdanie i odczekaj sekundę ciszy. Ucho pokaże „Słyszę cię…”, a potem MG odpowie. W tym czasie telefon pokazuje „Mistrz Gry mówi, czekam”.
4. Przy dwóch telefonach mówcie po kolei: do stołu ma trafić tylko telefon mówiącego.

## Data

Ostatnia aktualizacja: 2026-12-13
