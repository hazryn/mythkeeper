# UX: ekran stołu (TV) i telefon gracza

## Kontekst

Projekt interfejsu V1 dla setupu `same_room`: wspólny ekran (TV albo monitor) i telefon każdego gracza. Zebrane z rozmowy z ChatGPT i dopracowane do implementacji. Najważniejsza decyzja UX: **jeden wspólny stół z trzema widokami** (ekran główny, karta gracza 1, karta gracza 2), a nie osobne aplikacje i panel administratora.

Zasady:

1. **Na TV się patrzy, telefonem się działa.** TV nie ma przycisków do klikania w trakcie gry, telefon nie jest drugim ekranem narracji.
2. **Czytelność z kanapy.** Na TV duże litery (napisy min. 40 px przy 1080p), mało elementów naraz, wysoki kontrast na tle ilustracji.
3. **Głos jest główny, tekst jest wsparciem.** Napisy na TV, historia na telefonie, zawsze można powtórzyć ostatnią kwestię.
4. **Zero wiedzy o RPG.** Każdy rzut i termin wyjaśniony jednym zdaniem w chwili, gdy się pojawia.
5. **Prywatność graczy.** Prywatne informacje (wiadomości MG, sekretna wiedza) tylko na telefonie właściciela.

## Styl wizualny

* Mroczna baśń: ciemne tła, ciepłe złoto światła, ciemna zieleń lasu, popiel i grafit, chłodny błękit magii (paleta z World Bible).
* Ilustracje pełnoekranowe, malarskie, z winietą. Interfejs jak „szkło dymne” nad obrazem, bez pergaminowego kiczu.
* Typografia: nagłówki **Cormorant Garamond** (szeryfowa, z polskimi znakami), tekst **Alegreya Sans**. Fonty lokalnie (`@fontsource`), aplikacja działa bez Internetu.
* Ruch: powolny Ken Burns na ilustracjach, mgła i deszcz jako nakładki, łagodne przejścia. Groza: nagłe przygaszenie ekranu, drgnięcie winiety.

## Ekran główny (TV)

### Lobby

* Tytuł kampanii na tle grafiki tytułowej.
* Dwa „miejsca przy stole” z kodami QR. Telefon skanuje kod i od razu siada na danym miejscu (adres `https://<host>:5060/play/<campaignId>/<seat>`).
* Po dołączeniu miejsce pokazuje imię gracza i znak „gotowy”.
* Przycisk „Zaczynamy” (klik myszką albo „Zaczynamy” z telefonu).

### Sesja zero

Krótko, na telefonach: suwaki grozy, makabry, czarnego humoru, przemocy, przekleństw oraz pole „czego nie chcemy w grze”. TV pokazuje, że gracze ustawiają nastrój, i wynik po zatwierdzeniu.

### Kreator postaci

* MG prowadzi rozmowę z każdym graczem po kolei („Zanim zaczniemy, chcę poznać Waszych bohaterów. Nie musicie znać żadnych zasad.”).
* TV: na środku duże pytanie MG (czytane głosem narratora), po bokach karty dwóch bohaterów, które wypełniają się w miarę rozmowy (lud, archetyp, imię, wygląd, mocna strona).
* Telefon aktywnego gracza: rozmowa, przycisk „Przytrzymaj, aby mówić”, pole tekstowe i 3–4 podpowiedzi odpowiedzi (np. „Wojownikiem, który woli pięść od gadania”).
* Po zakończeniu: karta bohatera „odsłania się” na TV, w tle powstaje portret (ComfyUI), który pojawia się po kilkudziesięciu sekundach.
* Na koniec wspólne pytanie: „Co was łączy?” Odpowiedź obu graczy trafia do historii bohaterów.

### Scena

```text
┌──────────────────────────────────────────────────────────────────────┐
│ Gospoda Miry · wieczór, deszcz                Ostatnie Światło · I   │
│                                                                      │
│ ┌──────┐                                                  ┌──────┐   │
│ │Aren  │           [pełnoekranowa ilustracja sceny]       │ Lira │   │
│ │ HP ▓▓│                                                  │HP ▓▓ │   │
│ │ ● mówi                                                  │      │   │
│ └──────┘                                                  └──────┘   │
│                                                                      │
│   ┌──────────────────────────────────────────────────────────────┐   │
│   │ (portret) MIRA                                               │   │
│   │ „Nie wiem. Od tygodnia stawiam go co wieczór.”               │   │
│   └──────────────────────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────────────────────┘
```

* **Tło**: ilustracja lokacji z wariantem nastroju (dzień, noc, deszcz). Zmiana lokacji to płynne przejście.
* **Góra**: nazwa lokacji, pora dnia, pogoda; po prawej kampania i rozdział oraz dyskretny wskaźnik audio.
* **Boki**: karty bohaterów (portret, imię, HP, Napięcie Echa przy magach). Karta świeci, gdy gracz mówi, i pulsuje, gdy MG czeka na jego ruch.
* **Dół**: napisy. Mówiący (narrator albo NPC z portretem) i tekst bieżącej kwestii, poprzednia kwestia przygaszona nad nią.
* **NPC w scenie**: małe portrety obecnych postaci u góry. Mówiący NPC dostaje duży portret obok napisów.
* **Wypowiedź gracza**: po transkrypcji krótko pokazujemy „Aren: Pytam karczmarkę o zaginionych”. Rozmowa przy stole (TABLE_TALK) pojawia się na chwilę przygaszona z ikonką „poza grą”, żeby było widać, że aplikacja ją słyszała, ale nie potraktowała jak akcji.

### Rzut kością

* Nakładka na środku: animowana k20 (dwie przy przewadze), potem rozbicie wyniku: „14 + 4 = 18, trudność 10”.
* Werdykt dużymi literami i kolorem: Krytyczny sukces (złoto), Pełny sukces, Sukces, Sukces za cenę (bursztyn), Porażka, Krytyczna porażka (czerwień).
* Pod spodem jedno zdanie dla początkujących: „Test perswazji: rzut k20 plus premia Liry do perswazji.”
* Dźwięk turlania i akcent na werdykcie. Nakładka znika po ok. 3 s, narracja rusza po niej.

### Walka (V1 uproszczona)

* Pasek kolejności (drużyna, potem przeciwnicy), portrety przeciwników z paskami HP opisowymi („lekko ranny”, „ledwo stoi”), bez liczb.
* Mapa taktyczna dopiero w kolejnej wersji.

## Telefon gracza (PWA)

```text
┌─────────────────────────┐
│ (portret) Aren          │
│ HP ▓▓▓▓▓▓░░ 14/18       │
├─────────────────────────┤
│ [Postać][Ekwipunek]     │
│ [Dziennik][Relacje]     │
│                         │
│   treść zakładki        │
│                         │
├─────────────────────────┤
│ podpowiedzi akcji:      │
│ (Pytam o latarnię)      │
│ (Oglądam pusty kubek)   │
│ [ Napisz, co robisz…  ] │
│  ◉ PRZYTRZYMAJ I MÓW    │
└─────────────────────────┘
```

* **Nagłówek**: portret, imię, HP, Napięcie Echa.
* **Zakładki**: Postać (cechy i premie do umiejętności z jednozdaniowymi opisami), Ekwipunek, Dziennik (zadania, wskazówki, odkrycia), Relacje (poznani NPC z portretami i stosunkiem).
* **Dół zawsze widoczny**: podpowiedzi akcji od MG, pole tekstowe i duży przycisk mówienia.
* **Push-to-talk w V1**: przytrzymanie nagrywa, puszczenie wysyła. Wizualizacja poziomu głosu. Później tryb ciągły (Always-On Voice, patrz [11-mowienie-bez-przycisku.md](11-mowienie-bez-przycisku.md)).
* **Prywatne wiadomości MG**: karta z wibracją, widoczna tylko u adresata.
* **Menu**: „Powtórz ostatnią kwestię”, „Stop, przewiń scenę”, mikrofon, wyjście.
* Ekran nie gaśnie w trakcie sesji (Wake Lock API).

## Laboratorium głosów

Osobny ekran (`/voices`) na komputerze albo telefonie:

* Lista głosów: szybkie gotowe (Piper PL) i sklonowane (Chatterbox).
* **Sklonuj głos**: nagranie 10–20 s czytanego tekstu z mikrofonu albo wgranie pliku, nazwa, opis. Próbka trafia do biblioteki głosów.
* Odsłuch testowej kwestii dowolnym głosem.
* Przypisanie głosu do narratora i do NPC aktualnej kampanii.
* Ostrzeżenie: klonujemy tylko głosy osób, które się na to zgodziły.

## Dostępność i komfort

* Osobne suwaki głośności: narrator, NPC, muzyka, ambient (w menu TV).
* Napisy zawsze włączone na TV.
* Tempo mowy narratora regulowane.
* Tryb „bez dźwięku”: gra działa na samym tekście.

## Data

Ostatnia aktualizacja: 2026-12-12
