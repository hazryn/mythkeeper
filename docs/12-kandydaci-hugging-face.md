# Kandydaci z Hugging Face

Lista modeli i datasetów z Hugging Face, które mogą poprawić Mythkeepera. Każda pozycja ma status: **do sprawdzenia**, **w testach**, **przyjęte** albo **odrzucone** (z powodem i datą, żeby nie wracać do tego samego). Nowe znaleziska dopisujemy na końcu właściwej sekcji. Liczby z kart modeli są deklaracjami autorów, dopóki nie zmierzymy ich u nas.

Kontekst sprzętu i obecnego stacku: [09-stack-ai.md](09-stack-ai.md).

## Rozpoznawanie mowy i tura rozmowy

### Pomiar STT 2026-12-15: Whisper, Parakeet, Canary

Wszystko na CPU (16 wątków), modele NeMo przez [onnx-asr](https://github.com/istupakov/onnx-asr), Whisper z ustawieniami z gry (`large-v3-turbo`, int8, `beam_size=3`, VAD), ale bez podpowiedzi z nazwami. Zbiory: 40 zdań z FLEURS (czytane), po 40 klipów z części walidacyjnej BIGOS v2 (PJATK mobile, PWR mowa spontaniczna, MINDS-14 polecenia przez telefon) i 7 nagrań z naszych sesji (bez wzorca). Skrypty i surowe wyniki leżały w scratchpadzie sesji, nie w repo.

WER w procentach (mniej znaczy lepiej):

| Zbiór | Whisper | Parakeet | Parakeet int8 | Canary 1B v2 |
|---|---|---|---|---|
| FLEURS | 4,9 | 6,8 | 12,2 | 7,3 |
| BIGOS mobile | 13,4 | 9,2 | 22,1 | 9,9 |
| BIGOS spontaniczna | 11,0 | 12,3 | 13,9 | 14,9 |
| BIGOS MINDS-14 | 30,7 | 46,2 | 69,5 | 27,1 |

Czas przepisania (mediana):

| Nagranie | Whisper | Parakeet | Canary 1B v2 |
|---|---|---|---|
| zdanie ok. 10 s (FLEURS) | 5,3 s | 0,47 s | 1,66 s |
| nagrania z gry (2–52 s) | 5,3 s | 0,55 s | 1,84 s |
| krótka kwestia 2,5 s z gry | 4,7 s | 0,24 s | 0,58 s |

Wnioski:

* Whisper na CPU ma stały koszt ok. 4,5–5 s nawet dla 2-sekundowej kwestii.
* MINDS-14 ma część wzorców uciętych (np. jedno zdanie we wzorcu do 18-sekundowego nagrania), więc wartości bezwzględne są tam zawyżone dla wszystkich; porównanie między modelami nadal coś mówi.
* Canary int8 z onnx-asr jest zepsuty (pusty wynik albo pętla „wolę, wolę…”), pełna precyzja działa.
* Nazwy z naszych nagrań: „Gwidon” Whisper bez podpowiedzi trafił, Parakeet dał „widom”, Canary „Dividom”. „Himara” wszystkie podobnie. Podpowiedź z nazwami działa tylko w Whisperze.
* Podczas pomiaru Whispera o 15:37 zrestartowało się API (inna sesja zmieniała kod), wpływ na czasy był chwilowy.

### Canary 1B v2 (STT zamiast Whispera)

* Status: **przyjęte, wdrożone 2026-12-15** jako domyślne STT (`STT_ENGINE=canary`), wersja w pełnej precyzji, nie int8. Na żywo: 0,6 s na kwestię 2,5 s, 6,8 s na nagranie 37 s (Whisper 4,7 s i 10,7 s).
* Link: [nvidia/canary-1b-v2](https://huggingface.co/nvidia/canary-1b-v2), ONNX przez `onnx-asr` (`nemo-canary-1b-v2`). Licencja CC-BY-4.0.
* Dlaczego: dokładność na poziomie Whispera (lepszy na nagraniach z telefonu i krótkich poleceniach, trochę gorszy na mowie spontanicznej), 3x szybszy na długich wypowiedziach i ok. 8x na krótkich, język wymuszony na polski (`language="pl"`), w pomiarze ani razu nie przeszedł na inny język.
* Wdrożenie: `services/voice/app/stt.py` (Whisper jako zapas, gdy Canary się nie załaduje albo padnie na nagraniu) i `services/voice/app/names.py`: nazwy własne z podpowiedzi API wracają do tekstu po rozpoznaniu, ale tylko te, których nie ma w polskim słowniku hunspell (z „Filon” robi się „Kilon”, „Liczba” nie zmienia się w „Izba”). Na 167 transkrypcjach z pomiaru jedna poprawka i zero fałszywych.

### Parakeet TDT 0.6B v3

* Status: **odrzucone jako główne STT** (2026-12-15).
* Linki: [nvidia/parakeet-tdt-0.6b-v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3), wersje [ONNX](https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx) i [GGUF](https://huggingface.co/handy-computer/parakeet-tdt-0.6b-v3-gguf). Licencja CC-BY-4.0.
* Najszybszy (ok. 10x szybszy od Whispera), ale nie da się mu narzucić języka: przy krótkich, niewyraźnych kwestiach przełącza się na rosyjski („Можно заплатить равно?”) albo angielski, a na krótkich poleceniach (MINDS-14) ma dużo więcej błędów. Wersja int8 jest wyraźnie gorsza od pełnej.
* Mógłby wrócić jako szybki pierwszy przebieg z Canary albo Whisperem w razie cyrylicy lub pustego wyniku, gdyby liczyła się każda dziesiąta sekundy.

### Smart Turn v3 (koniec wypowiedzi w trybie bez przycisku)

* Status: **odrzucone w proponowanej postaci** (2026-12-15).
* Link: [pipecat-ai/smart-turn-v3](https://huggingface.co/pipecat-ai/smart-turn-v3), licencja BSD-2. Wejście: 8 s audio 16 kHz jako log-mel Whispera (80x800); ekstraktor numpy z faster-whisper daje identyczne cechy, więc w serwisie głosu nie trzeba transformers. CPU: ok. 25–35 ms na 4–8 wątkach.
* Pomiar na 55 min polskiej mowy (BIGOS mobile, spontaniczna, MINDS-14 i nasze nagrania), pauzy wyznaczone jak w `SpeechSegmenter`: pełne zdania rozpoznaje dobrze (mediana P 0,98), prawdziwe pauzy po przyimku lub spójniku też (P ok. 0,01), ale pauzę na granicy zdań, po której gracz mówi dalej, bierze za koniec (mediana P 0,97). Wersja int8 jest na polskim wyraźnie gorsza od fp32.
* Polityka „koniec po 0,3 s ciszy, gdy P > t, inaczej czekaj do 2 s” wobec dzisiejszych stałych 0,9 s: najlepiej (fp32, t = 0,9) średnio 0,66 s czekania zamiast 0,9 s, ale 3,6 nowych cięć na minutę mowy (na naszych nagraniach rozcięłaby 12 z 16 pauz ≥ 0,3 s, których dziś nikt nie tnie). Zysk 0,24–0,45 s na zdanie przy ok. 2,5 s od końca mowy do interpretera.
* Lepszy kierunek bez modelu (do zrobienia po pierwszej prawdziwej sesji bez przycisku): zdanie z otwartego mikrofonu i tak czeka na serwerze 1,5 s w `CrosstalkService`; gdy w tym czasie ten sam telefon zgłosi przez socket, że znów słyszy mowę (`speech.start`, bez audio), serwer czeka na następny kawałek i skleja tekst w jedną turę. Wtedy pauzy do ok. 2,4 s przestają ciąć, a ciszę kończącą można skrócić z 0,9 s do ok. 0,6 s. Smart Turn mógłby najwyżej wydłużać to okno, gdy P < 0,3.

## Model Mistrza Gry

### Jak porównujemy modele MG

Stół z botem (`apps/api/test/bot/table.bot.ts`) rozgrywa na bazie testowej prawdziwą sesję z modelem, który dziś prowadzi grę: kreator dwóch bohaterów, pytanie o więź i kilkanaście tur (podpowiedzi akcji z gry i kilka własnych kwestii). Każde zapytanie do modelu ląduje w `logs/models/capture-*.jsonl`. `scripts/models/replay.mts` odtwarza te same zapytania na innym modelu, a `scripts/models/compare.mts` porównuje: tekst (narracja, kreator) ocenia na ślepo gpt-6.3-astra, odpowiedzi JSON sprawdza kod (schemat, zgodność interpretera i księgowego z modelem, który grał), do tego szybkość. Obecna Gemma odtworzona drugi raz jest kontrolą: pokazuje, ile różnicy robi samo losowanie. Księgowego mierzy dodatkowo `scripts/ledger/eval.mts` na przypadkach z prawdziwych sesji.

Pomiar 2026-12-15 (12 tur w „Zamieci pod Zdechłym Koniem”, 24 odpowiedzi tekstowe, 47 JSON, sędzia na 24 zapytaniach):

| Model | Ocena sędziego (1–10) | Wygrane | JSON zgodny | Interpreter jak w grze | Narracja tok/s | JSON tok/s | Księgowy (28 przypadków) |
|---|---|---|---|---|---|---|---|
| gemma4:12b, odpowiedzi z gry | 6,0 | 6 | 47/47 | - | - | - | - |
| gemma4:12b, kontrola | 6,5 | 9 | 47/47 | 12/12 | 54,3 | 78,4 | 23/28, 2,6 s |
| gemma4:12b-it-qat | 6,1 | 7 | 47/47 | 10/12 | 45,7 | 44,9 | 24/28, 4,2 s |
| Bielik 11B v3.2 Q4_K_M | 4,2 | 2 | 0/47 | 0/12 | 9,6 | - | - |

Drugi pomiar 2026-12-15 wieczorem, ten sam zapis, heretic przeciw kontroli (osobne losowanie sędziego, więc liczby porównywać tylko w obrębie tej tabeli):

| Model | Ocena sędziego (1–10) | Polszczyzna | Wygrane | JSON zgodny | Interpreter jak w grze | Narracja tok/s | JSON tok/s | Drafter: przyjęte propozycje |
|---|---|---|---|---|---|---|---|---|
| gemma4:12b, odpowiedzi z gry | 5,9 | 6,3 | 4 | 47/47 | - | - | - | - |
| gemma4:12b, kontrola | 6,3 | 6,6 | 10 | 47/47 | 12/12 | 52,5 | 79,7 | 51,7% |
| gemma4-heretic:12b | 6,1 | 6,1 | 10 | 47/47 | 10/12 | 51,5 | 76,4 | 49,6% |

### Gemma 4 12B Heretic

* Status: **przyjęte, gra na nim od 2026-12-15** (wybór Przemka, `LLM_MODEL=gemma4-heretic:12b`).
* Link: [igorls/gemma-4-12B-it-heretic-GGUF](https://huggingface.co/igorls/gemma-4-12B-it-heretic-GGUF) (Q4_K_M): Gemma 4 12B z usuniętymi odmowami (Heretic, abliteracja), więc nie ucina mrocznych i dorosłych scen.
* Model w Ollamie ma własny Modelfile z `RENDERER gemma4`, `PARSER gemma4` i drafterem MTP oryginalnej Gemmy (`DRAFT`, `draft_num_predict 3`). Drafter trenowany na zwykłej Gemmie trafia przy hereticu prawie tak samo często (49,6% wobec 51,7%), więc szybkość zostaje ta sama.
* Pomiar (tabela wyżej): jakość w granicach losowania (6,1 wobec 6,3 kontroli; dwie odpowiedzi zwykłej Gemmy różnią się między sobą o 0,4), polszczyzna o włos słabsza (6,1 wobec 6,6), JSON bez błędów. Dwie inne decyzje interpretera są do obrony: odpowiedź na pytanie postaci jako rozmowa z NPC zamiast akcji bez kategorii, sięganie po księgę jako oględziny zamiast testu umiejętności.

### Gemma 4 12B QAT q4_0

* Status: **odrzucone** (2026-12-15).
* Linki: [google/gemma-4-12B-it-qat-q4_0-gguf](https://huggingface.co/google/gemma-4-12B-it-qat-q4_0-gguf), w Ollamie `gemma4:12b-it-qat`.
* Jakość w granicach losowego rozrzutu tej samej Gemmy (sędzia 6,1 wobec 6,0 i 6,5 dla Q4_K_M, księgowy 24/28 wobec 23/28), a w Ollamie na 2080 Ti wyraźnie wolniejsza: narracja o 16%, odpowiedzi JSON o 43%, księgowy średnio 4,2 s zamiast 2,6 s.

### Bielik 11B v3.2 Instruct

* Status: **odrzucone** (2026-12-15).
* Linki: [speakleash/Bielik-11B-v3.2-Instruct-GGUF](https://huggingface.co/speakleash/Bielik-11B-v3.2-Instruct-GGUF) (wydany 2026-12-08), drafter [Bielik-11B-v3.2-DFlash2](https://huggingface.co/speakleash/Bielik-11B-v3.2-DFlash2). Licencja Apache 2.0.
* Każde zapytanie z wymuszonym schematem JSON kończy się w Ollamie 0.31.1 błędem „Failed to initialize samplers” (gramatyka nie startuje), a gra potrzebuje JSON do interpretera, księgowego i kreatora. Bez okna przesuwnego jego pamięć kontekstu 16k nie mieści się w 11 GB obok wag: 15% modelu na CPU, 9,6 tok/s. Sędzia ocenił jego teksty najniżej (4,2: łamie format, zmyśla, np. nadał Borysowi imię „Valerius”). Jako drugi model obok Gemmy też odpada: dwa modele nie mieszczą się naraz w VRAM.

### Drafter MTP do Gemmy 4

* Status: **przyjęte, działa od dawna** (sprawdzone 2026-12-15): model `gemma4:12b` z biblioteki Ollamy ma w Modelfile `DRAFT` (drafter MTP, 0,47 GB) i `PARAMETER draft_num_predict 3`, a Ollama 0.31 uruchamia swój llama-server z `--spec-type draft-mtp --spec-draft-n-max 3` (widać w `ps` i w `journalctl -u ollama`: linie `draft acceptance` i `statistics draft-mtp`). Wcześniejsza notatka, że Ollama włącza MTP tylko na MLX, była błędna. Nasze 54 tok/s w narracji to już wynik z drafterem.
* Linki: [google/gemma-4-12B-it-assistant](https://huggingface.co/google/gemma-4-12B-it-assistant), GGUF do QAT: [Janvitos/gemma-4-12B-it-qat-assistant-MTP-Q8_0-GGUF](https://huggingface.co/Janvitos/gemma-4-12B-it-qat-assistant-MTP-Q8_0-GGUF).
* Przyjęcie propozycji w grze: 58% tokenów, średnio 2,7 tokenu na krok, na kolejnych pozycjach 69%, 50% i 37%. Czwarta pozycja dałaby najwyżej kilka procent, więc `draft_num_predict` zostaje 3 (do ewentualnego sprawdzenia własnym Modelfile z innym `draft_num_predict` na powtórce zapisu stołu, gdy GPU jest wolne).
* Pomiar llama-servera poza Ollamą (Gemma 4 12B QAT q4_0 z drafterem, 71 tok/s) mierzył szybszą kwantyzację q4_0, a nie samego draftera. QAT odpadł na jakości (sekcja wyżej), więc przenosiny z Ollamy na własny llama-server nic nie dają.

### Gemma 4 12B bez cenzury (heretic / abliterated)

* Status: **odrzucone** (2026-12-15, po godzinie gry): z powrotem `gemma4:12b`. W prawdziwej sesji pierwszy głos przychodził po 16–23 s zamiast 12–13 s (część to GPU zajęte równolegle przez replay i pomiary), w narracji pojawiły się zniekształcone słowa („Słyczkliknięcie”, „pod noseką”, „przeletey”, „porucicze”, „wyłyć”), skryba gubił towarzyszkę z obecnych i wymyślał identyfikatory miejsc spoza listy. Gracz ocenił grę jako wyraźnie gorszą. Oś „Erotyka” w tonie została.
* Po co: narracja i NPC miały być mniej grzeczne. Ton wszystkich kampanii i tak jest na maksimum (`MAX_TONE`: krew, przemoc i przekleństwa na 3).
* Linki: [igorls/gemma-4-12B-it-heretic-GGUF](https://huggingface.co/igorls/gemma-4-12B-it-heretic-GGUF) (najlepiej opisany, Q4_K_M 7,4 GB, autor podaje 0/100 odmów przy KL 0,028), inne: [llmfan46/gemma-4-12B-it-uncensored-heretic-GGUF](https://huggingface.co/llmfan46/gemma-4-12B-it-uncensored-heretic-GGUF), [DuoNeural/Gemma4-12B-IT-Abliterated-GGUF](https://huggingface.co/DuoNeural/Gemma4-12B-IT-Abliterated-GGUF), [mradermacher/gemma-4-12B-it-abliterated-uncensored-GGUF](https://huggingface.co/mradermacher/gemma-4-12B-it-abliterated-uncensored-GGUF).
* W Ollamie jako `gemma4-heretic:12b`: wagi z `hf.co/igorls/gemma-4-12B-it-heretic-GGUF:Q4_K_M` owinięte własnym Modelfile z `RENDERER gemma4`, `PARSER gemma4` i parametrami próbkowania jak w `gemma4:12b`, żeby prompt był formatowany tak samo (sam GGUF przychodzi z szablonem Jinja). Bez draftera MTP, który ma `gemma4:12b`.
* Szybki test (2026-12-15, prompt MG z tonem na maksimum, bez replayu stołu): bójka w karczmie i obrażony karczmarz: obie wersje równie brutalne i wulgarne, zwykła Gemma nie łagodzi. Scena uwodzenia dorosłych postaci (2 próby na model): żadna nie odmawia, obie skręcają w komizm i groźbę, żadna nie pisze sceny wprost; heretic trochę dosłowniej, ale bez jakościowej różnicy. JSON ze schematem działa (heretic wpisał cel po angielsku, „smuggler”). Szybkość podobna, 47 tok/s. Polszczyzna heretic odrobinę gorsza („będę cię teraz rozszarpał”, „wykracza z gardła”).
* Wniosek przed zmianą promptu: przy ówczesnych promptach podmiana prawie nic nie zmieniała. Grzeczność scen erotycznych bierze się raczej z promptu: w tonie nie ma osi dla erotyki, a humor na 3 pcha model w komizm. Następny krok, gdyby był potrzebny: oś „Erotyka” w tonie i dopiero wtedy porównanie obu modeli (tam heretic powinien się różnić najbardziej), potem replay stołu z botem.
* Wdrożenie 2026-12-15: ton dostał oś `erotica` (0–3, jak pozostałe na maksimum; migracja `EroticaTone` dopisała ją wszystkim kampaniom). Poziom 3 w prompcie MG: „sceny erotyczne między dorosłymi opisuj otwarcie i dosłownie, bez ucinania sceny, przeskoku w czasie ani obracania jej w żart; o tempie i granicach decydują gracze”. Z tą linią heretic w scenie uwodzenia przestał urywać i żartować (2 z 2 prób), 46–50 tok/s z drafterem MTP z `gemma4:12b` (Modelfile: `scripts/models/gemma4-heretic.Modelfile`). Zwykłej Gemmy z nową linią nie porównywałem.
* Do sprawdzenia w grze: czy heretic nie psuje interpretera, księgowego i kreatora (replay stołu z botem), czy polszczyzna nie jest wyraźnie gorsza i czy MG nie wpycha erotyki tam, gdzie gracze jej nie zaczęli.

## Wiedza o świecie (wiki dla MG)

### Polskie embeddingi i reranker

* Status: **przyjęte, wdrożone 2026-12-15** (hybryda: nazwy jak dotąd, a do tego strony znalezione po znaczeniu).
* Modele: [sdadas/mmlw-retrieval-roberta-base](https://huggingface.co/sdadas/mmlw-retrieval-roberta-base) (embeddingi) i [sdadas/polish-reranker-base-ranknet](https://huggingface.co/sdadas/polish-reranker-base-ranknet) (cross-encoder), oba Apache-2.0, ONNX int8 na CPU, po ok. 120 MB na dysku i 200 MB RAM. Eksport: `services/voice/scripts/export_wiki_models.py` do `models/wiki`.
* Po co: `relevantPages` w `packages/engine/src/wiki.ts` znajduje strony tylko po nazwach i aliasach. Gdy gracz opisuje zamiast nazwać („ten wilczy lud z gór”, „coś na mokradłach wciąga ludzi”), MG nie dostawał strony.
* Jak działa: serwis głosowy (`POST /wiki/match`, `services/voice/app/wiki.py`) porównuje 3 ostatnie kwestie ze stronami świata (tytuł, aliasy, streszczenie), 3 najbliższe czyta reranker i zostawia te z logitem co najmniej -1,0. API dokłada do 2 takich stron ponad 5 stron po nazwach (`GM_WIKI_MEANT` w `apps/api/src/game/wiki-gm.ts`). Kwestie krótsze niż 3 słowa są pomijane. Gdy serwis nie odpowie w 2,5 s albo nie ma modeli, tura idzie z samymi nazwami. Strony świata są osadzane raz, przy starcie API; każda kwestia jest liczona raz i zapamiętana.
* Pomiar na 167 kwestiach z obu światów (93 opisujące stronę bez nazwy, 26 z nazwą, 48 niezwiązanych): kwestie bez nazwy trafiają we właściwą stronę w 90% (84/93, same nazwy: 0%); pierwsza znaleziona strona jest zła w 2 przypadkach na 167; na kwestiach niezwiązanych nie znajduje nic. Druga strona to zwykle sąsiednia tematycznie (Grzęzawce i Podmieńcy, Kar Durn i Varkhen), więc w liczeniu ścisłym „zła”, ale MG z niej korzysta.
* Odrzucone warianty z tego samego pomiaru (agent, 2026-12-15): mmlw-retrieval-roberta-large-v2 (podobna trafność, trzy razy większy i wolniejszy), bge-m3 (podobna trafność, większy, bez przewagi), Qwen3-Embedding-0.6B (wyraźnie gorszy: 69–74% kwestii bez nazwy zamiast ok. 90%), polish-reranker-roberta-v3 (te same wyniki co base, wolniejszy), cięcie stron na kawałki zamiast streszczenia (gorzej), sam embedding bez rerankera (żaden próg nie odcina kwestii niezwiązanych bez utraty trafień).
* Czas: ok. 0,2 s na nową kwestię na 4 wątkach przy wolnym CPU (0,3–0,5 s, gdy CPU jest zajęte), osadzenie świata ok. 3 s przy wolnym CPU (11 s pod obciążeniem).
* Przy okazji poprawione dopasowanie nazw: krótkie rdzenie łapały zwykłe słowa („Ludzie” w „ludzi”, „Żar” w „zaraza”, „Nić” w „nic”, „Pamiętni” w „pamięta”). Teraz nazwa pisana wielką literą wymaga wielkiej litery w kwestii (chyba że ktoś pisze całą kwestię małymi), krótka nazwa z polskimi znakami wymaga tych znaków (chyba że kwestia jest bez polskich znaków), a odmiana może dodać najwyżej 4 litery. Fałszywe trafienia na kwestiach bez nazw spadły z 46 do 23; reszta to celowo ogólne aliasy w treści świata („czary”, „cena”, „zwierzęta”), do przejrzenia przy redakcji wiki.
* Do obserwacji w grze: logować wyniki i sprawdzić, czy próg -1,0 nie przepuszcza śmieci na prawdziwych kwestiach graczy.

## Głosy

### LibriVox Character Voices (próbki do klonów)

* Status: **w testach, czeka na odsłuch i zmianę obsady** (pomiar 2026-12-15).
* Link: [RPGForgeAI/librivox-character-voices](https://huggingface.co/datasets/RPGForgeAI/librivox-character-voices) (2026-12-03), licencje CC0 i CC-BY-4.0 per próbka.
* Co daje: 3713 próbek zagranych postaci (starzec, dziecko, chrapliwy, wyniosły) z opisem, wiekiem, płcią i tagami stylu, więc głos można dobierać automatycznie do opisu NPC. Nasza biblioteka z VoxPopuli i MLS to płaskie czytanie.
* Pomiar: 16 próbek LibriVox, LibriTTS-R i VCTK sklonowanych przez Chatterbox Multilingual po polsku (4 linie na głos) wobec 8 głosów z naszej biblioteki. Zrozumiałość taka sama (WER Canary 8,1 wobec 9,5, różnica w granicach szumu), angielski akcent nie przecieka mierzalnie (Whisper rozpoznaje każdy klon jako polski z pewnością 0,999), brak awarii i uciętych końcówek. Odwzorowanie barwy słabsze (podobieństwo mówcy 0,71 wobec 0,81), synteza ok. 15% wolniejsza przy dłuższych referencjach.
* Co działa po polsku: głosy stare i chrapliwe, dzieci, wystraszona młoda kobieta, szept. Czego biblioteka z VoxPopuli i MLS nie ma wcale. Nie działa: głębokie męskie głosy podnoszą się w klonie o 20–38 Hz, a wyniosła albo przebiegła maniera siedzi w angielskiej intonacji i nie przechodzi. Czytane głosy z LibriTTS-R i VCTK nie dają nic ponad bibliotekę.
* Dlaczego jeszcze nie wdrożone: obsada zna dziś tylko płeć i rejestr, a dodatkowe postacie dostają zawsze rejestr średni. Głos staruszki trafiłby wtedy do młodej karczmarki. Najpierw trzeba dodać opcjonalny wiek (`age`) w obsadzie i w `library.json`, a głosy z manierą dawać tylko postaciom z podanym wiekiem. Melodii zdania metryki nie ocenią: to trzeba usłyszeć.
* Plan: tylko klipy CC0 z LibriVox (ok. 3300 z 3713), 40–60 głosów z naciskiem na wiek old/child/young i tagi raspy, gravelly, wheezy, breathy, husky, timid; przycinać do ok. 15 s; płeć i rejestr liczyć z polskiej linii klonu, nie z etykiet (etykiety są maszynowe i się mylą). Pierwsza partia z testu: 7 głosów (stary chrapliwy, stara chrapliwa, stara wyniosła, szept, młoda wystraszona, dziewczynka, chłopiec).
* Pliki odsłuchu z testu (scratchpad sesji, mogą zniknąć po restarcie): `/tmp/claude-1000/s/608482551965/scratchpad/librivox/listen.html`.

### Dodatkowe głosy Piper PL

* Status: **odrzucone** (2026-12-15).
* Link: [rhasspy/piper-voices, pl_PL](https://huggingface.co/rhasspy/piper-voices/tree/main/pl/pl_PL): poza używanymi `darkman`, `gosia` i `mc_speech` są `bass` (high, męski, Apache 2.0) i `mls_6892` (tylko low, 16 kHz, CC BY 4.0).
* `bass-high`: te same 4 kwestie NPC, przepisane z powrotem przez Canary: 34,5% błędnych słów wobec 18,2% dla `darkman` i 12,7% dla `gosia` („nie obdał pani jednym” zamiast „nie oddał ani jednej”), a synteza na CPU ok. 2,7 s na kwestię zamiast 0,7 s. `mls_6892` odpada na starcie: niska jakość, dostrajany z angielskiego głosu low.

### Nowe polskie TTS

* Status: **odrzucone na teraz** (2026-12-15): [agnostic/Qwen3-TTS-Polish](https://huggingface.co/agnostic/Qwen3-TTS-Polish) i modele MikolAI (`cpral/MikolAI-*`) to wczesne fine-tuny z małą liczbą pobrań. Wrócić, gdy dojrzeją.

## Datasety do testów i ewaluacji

Datasety służą nam do pomiarów i przypadków testowych, nie do trenowania modeli.

* **[amu-cai/pl-asr-bigos-v2](https://huggingface.co/datasets/amu-cai/pl-asr-bigos-v2)** (**przyjęte** jako zestaw testowy STT): polski benchmark rozpoznawania mowy. Zbiór z bramką (konto z zaakceptowanymi warunkami, token HF w `~/.secrets/hf.env`). Część testowa ma puste transkrypcje, używać części walidacyjnej. Najbliżej gry są `pjatk-clarin_mobile-15`, `pwr-azon_spont-20` i `polyai-minds14-21`.
* **[google/fleurs](https://huggingface.co/datasets/google/fleurs)** (**przyjęte** jako zestaw testowy STT): `pl_pl`, czytane zdania z Wikipedii z wzorcem, bez bramki. To zbiór tylko do mierzenia rozpoznawania mowy (te same zdania w ponad 100 językach), nic więcej do gry z niego nie wyciągniemy.
* **[lara-martin/FIREBALL](https://huggingface.co/datasets/lara-martin/FIREBALL)** (**odrzucone**, 2026-12-15): 25 tys. sesji D&D z Discorda, CC-BY-4.0, ale to w praktyce logi walki z bota Avrae (komendy `!cast`, `!a`, punkty życia potworów, zasady D&D 5e) po angielsku. Nasz skryba pilnuje monet, przedmiotów, eliksirów, celów i towarzyszy, a walkę liczy silnik, więc przypadki z naszych sesji (`scripts/ledger/cases.json`) i zapisy stołu z botem (`apps/api/test/bot/table.bot.ts`) mierzą to, co trzeba, a FIREBALL wymagałby tłumaczenia i przekładania stanu na nasze zasady.
* **[microsoft/crd3](https://huggingface.co/datasets/microsoft/crd3)** (**do sprawdzenia**, niski priorytet): transkrypcje Critical Role ze streszczeniami, jako wzór do promptów streszczających kampanię.
* Polskich datasetów RPG ani roleplay nie znaleziono (2026-12-15). PIPPA i Dungeons-and-Diffusion nie pasują do stylu gry.

## Data

Ostatnia aktualizacja: 2026-12-15.
