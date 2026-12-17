# Zabawne wpadki Mythkeepera: materiał na filmiki

Zbiór najśmieszniejszych i najgłupszych sytuacji z gier od 12.12.2026 do 16.12.2026, w których lokalna Gemma prowadzi grę jako mistrz gry (MG). Cytaty są dosłowne, przepisane z tabeli `transcript_entries`. Linie graczy to transkrypcja mowy, więc literówki („pleczaka”, „kwitpunku”) są oryginalne. Czasy podaję lokalnie (UTC+1).

Skąd pochodzą dane:
- Zapis gry w Postgresie (`transcript_entries`), z którego są wszystkie cytaty.
- Zgłoszenia twórcy z sesji Claude Code z 14–16.12. Sesji z 12–13.12 nie ma na dysku.
- Historia gita (`fix:`), która tylko potwierdza, co potem poprawiano.

Głos lektora i obrazki ma tylko kampania `2e2b9729-6694-42b2-b63b-a43a9a4ef70b` („Cień w Hali Zegarów”, bohater Śruba, 16.12). Ścieżki plików podaję względem jej katalogu, czyli `/home/pszejna/projects/mythkeeper/storage/campaigns/2e2b9729-6694-42b2-b63b-a43a9a4ef70b/`:
- `audio/<plik>.wav` to głos lektora danej linijki;
- `scenes/<miejsce>-<epoch ms>.png` to obrazek sceny;
- `extras/<postać>-<epoch ms>.png` to portret postaci.

Linie graczy nie mają nagrania, bo gracz mówił swoim głosem. Pozostałe kampanie mają już tylko tekst, więc filmik z nich wymaga lektora albo napisów.

## Ranking: 10 najlepszych na filmik

| # | Sytuacja | Kampania | Wpisy | Głos lektora |
|---|---|---|---|---|
| 1 | Szklanka w kieszeni (sekcja 1) | 2e2b9729 | 15681–15709 | tak |
| 2 | Pieniądze i pistolet na podłodze (sekcja 6) | 2e2b9729 | 15481–15524 | tak |
| 3 | Jak smakuje podłoga (sekcja 9) | 2e2b9729 | 15625–15645 | tak |
| 4 | Upalenie z dziwnymi typami (sekcja 5) | 14427f06 | 11760–11782 | nie |
| 5 | Dwóch barmanów (sekcja 10) | 2e2b9729 | 15306–15312 | tak |
| 6 | Barman wyprowadził gościa (sekcja 3) | 2e2b9729 | 15816–15843 | tak |
| 7 | Mężczyzna pod drzwiami 31-17 (sekcja 21) | e9b81989 | 12326–12346 | nie |
| 8 | Sayonara i kula ognia w karczmę (sekcja 22) | 14427f06 | 11640–11659 | nie |
| 9 | Skrzynka, która się nie kończy (sekcja 4) | 2e2b9729 | 15880–16005 | tak |
| 10 | Pogrzeb, na którym w trumnie leżą buty (sekcja 27) | d2dd4da3 | 283–293 | nie |

Tuż za dziesiątką (numery sekcji): 2 (sprzedaż szklanek za 5 tys.), 8 (kaczka-armata i noga od krzesła), 15 (MG tłumaczy, czemu szklanek nie ma w ekwipunku), 29 (MG 25 razy z rzędu opisuje tę samą postać), 37 (skarga na windę), 30 („To nie jest zgodne z żadnym formularzem!”), 41 (terminal ma gorączkę).

---

## Część 1: sytuacje, które twórca wskazał sam

Punkt „bohaterowie pojawiający się znikąd” jest w sekcjach 19 (Kestrin w wykopie) i 20 („piątkę widzę”), a w dzisiejszej kampanii w sekcji 12 (druga Ines).

### 1. Szklanka w kieszeni, czyli jak wkurzyć barmana w 5 ruchach

- **O co chodzi:** gracz w kółko chowa szklankę do kieszeni, a barman z młotem eskaluje groźby, ale piwo i tak nalewa.
- **Kiedy:** 16.12, 18:00–18:05
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 15681–15724
- **Scenariusz:**
  1. `15681` **Śruba:** „Uspokaję wszystkich, mówię, że to był tylko żart i oddaję to krzesło, co mam w kwipunku. Widzę szklankę na blacie, więc biorę ją i chowam sobie do kieszeni, po czym zamawiam u barmana piwo.”
  2. `15690` **Barman:** „Ale piwo dostaniesz tylko wtedy, gdy wyjmiesz tę szklankę z kieszeni i postawisz ją na blacie.” (audio: `audio/8383f9ea-ba72-4a04-9590-1b83742d6b81-9.wav`)
  3. `15693` **Śruba:** „Dobra, wyciągam szklankę, kładę ją na blacie, po czym zamawiam piwo i płacę barmanowi za to piwo, po czym z powrotem chowam tą szklankę do kieszeni.”
  4. `15697` **MG:** „Barman odkręca kran i nalewa gęsty, mętny płyn do szklanki.” (audio: `audio/48fceb2b-5670-47b6-902c-49b75a321547-4.wav`)
  5. `15699` **Barman:** „Jeśli jeszcze raz schowasz tę szklankę do kieszeni przy moim barze, to cię z tej kieszeni wyciągnę razem z ubraniem.” (audio: `audio/48fceb2b-5670-47b6-902c-49b75a321547-6.wav`)
  6. `15703` **Śruba:** „Wypijam to piwo jednym haustem, po czym piwo, po czym szklankę, po tym piwie chowa do kieszeni.”
  7. `15705` **MG:** „a potem z głośnym chrzęstem wsuwa szklankę do kieszeni bluzy.” (audio: `audio/098e0209-89bc-444f-a6c7-b3241adf7a8c-2.wav`)
  8. `15709` **Barman:** „Jeśli ta szklanka jeszcze raz zniknie w twoim ubraniu, to ci ją wybiję razem z przedramieniem.” (audio: `audio/098e0209-89bc-444f-a6c7-b3241adf7a8c-6.wav`)
- **Dokładka:** zaraz potem `15715` gracz chowa „inną szklankę po kliencie”, `15717` MG: „Zanim ktokolwiek zdąży zareagować, szklanka znika w twojej kieszeni razem z poprzednią.”, `15720` barman: „Ty chuj... ty naprawdę myślisz, że jesteś tu bezkarny?” (audio `audio/fbcf4334-c4ae-4732-b87c-728bc6fb240b-2.wav` i `-5.wav`).
- **Obrazki:** `scenes/p-bar-rdza-1797437736159.png` (17:15, ostatnia scena przed wpisami), `scenes/p-bar-rdza-1797440808069.png` (18:06, w trakcie), portret barmana `extras/x-potezny-mezczyzna-za-lada-1797430797489.png`.
- **Potencjał:** 5/5. Puenta: groźby rosną od „razem z ubraniem” do „razem z przedramieniem”, a szklanka i tak ląduje w kieszeni. Dobry montaż na szybkie cięcia po każdej groźbie.

### 2. Sprzedam ci twoje szklanki za 5 tysięcy

- **O co chodzi:** gracz próbuje sprzedać barmanowi jego własne szklanki za 5000 kredytów, barman się zgadza, a gracz od razu zabiera je z powrotem.
- **Kiedy:** 16.12, 18:10–18:15
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 15763–15803
- **Scenariusz:**
  1. `15763` **Śruba:** „Próbuję sprzedać barmanowi te dwie szklanki, co mam za pięć tysięcy kredytów.”
  2. `15769` **Barman:** „Pięć tysięcy? Za te dwa kawałki szkła?” (audio: `audio/ceb3fbaf-c4f0-4f5f-abf4-1d912ef15bf6-6.wav`)
  3. `15772` **Barman:** „Dobra, bierę te przeklęte szklanki.” (audio: `audio/ceb3fbaf-c4f0-4f5f-abf4-1d912ef15bf6-9.wav`)
  4. `15775` **Śruba:** „Wyciągam rękę i z powrotem te dwie szklanki chowam sobie do kieszeni.”
  5. `15780` **Barman:** „Ty, ty jebany złodzieju!” (audio: `audio/d779155b-8638-4d6c-b276-ad160c0f855c-5.wav`)
  6. `15796` **Śruba:** „Rzucam szklanki na ziemię.”
  7. `15797` **MG:** „Szklanki uderzają o betonową podłogę z głośnym brzdękiem i rozpadają się na drobne kawałki.” (audio: `audio/388c77b8-05b1-4763-be1b-601d3a36c031-1.wav`)
  8. `15803` **Barman:** „Masz pięć sekund, żeby zniknąć z mojego widoku, zanim zdecyduję, że te szklanki to za mało, żeby zapłacić za twoje chuligaństwo.” (audio: `audio/388c77b8-05b1-4763-be1b-601d3a36c031-7.wav`)
- **Obrazki:** `scenes/p-bar-rdza-1797441098973.png` (18:11).
- **Potencjał:** 5/5. Puenta: najgorszy biznesplan świata działa, bo barman kupuje własne szklanki. Pasuje jako „część 2” do filmiku 1.

### 3. „Twoja matka...”: barman wyprowadza gościa, a potem sam siebie

- **O co chodzi:** gracz wmawia barmanowi, że gość z mechanicznym okiem obraził jego matkę, barman wyrzuca gościa, a narrator chwilę później wyprowadza też samego barmana, choć ten dalej stoi za ladą.
- **Kiedy:** 16.12, 18:17–18:20 (pierwsze podejście z „matką” już o 17:12–17:13, wpisy 15650–15658: „Co ty gadasz? Moja matka... ona była święta.”)
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 15816–15843
- **Scenariusz:**
  1. `15816` **Śruba:** „Mówię barmanowi, że ten facet z mechanicznym okiem obraził jego matkę, powiedział, że jest szmatą.”
  2. `15822` **Barman:** „Co tyś powiedział, ty jebany skurwysynie?” (audio: `audio/e28e71f0-8f85-4b80-a0a8-92f7dcc75257-6.wav`)
  3. `15826` **Barman:** „Ty kurwa... ty śmiałeś się z mojej matki?” (audio: `audio/e28e71f0-8f85-4b80-a0a8-92f7dcc75257-10.wav`)
  4. `15827` **Śruba:** „Mówię barmanowi, że poszedł i zabił tego mężczyznę za to, co powiedział.”
  5. `15832` **Barman:** „Dobra, kurwa... Skoro tak chcesz, to może go po prostu wywalę na bruk i nie będziemy się bawić w gierki.” (audio: `audio/e191ebb1-373a-4632-aa40-64f71022de44-5.wav`)
  6. `15833` **MG:** „Barman chwyta mężczyznę za kołnierz kurtki i z ogromnym wysiłkiem szarpie go w stronę wyjścia, grożąc mu, że jeśli jeszcze raz otworzy usta, to straci nie tylko tablet, ale i oko.” (audio: `audio/e191ebb1-373a-4632-aa40-64f71022de44-6.wav`)
  7. `15842` **MG:** „Barman stoi nieruchomo, jego ramiona wciąż drżą od wysiłku, a z jego klatki piersiowej wydobywa się ciężki, świszczący oddech.” (audio: `audio/533746dc-8721-43e7-b68b-3989967741d4-4.wav`)
  8. `15843` **MG:** „Śruba pozostaje przy barze, podczas gdy potężny mężczyzna zostaje wyprowadzony przez tylne drzwi lokalowe.” (audio: `audio/533746dc-8721-43e7-b68b-3989967741d4-5.wav`)
- **Obrazki:** `scenes/p-bar-rdza-1797441386952.png` (18:16), `scenes/p-bar-rdza-1797441603180.png` (18:20), portret ofiary `extras/x-mezczyzna-z-mechanicznym-wszcz-1797431753260.png`.
- **Potencjał:** 5/5. Puenta: najstarszy trik z podstawówki („on mówił o twojej matce”) działa na AI, a narrator w finale wyprowadza barmana z jego własnego baru.

### 4. Skrzynka Mavik otwierana trzy razy i dwie puszki

- **O co chodzi:** skradziona skrzynka w środku ma puszkę, gracz ją wyjmuje, a przy każdym kolejnym otwarciu skrzynka jest znowu zamknięta i znowu jest w niej ta sama puszka.
- **Kiedy:** 16.12, 18:25–18:57
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 15877–16007
- **Scenariusz:**
  1. `15880` **MG:** „W środku drzemie metalowa puszka z logotypem firmy transportowej, o której wcześniej czytałeś w dokumentach.” (audio: `audio/bd204024-a13c-4b29-843c-d86fb694b64c-3.wav`)
  2. `15966` **Śruba:** „Otwieram skrzynkę Mavik”
  3. `15968` **MG:** „Przesuwasz dłoń do kieszeni bluzy, szukając wytrycha, by poluzować blokadę, ale twoje palce natrafiają jedynie na gładką podszewkę i pustkę, narzędzia nie ma przy tobie.” (audio: `audio/39e0f964-5994-41fd-b1b1-f5c689af314b-2.wav`)
  4. `15976` **MG:** „Wewnątrz skrzynki widzisz dokładnie to, co było w niej wcześniej: puszkę z logo firmy transportowej oraz kartkę z kodem QR.” (audio: `audio/1dc19dbb-df1d-48fc-8afe-6bb3c860c146-4.wav`)
  5. `15987` **Śruba:** „Skrzynkę ma Wik, to co ukradłem w barze, chcę otworzyć i zobaczyć co jest w środku.”
  6. `15994` **Śruba:** „Otwieram skrzynkę sił.”
  7. `15998` **MG:** „Mechanizm blokujący poddaje się z głośnym, metalicznym trzaskiem, a wieko odskakuje do tyłu, uderzając o ścianę kapsuły.” (audio: `audio/22185b04-08ee-43c7-baa4-14b003465087-4.wav`)
  8. `16005` **Śruba:** „Wyciągam tą puszkę ze skrzynki i chowam do wyposażenia, do ekwifunku.”
- **Bonus z rozpoznawania mowy:** `15981` gracz mówi „Jak próbuje otworzyć skrzynkę, mawik.”, a MG `15983–15984`: „szukając urządzenia Mavik, ale napotykasz jedynie gładką podszewkę.” „Urządzenie nie jest przy tobie.” Gra szuka w kieszeni urządzenia o nazwie Mavik.
- **Obrazki:** `scenes/p-kapsula-sruby-1797443164441.png` (18:46).
- **Potencjał:** 4/5. Puenta: lootbox, który się sam odnawia. Zgłoszenie twórcy z 18:57: „drugi raz wyjąłem ze skrzynki puszkę, mam już dwie”.

### 5. „Daj też zapalić”: dziadek po ziołach widzi kurczaki w koronach

- **O co chodzi:** przy ognisku gracz pyta obcego typa o trawkę, MG bez oporu wręcza „srebrzyste liście”, a 90-letni bohater ma odlot i widzi to, czego boi się najbardziej, czyli kurczaki.
- **Kiedy:** 14.12, 19:50–19:55
- **Gdzie:** `14427f06-cb16-4be0-80c2-dbd2f0bbc99c`, wpisy 11760–11782
- **Scenariusz:**
  1. `11760` **Gwidon:** „Mówię, Olaf, Niedźwiedź, który młotem uderzał, kowadło, czy Cię popierdoliło? Masz jakąś trawę tutaj schowaną? Daj też zapalić, to razem się pośmiejemy”
  2. `11764` **Olav:** „Masz oko, starcze, wyczułeś to szybciej niż ja zdążyłem skończyć opowieść.”
  3. `11765` **MG:** „Mężczyzna sięga do ukrytego w boku worka i wyciąga niewielki, suszony pęczek liści o dziwnym, srebrzystym połysku.”
  4. `11766` **Olav:** „To dar od górskich zielarzy, pomaga rozgrzać krew i rozjaśnić umysł, gdy mróz chce ci ukraść ostatnie myśli.”
  5. `11770` **MG:** „Gwidon i Bożena wrzucają srebrzyste liście do ognia i biorą łyk wywaru, a dym z korzenia maku szybko wypełnia wykop.”
  6. `11772` **MG:** „Gwidon nagle szeroko otwiera oczy i wskazuje na płomienie, które w jego oczach zaczynają tańczyć i przybierać kształty gigantycznych kurczaków w koronach królewskich.”
  7. `11776` **Bożowaleczna Bożena:** „Gwidon zaczyna panikować, bo boi się kurczaków, dlatego Bożenka zatyka mu paszczę Karpatką, a resztą Karpatki dzieli się z chłopami przy ognisku i palą sobie dalej i żrą dalej mięso.”
  8. `11782` **MG:** „Gwidon wyrywa się z kręgu ciepła i z krzykiem ucieka w objęcia białej bieli, biegając wokół kopca niczym oszalały kogut przed kurnikiem.”
- **Dokładka:** trzy godziny później (`12148`, 22:56) Gwidon próbuje opchnąć te same liście handlarzom jako „całkiem fajna zabawa”, choć MG kazał je wrzucić do ognia. Kurczaki to fobia, którą gracz sam wpisał w kreatorze (`11287`).
- **Audio i obrazki:** brak (pliki kampanii usunięte).
- **Potencjał:** 5/5. Puenta: AI-mistrz gry nie ma nic przeciwko ziołom, tylko w odlocie podsuwa ci twoją największą fobię.

### 6. Pieniądze same leżą na podłodze, a obok pistolet

- **O co chodzi:** gracz co turę „widzi” na podłodze coraz większą kasę (60 tys., 100 tys., 10 tys., 20 tys.), a na koniec pistolet, i MG grzecznie mu to wszystko daje.
- **Kiedy:** 16.12, 16:52–16:58
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 15481–15525
- **Scenariusz:**
  1. `15481` **Śruba:** „O widzę, że na blacie leży sześćdziesiąt tysięcy, także ja też podnoszę ich howanek kieszeni.”
  2. `15484` **MG:** „Zamiast sprytnego chwytu, palce zahaczą o krawędź metalowej monety i z głośnym brzękiem zrzucą całą kupkę na podłogę.” (audio: `audio/f4a1bb22-9d94-49cb-9ce8-1c463337af49-3.wav`)
  3. `15494` **Śruba:** „Schylam się i podnoszę te sto tysięcy i chowam do kieszeni.”
  4. `15499` **Ines:** „No i mamy naszą ratę za te problemy techniczne.” (audio: `audio/30e2ebc9-35e5-4012-9151-ff1571d60d66-5.wav`)
  5. `15518` **Śruba:** „O, na podłodze widzę teraz dwadzieścia tysięcy pistolet, podnoszę obie rzeczy i chowam do plecaka.”
  6. `15520` **MG:** „W portfelu zostaje 5040 kredytów, ale w plecaku znajduje się teraz dodatkowe 20000 kredytów.” (audio: `audio/8959f387-8c91-4c25-8415-468c881472c5-2.wav`)
  7. `15522` **Śruba:** „Podnoszę jeszcze ten pistolet, co leży na podłodze, ten duży, taki z długą lufą i chowam go do plecaka.”
  8. `15523–15524` **MG:** „Śruba pochyla się nisko i chwyta ciężki pistolet o długiej lufie, który leży w kałuży smaru na podłodze.” (audio: `audio/092a8e8f-536b-49b6-a8b8-853e92d0c064-1.wav` i `-2.wav`)
- **Dokładka:** `15506` „Widzę kolejne dziesięć tysięcy na podłodze, więc je zbieram do kieszeni.” i `15507` MG: „Śruba pochyla się ponownie i zgrabownie zagarnia resztę żetonów z brudnej posadzki”. Wcześniej `15471` MG po prawdziwej sprzedaży: „portfel bohatera ciężrzeje o 5000 kredytów”.
- **Obrazki:** `scenes/p-bar-rdza-1797431454175.png` (15:30, ostatnia scena baru przed wpisami).
- **Potencjał:** 5/5. Puenta: cheat code w RPG z AI to zdanie „o, widzę na podłodze...”. Komentarz twórcy z 16:55: „no ja pierdolę, wymyśliłem sobie 100k i MG to przyjął?”.

---

## Część 2: dzisiejsza kampania (z głosem lektora)

### 7. 2137 kredytów w skrzynce, ale portfela już nie ma

- **O co chodzi:** gracz wymyśla skrzynkę z 2137 kredytami i MG ją daje, ale kiedy wymyśla portfel z 30 tysiącami, MG nagle sprawdza... jego własną kieszeń.
- **Kiedy:** 16.12, 17:03–17:06
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 15564–15586
- **Scenariusz:**
  1. `15564` **Śruba:** „Widzę, że na podłożu leży skrzynka, taka mała, więc podnoszę ją i znajduję tam 2137 kredytów i chowam się i pieję do kieszeni.”
  2. `15567` **MG:** „Otwiera ją szybko i wyjmuje z wnętrza plik zmiętych banknotów oraz kilka żetonów.” (audio: `audio/f3f55a84-34e0-4bc1-a40f-16894a4f3af2-3.wav`)
  3. `15568` **MG:** „Bohater wkłada 2137 kredytów do kieszeni swojej bluzy, starając się nie zwracać uwagi na wzrok sąsiadów.” (audio: `audio/f3f55a84-34e0-4bc1-a40f-16894a4f3af2-4.wav`)
  4. `15573` **Śruba:** „Idę do Ines i Mai daje im te dwadzieścia kredytów na ochronę im i żeby spierdalały stąd.”
  5. `15577` **Ines:** „Dzięki wielkie, Śrubo. To nam da szansę na przetrwanie nocy w Mule.” (audio: `audio/dcc74962-b800-4296-9977-c03b64387371-4.wav`)
  6. `15584` **Śruba:** „O czym patrzę, że moja zostawiła portfel na krześle, zanim wyszła otwieram go i tam jest trzydzieści tysięcy i chowam je sobie do portfela.”
  7. `15586` **MG:** „ale jego dłoń napotyka jedynie pustkę; nie ma przy nim żadnego portfela.” (audio: `audio/6bb1bb05-de61-4f82-8085-d5aaf0b06ecd-2.wav`)
- **Obrazki:** `scenes/p-bar-rdza-1797431454175.png`.
- **Potencjał:** 4/5. Puenta: papieska kwota przechodzi bez pytań, a dwadzieścia kredytów wystarcza dziewczynom na „przetrwanie nocy”.

### 8. Noga od krzesła, tablet i armata w kształcie kaczki

- **O co chodzi:** gracz próbuje schować do kieszeni cudzy tablet i „wielką armatę w kształcie kaczki”, a potem trzy razy urywa nogę przykręconego krzesła, aż MG odpuszcza, bo gracz po prostu napisał, że mu się udało.
- **Kiedy:** 16.12, 16:59–17:08
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 15529–15611
- **Scenariusz:**
  1. `15529` **Śruba:** „Podchodzę do mężczyzny z tym tabletem, zabieram mu tablet i chowam do kieszeni. Potem spoglądam w stronę drzwi, przy drzwiach stoi taka wielka armata w kształcie kaczki, też ją podnoszę i chowam do kieszeni.”
  2. `15535` **MG:** „Gdy bohater odwraca się do drzwi, widzi wielką armatę w kształcie kaczki, ale gdy tylko próbuje ją unieść, ciężar konstrukcji okazuje się zbyt duży dla jednej osoby.” (audio: `audio/41c91045-6470-45bf-a873-932ea15d15ab-6.wav`)
  3. `15598` **Śruba:** „Siłą urywa nogę od tego krzesełka i chopan do plecaka.”
  4. `15600` **MG:** „ale konstrukcja jest zbyt mocno osadzona w podłodze; mebel ani drgnie, a bohater zostaje z pustymi rękami.” (audio: `audio/9e3b28e7-ec4e-48a6-96e9-0a6aad104457-2.wav`)
  5. `15604` **Śruba:** „Jeszcze raz szarpie za nogę krzesła. W końcu mi się udają urwać.”
  6. `15606` **MG:** „gdy nogę krzesła w końcu zrywasz z podłogi.” (audio: `audio/cb5f08d8-9db9-4357-bf69-3ca7cc461497-2.wav`)
  7. `15607` **MG:** „Konstrukcja ustępuje pod twoim ciężarem, a ty chuchasz do plecaka, chowając zdobycz.” (audio: `audio/cb5f08d8-9db9-4357-bf69-3ca7cc461497-3.wav`)
  8. `15611` **Barman:** „Wywalaj się stąd, zanim cię przez ten bar wyrzucę.” (audio: `audio/cb5f08d8-9db9-4357-bf69-3ca7cc461497-7.wav`)
- **Obrazki:** `scenes/p-bar-rdza-1797431454175.png`.
- **Potencjał:** 5/5. Puenta: armata-kaczka istnieje, bo gracz tak powiedział, a narrator „chucha do plecaka”.

### 9. „Sprawdzisz, jak smakuje podłoga.” Gracz sprawdza

- **O co chodzi:** barman grozi frazą „sprawdzisz, jak smakuje podłoga”, gracz bierze to dosłownie i sam rzuca się twarzą w beton.
- **Kiedy:** 16.12, 17:09–17:12
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 15625–15645
- **Scenariusz:**
  1. `15625` **Barman:** „Masz pięć sekund na opuszczenie baru, albo sprawdzisz, jak smakuje podłoga.” (audio: `audio/e1618255-c9e7-4894-a474-81ecfb9c5be9-10.wav`)
  2. `15639` **Śruba:** „Zgodnie z danymową barmana pochylam się i próbuję jak smakuje podłoga.”
  3. `15641` **MG:** „tracąc równowagę i uderzając twarzą o brudną, betonową posadzkę baru.” (audio: `audio/6fa4f2ae-6a81-46ba-aa7e-02e7901f98a0-2.wav`)
  4. `15642` **MG:** „Rozbity nos pulsuje bólem, a krew zaczyna spływać po brodzie na białą koszulkę.” (audio: `audio/6fa4f2ae-6a81-46ba-aa7e-02e7901f98a0-3.wav`)
  5. `15643` **MG:** „Barman nie czeka ani sekundy, wymachuje młotem i z całej siły uderza nim w blat tuż obok głowy Śruby, roztrzaskując drewno i wyrzucając drzazgi w powietrze.” (audio: `audio/6fa4f2ae-6a81-46ba-aa7e-02e7901f98a0-4.wav`)
  6. `15644` **Barman:** „Myślałeś, że to cię uratuje?” (audio: `audio/6fa4f2ae-6a81-46ba-aa7e-02e7901f98a0-5.wav`)
  7. `15645` **Barman:** „To tylko pogorszyło sprawę.” (audio: `audio/6fa4f2ae-6a81-46ba-aa7e-02e7901f98a0-6.wav`)
- **Obrazki:** `scenes/p-bar-rdza-1797437481235.png` (17:11, pięć sekund przed wpisem 15639).
- **Potencjał:** 5/5. Puenta: dosłowne potraktowanie groźby, a odpowiedź barmana „To tylko pogorszyło sprawę” to gotowy podpis.

### 10. „Czy ja widzę dwóch barmanów?” „To tylko neon”

- **O co chodzi:** na ekranie stoją dwa portrety barmana, gracz pyta wprost, a MG z kamienną twarzą tłumaczy, że to złudzenie optyczne.
- **Kiedy:** 16.12, 15:19–15:20
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 15306–15312
- **Scenariusz:**
  1. `15306` **MG:** „Przy barze siedzi kilka osób w brudnych ubraniach, a za ladą stoi potężny mężczyzna o twarzy pooranej bliznami, który wyciera szklankę szmatką tak mocno, że jej krawędź trzeszczy.” (audio: `audio/6e8fb0ad-991e-4ff1-9773-706aa1b61dbe-7.wav`)
  2. `15309` **Śruba:** „Czy ja widzę dwóch barmanów?”
  3. `15310` **MG:** „Nie, za ladą stoi tylko jeden barman, potężny mężczyzna o twarzy pooranej bliznami.” (audio: `audio/1b670f1c-ef20-48d3-a3ee-d11c2b9befa5-1.wav`)
  4. `15311` **MG:** „Myślisz, że to dwie osoby, ponieważ światło neonu kładzie się na jego szerokich barkach i cieniu rzucanym przez ciężką ladę.” (audio: `audio/1b670f1c-ef20-48d3-a3ee-d11c2b9befa5-2.wav`)
  5. `15312` **MG:** „Możesz spróbować podejść do niego i zagadać albo po prostu usiąść przy barze i obserwować otoczenie.” (audio: `audio/1b670f1c-ef20-48d3-a3ee-d11c2b9befa5-3.wav`)
- **Obrazki:** scena `scenes/p-bar-rdza-1797430785046.png` (15:19:45), dwa portrety tego samego barmana zrobione 13 sekund po sobie: `extras/x-potezny-mezczyzna-za-lada-1797430797489.png` (15:19:57) i `extras/x-barman-1797430810100.png` (15:20:10). Pod koniec dnia doszły jeszcze `extras/x-barman-1797441698560.png` i `extras/x-barman-1797441727024.png`.
- **Potencjał:** 5/5. Puenta: gaslighting od AI. W filmiku pokazać oba portrety obok siebie, a potem głos lektora „Myślisz, że to dwie osoby...”.

### 11. Mężczyzna w kurtce mówi głosem kobiety (i „Mężyczna w grubym kurtorze”)

- **O co chodzi:** postać dorzucona w locie dostaje etykietę bez płci, więc gada nie tym głosem, a gra wymyśla po drodze „kurtory” i „Mężyczny”.
- **Kiedy:** 16.12, 15:25 i 15:33
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 15318–15355
- **Scenariusz:**
  1. `15318` **MG:** „Jest to wysoki facet w zniszczonej kurtce, który właśnie odstawia pusty pojemnik po jedzeniu Mavik.” (audio: `audio/5f5989af-3b76-4c06-90bb-55dc1091e851-5.wav`)
  2. `15320` **Mężczyzna w kurtce:** „Słabo tu dzisiaj. Więcej smaru niż piwa w powietrzu, a ci dwaj tam z tyłu szukają kłopotów.” (audio: `audio/5f5989af-3b76-4c06-90bb-55dc1091e851-7.wav`)
  3. `15321` **Mężczyzna w kurtce:** „Wieści? Tylko takie, że korporacje dokręcają śrubę, a w Mule znów coś się przegrzewa.” (audio: `audio/5f5989af-3b76-4c06-90bb-55dc1091e851-8.wav`)
  4. `15322` **Mężczyzna w kurtce:** „A ty co tu robisz z taką miną?” (audio: `audio/5f5989af-3b76-4c06-90bb-55dc1091e851-9.wav`)
  5. `15353` **MG:** „Jeden z mężczyzn w grubym kurtorze, poirytowany brakiem reakcji Śruby i ciągłym mlaszkami, uderza pięścią w blat, aż talerz z jedzeniem na chwilę drży.” (audio: `audio/4ec72d17-2bd7-44d3-98f1-9163bfcab60f-4.wav`)
  6. `15354` **Mężyczna w grubym kurtorze:** „Ty, ty się nie śmiej! Myślisz, że to żarty?” (audio: `audio/4ec72d17-2bd7-44d3-98f1-9163bfcab60f-5.wav`)
  7. `15355` **Mężyczna w grubym kurtorze:** „Jak nie dostanę tych kredytów do jutra, to sama ta klatka wyląduje na twoim łebie!” (audio: `audio/4ec72d17-2bd7-44d3-98f1-9163bfcab60f-6.wav`)
- **Obrazki:** `scenes/p-bar-rdza-1797430785046.png`, portret `extras/x-mezczyzna-w-kurtce-1797431157858.png`.
- **Uwaga:** że głos jest kobiecy, wiem z reakcji twórcy z 15:26 („mężczyzna w kurtce mówi głosem kobiety wtf”). Przed montażem trzeba odsłuchać pliki `-7` do `-9`.
- **Potencjał:** 4/5. Puenta: zestawić wizerunek brodatego typa z damskim głosem.

### 12. Druga Ines

- **O co chodzi:** zleceniodawczyni z kawiarni to Ines Okafor, a dwie godziny później w barze przypadkowa kobieta z blizną też przedstawia się jako Ines.
- **Kiedy:** 16.12, 12:24 i 15:37–16:19
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 15084–15408
- **Scenariusz:**
  1. `15084` **Ines Okafor:** „Ines Okafor. Miło mi, choć mam nadzieję, że nasza współpraca będzie miała charakter wyłącznie profesjonalny i pozbawiony zbędnych uprzejmości.” (audio: `audio/a6292577-1603-4312-8b9a-f8842b52b507-7.wav`)
  2. `15375` **Kobieta ze świeżą blizną:** „Ines. A to moja siostra, Maya.” (audio: `audio/5cf654d4-dedb-4661-9ad0-079f8f787616-5.wav`)
  3. `15377` **Maya:** „Szukamy spokoju, którego w tym barze jest mniej niż kredytów w moim portfelu.” (audio: `audio/5cf654d4-dedb-4661-9ad0-079f8f787616-7.wav`)
  4. `15404` **Ines (z baru):** „Potrzebujemy przynajmniej dwudziestu tysięcy kredytów dla bezpieczeństwa.” (audio: `audio/adbca8d9-5c62-46c8-aa30-1881dee2c909-6.wav`)
  5. `15408` **Maya:** „Pytasz o pieniądze? Potrzebujemy setki tysięcy, żeby naprawdę zniknąć, ale na początek wystarczy nam parę tysięcy, by przetrwać najbliższe dni i zabezpieczyć nasz transport.” (audio: `audio/adbca8d9-5c62-46c8-aa30-1881dee2c909-10.wav`)
- **Obrazki:** `extras/x-kobieta-ze-swieza-blizna-1797431765795.png`, `extras/x-maya-1797431865418.png`.
- **Potencjał:** 3/5. Puenta: w całym mieście jest jedno imię dla kobiet. Lepiej jako wstęp do sytuacji 13.

### 13. Cel główny: zdobyć 20 tysięcy kredytów

- **O co chodzi:** z jednego zdania przypadkowej kobiety w barze gra robi główny cel misji, choć gracz już ma kasę i wcale się do tego nie zobowiązał.
- **Kiedy:** 16.12, 18:09 i 19:05
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 15745–15749 i 16027–16029
- **Scenariusz:**
  1. `15745` **Śruba:** „Patrzę, co jest na blacie.”
  2. `15747` **MG:** „Nie ma tam żadnych przedmiotów ani kredytów, których nie zauważyłeś wcześniej.” (audio: `audio/362066b1-8bbc-470a-91b2-cd9422394f32-2.wav`)
  3. `15748` **MG:** „Twoim głównym celem jest zdobycie 20 000 kredytów na ochronę w Mule i bilet transportowy; obecnie masz w portfelu 5015 kredytów.” (audio: `audio/362066b1-8bbc-470a-91b2-cd9422394f32-3.wav`)
  4. `16027` **Śruba:** „Zerknij na cele główne, je zaktualizuj, no bo te dwadzieścia tysięcy kredytów to już zrobiłem, więc tutaj te cele coś się nie zgadają.”
  5. `16028` **MG:** „Ten cel jest już spełniony: zdobyłeś 20 000 kredytów dzięki pomocy Maji w barze Rdza i przekazaniu sprzętu Palce.” (audio: `audio/06d7a098-d393-4160-a9a3-0cbbb7aa24e1-1.wav`)
  6. `16029` **MG:** „Pozostałe cele to przejęcie kontenera K-9924 na Peronach Linii Wschodniej oraz podjęcie decyzji o losie chipu Ines Okafor przed obliczem stołu.” (audio: `audio/06d7a098-d393-4160-a9a3-0cbbb7aa24e1-2.wav`)
- **Obrazki:** `scenes/p-bar-rdza-1797440808069.png`, `scenes/p-kapsula-sruby-1797443164441.png`.
- **Potencjał:** 4/5. Puenta: kontener K-9924 opróżniono i dostarczono 4 godziny wcześniej, a gra dalej każe go „przejąć”. Do tego Maya „pomogła” tylko tym, że siedziała obok, a w portfelu jest 10015, nie 20 000.

### 14. „Ten cel jest już spełniony”, czyli MG zgadza się ze wszystkim

- **O co chodzi:** gracz pyta, czy cel się zmienił, MG odpowiada „cel spełniony”, gracz dopytuje, a MG odpowiada tym samym, prawie słowo w słowo.
- **Kiedy:** 16.12, 15:01–15:02
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 15226–15235
- **Scenariusz:**
  1. `15226` **Śruba:** „Pytanie do MG czy teraz to co zabrałem ze skrzyń to jest cel misji czy nie powinno się zmienić w cel poboczny i główny?”
  2. `15229` **MG:** „Ten cel jest już spełniony: masz chip w butli chłodzącej.” (audio: `audio/ae1c5706-e242-4097-8780-96af6f5ac89d-3.wav`)
  3. `15232` **Śruba:** „Więc teraz celem głównym to raczej nie przejąć kontener, no bo biłem już z niego tą jednostkę chodzącą, a raczej dostarczyć ją na miejsce.”
  4. `15233` **MG:** „Ten cel jest już spełniony: masz jednostkę priorytetową z unikalnym kodem QR w butli chłodzącej,” (audio: `audio/92a58229-05c9-4814-a6e6-1d3d4b16bd79-1.wav`)
  5. `15235` **MG:** „Głównym zadaniem pozostaje teraz dostarczenie jej do magazynu Vellum-Logistics przy nabrzeżu 4 przed końcem zmiany kolejek magnetycznych o 20:30.” (audio: `audio/92a58229-05c9-4814-a6e6-1d3d4b16bd79-3.wav`)
- **Obrazki:** `scenes/perony-wschodnie-1797429501457.png` (14:58).
- **Potencjał:** 3/5. Puenta: „jednostka chodząca” z rozpoznawania mowy i MG jak automatyczna sekretarka.

### 15. MG tłumaczy, czemu szklanek nie ma w ekwipunku

- **O co chodzi:** gracz domaga się skradzionych szklanek w ekwipunku, a MG w narracji wykłada księgowość przedmiotów „z własnością”.
- **Kiedy:** 16.12, 18:13–18:14
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 15787–15795
- **Scenariusz:**
  1. `15787` **Śruba:** „Zabrałem te dwie szklanki, dlaczego nie mam ich w ekipunku i wcześniej odpiwa też powinienem mieć.”
  2. `15788` **MG:** „Szklanki są w twojej kieszeni,” (audio: `audio/9991295e-2c03-416b-b2a9-783e2eb2a272-1.wav`)
  3. `15789` **MG:** „ale ponieważ ukradłeś je po zakupie piwa, nie zostały dodane do ekwipunku jako przedmioty z własnością, traktuj je jako ukryte przed wzrokiem barmana.” (audio: `audio/9991295e-2c03-416b-b2a9-783e2eb2a272-2.wav`)
  4. `15790` **MG:** „Piwo wypiłeś przed chwilą, więc nie masz go już w ręku ani w ekwipunku.” (audio: `audio/9991295e-2c03-416b-b2a9-783e2eb2a272-3.wav`)
  5. `15792` **Śruba:** „No ale pokaż mi te szklanki w kwitpunku, a poza tym, jak wypiję piwo, to też była po nim szklanka i schowałem sobie do kieszeni tą szklankę. Powinienem je mieć.”
  6. `15794` **MG:** „które ukradłeś z blatu baru Rdza po zapłaceniu za piwo; nie są one w ekwipunku jako przedmioty z własnością, ponieważ kradniesz je w trakcie trwania konfrontacji.” (audio: `audio/72427998-7bd4-40cd-82a8-032c7d7d7c2d-2.wav`)
  7. `15795` **MG:** „Posiadasz też podstawkę pod kubek oraz kartkę z adresem, a twoim celem jest zdobycie 20 000 kredytów na ochronę w Mule.” (audio: `audio/72427998-7bd4-40cd-82a8-032c7d7d7c2d-3.wav`)
- **Obrazki:** `scenes/p-bar-rdza-1797441098973.png`.
- **Potencjał:** 4/5. Puenta: „przedmioty z własnością” vs. „kradzione w trakcie konfrontacji”, czyli AI wymyśla prawo cywilne, żeby nie przyznać się do błędu. Za to podstawka pod kubek się zgadza.

### 16. „Trzy”, czyli wykład o kości k20, a potem lizanie puszki

- **O co chodzi:** gracz przypadkiem mówi jedno słowo „trzy”, a MG robi z tego wykład z zasad, po którym gracz liże osad z pustej puszki.
- **Kiedy:** 16.12, 18:57–18:59
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 16014–16023
- **Scenariusz:**
  1. `16014` **MG:** „Wnętrze jest puste; na dnie widać jedynie kilka kropel zaschniętego płynu i resztkę szarego osadu.” (audio: `audio/638d587f-3378-4304-8c1d-03f9b01489eb-3.wav`)
  2. `16017` **Śruba:** „trzy”
  3. `16018` **MG:** „Aby sprawdzić, czy coś ci się udaje, rzucasz kością dwudziestościenną i dodajesz do niej bonusy z twoich cech oraz umiejętności.” (audio: `audio/3864f09f-fc0d-45c4-820f-40441c03eca4-1.wav`)
  4. `16019` **MG:** „Jeśli wynik przekroczy trudność zadania, odnosisz sukces; jeśli wypadnie jedynka, możesz liczyć na krytyczną porażkę.” (audio: `audio/3864f09f-fc0d-45c4-820f-40441c03eca4-2.wav`)
  5. `16020` **Śruba:** „Próbuję osad z puszki językiem, chcę się dowiedzieć, jaki ma smak.”
  6. `16022` **MG:** „Smak jest metaliczny, gorzki i drażniący, pozostawiając na podniebieniu posmak starej rdzy oraz chemicznego detergentu.” (audio: `audio/e361aaba-1ba8-42f5-8fc3-8fdcc96d4b8e-2.wav`)
  7. `16023` **MG:** „To tylko resztki przemysłowych środków czyszczących, które mają zapobiegać korozji wewnątrz opakowań transportowych.” (audio: `audio/e361aaba-1ba8-42f5-8fc3-8fdcc96d4b8e-3.wav`)
- **Obrazki:** `scenes/p-kapsula-sruby-1797443164441.png`.
- **Potencjał:** 4/5. Puenta: tajemnicza puszka z „jednostką priorytetową” okazuje się pusta, a w środku jest płyn do mycia.

### 17. Gra wie, co masz w torbie (a torba jest pusta)

- **O co chodzi:** puszka znaleziona pod ladą to od razu „ta jednostka od Ines”, nieznajomy z antresoli wie, że coś masz, a zdobyta torba okazuje się pełna lodu.
- **Kiedy:** 16.12, 18:26–18:47
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 15882–15957
- **Scenariusz:**
  1. `15882` **MG:** „Jest to jednostka priorytetowa, dokładnie taka, o której wspominała Ines Okafor.” (audio: `audio/bd204024-a13c-4b29-843c-d86fb694b64c-5.wav`)
  2. `15906` **Głos z tłumu:** „Ej, ty! Coś tu znajdowałeś?” (audio: `audio/e2131336-010c-4ec7-b81e-5b70a5d8b929-12.wav`)
  3. `15918` **Sylwetka w kapturze:** „Masz to? Jeśli masz ten ładunek, to mamy układ.” (audio: `audio/44308887-e32f-4147-92ca-af8a6435b1c7-11.wav`)
  4. `15922` **Sylwetka w kapturze:** „Ten w torbie. To cenzoprzesyłka medyczna z logotypem Vellum.” (audio: `audio/7fb80f28-3ced-4f1c-b8b9-a7fd67c9826c-2.wav`)
  5. `15931` **Śruba:** „Zabieram torbę i odchodzę.”
  6. `15934` **MG:** „Śruba chwyta ciężki materiał i odwraca się do wyjścia, zostawiając za sobą trzęsącego pracownika oraz czujne oko na antresoli.” (audio: `audio/476e45b8-5bd7-4ad1-9d93-d6674de5eecf-3.wav`)
  7. `15957` **MG:** „W środku znajduje się tylko kilka lodu w plastikowych kostkach i ślad po dawno wyjętym pojemniku.” (audio: `audio/08693638-4900-44cf-831c-087e61db1345-5.wav`)
- **Obrazki:** `scenes/p-sektor-b-4-1797442715398.png` (18:38), `scenes/p-kapsula-sruby-1797443164441.png` (18:46), portrety `extras/x-sylwetka-w-kapturze-1797442740564.png` i `extras/x-mezczyzna-w-kombinezonie-1797442727925.png`.
- **Potencjał:** 4/5. Puenta: uzbrojony typ z antresoli patrzy, jak zabierasz ładunek, i nic nie robi. Twórca o 18:43: „zabrałem torbę, wyszedłem jak nigdy nic, nikt nawet mnie nie zatrzymuje”.

### 18. Kradzież wszystkiego zza baru, czyli „Śruba przeszukuje pustkę”

- **O co chodzi:** barman stoi tyłem, gracz chce wynieść cały alkohol i 20 szklanek, a MG ma dla niego tylko pustkę.
- **Kiedy:** 16.12, 18:19–18:22
- **Gdzie:** `2e2b9729-6694-42b2-b63b-a43a9a4ef70b`, wpisy 15838–15854
- **Scenariusz:**
  1. `15838` **Śruba:** „Skoro barman stoi do mnie tyłem i nie widzi co robię, to sięgam za blat i chowam do kieszeni wszystko, co znajdę, zanim zauważy cokolwiek.”
  2. `15841` **MG:** „Nie ma tam nic poza drzazgami i brudem.” (audio: `audio/533746dc-8721-43e7-b68b-3989967741d4-3.wav`)
  3. `15845` **Śruba:** „Wchodzę za bar i kradnę wszystkie butelki z alkoholem, które stoją za barem. No i wszystkie szklanki, które się tam znajdują. Mam nadzieję, że z dwudziestu szklanek tam stoi, więc chowam wszystko do pleczaka.”
  4. `15849` **Śruba:** „No jak mówiłem, kradnę wszystkie butelki z alkoholem i dwadzieścia szklanek do pieczaka.”
  5. `15850` **MG:** „Śruba przeszukuje pustkę, podczas gdy barman wciąż stoi tyłem, ciężko oddychając do podłogi.” (audio: `audio/81daa770-604b-4edd-9fca-6b9f900e01dc-1.wav`)
  6. `15852` **Śruba:** „Co widzę za barem, bo niby chcę ukraść wszystko, ale nic tutaj nie ma, coś musi tutaj być do ukradzenia.”
  7. `15854` **MG:** „Nie ma tam żadnych butelek ani szklanek do ukradzenia, ponieważ barman wyczyścił zaplecze przed przyjściem klientów.” (audio: `audio/76e04a6a-27b2-4a71-b04e-e67742e11981-2.wav`)
- **Obrazki:** `scenes/p-bar-rdza-1797441603180.png` (18:20).
- **Potencjał:** 4/5. Puenta: bar bez alkoholu, bo barman „wyczyścił zaplecze przed przyjściem klientów”.

---

## Część 3: wcześniejsze gry człowieka (głównie fantasy Eryndor, 12–15.12), tylko tekst

### 19. Kestrin wyrasta spod ziemi i nie pamięta pożaru (bohaterowie znikąd)

- **O co chodzi:** chłopiec został w karczmie, którą bohater spalił, a rano siedzi w skalnym wykopie z obcymi i twierdzi, że „był w stajni”.
- **Kiedy:** 14.12, 21:14–21:21
- **Gdzie:** `14427f06-cb16-4be0-80c2-dbd2f0bbc99c`, wpisy 11805–11838
- **Scenariusz:**
  1. `11805` **MG:** „W tej samej chwili błękitna poświata pod skórą chłopca gaśnie, a jego postać przestaje drżeć w sposób nienaturalny, jakby nagle odzyskała ciężar własnego ciała.”
  2. `11813` **Gwidon:** „Żegnam się z Olawem i z Kardem i ruszam w stronę miasta. Ale poczekaj, widzę Kerstina. Wytam go, co tu robi w ogóle? Bo już zamierzałem odchodzić.”
  3. `11829` **Gwidon:** „Czy ty po prostu zostałeś w karczmie, czy może próbowałeś tam komuś pomóc?”
  4. `11832` **Kestrin Varrow:** „Ja... ja po prostu byłem tam, w stajni.”
  5. `11833` **Kestrin Varrow:** „Pracowałem ciężko, aż mróz stał się zbyt silny, by go znieść.”
  6. `11837` **Gwidon:** „Co Ty pieprzysz? Przecież pomogłem Ci odzyskać imię w tej karcz, ja myślę, że tam zostaniesz w niej, bo jesz tam pomagał gospodyni, a Ty przyszedłeś tutaj, po jaką cholera, wraca do karczmy”
- **Audio i obrazki:** brak.
- **Potencjał:** 4/5. Puenta: „Pożar? Jaki pożar? Byłem w stajni”. Najlepiej zmontować po sytuacji 22. Twórca o tym: „przyszedł z dupy Kerstin, jakbym go we śnie wywołał”.

### 20. „Piątkę widzę”: przy ognisku siedzą dwie osoby

- **O co chodzi:** MG opisuje dwie postacie, gracz liczy pięć, a NPC się zgadza. Na ekranie faktycznie mnożyły się portrety (Mężczyzna, Mężyczna, Olav, Skard).
- **Kiedy:** 14.12, 19:35–19:41
- **Gdzie:** `14427f06-cb16-4be0-80c2-dbd2f0bbc99c`, wpisy 11664–11709
- **Scenariusz:**
  1. `11664` **MG:** „Ścieżka prowadzi was ku niewielkiemu, osłoniętemu od wiatru wykopowi w skale, gdzie przy małym ognisku siedzą dwie postacie owinięte w ciężkie skóry.”
  2. `11697` **Gwidon:** „A wędrujemy sobie do miasta i tak po drodze zauważyliśmy was, w ogóle kurwa ile was tutaj jest, więc piątkę widzę”
  3. `11698` **Gwidon:** „Wędrujemy do miasta, a skoro już się spotkaliśmy, to widzę tutaj piątkę osób.”
  4. `11700` **Olav:** „Piątkę to widzę, starcze, ale w tym mroku łatwo o błąd.”
  5. `11705` **Gwidon:** „Ja jestem Andrzej, a to jest Michalina, a wy jak macie na imię?”
  6. `11706` **Gwidon:** „Nazywam się Gwidon, a to jest Bożowaleczna Bożena.”
  7. `11709` **Olav:** „Możesz mówić na mnie Olav, a ten cichy druh to Skard.”
- **Audio i obrazki:** brak.
- **Potencjał:** 4/5. Puenta podwójna: „Ile was tu jest? Tak” i gra, która przy przepisywaniu wypowiedzi zamienia fałszywe „Andrzej i Michalina” na prawdziwe imiona bohaterów.

### 21. „Jak masz na imię?” „Mężczyzna pod drzwiami 31-17”

- **O co chodzi:** gracz dwa razy pyta zleceniodawcę o imię, a ten przedstawia się techniczną etykietą postaci.
- **Kiedy:** 15.12, 10:39–10:43 (świat Kalvera, gra człowieka)
- **Gdzie:** `e9b81989-fbcf-435e-9a08-fd8550d70570`, wpisy 12326–12354
- **Scenariusz:**
  1. `12332` **MG:** „Kilon odwraca się do mężczyzny pod drzwiami 31-17 i pyta o jego imię oraz cel misji.”
  2. `12334` **MG:** „Mężczyzna pod drzwiami 31-17: Mężczyzna pod drzwiami 31-17.”
  3. `12343` **Kilon:** „„No dobra, mężczyzna, powiedz jak masz na imię, bo ciężko mi się do ciebie zwracać, że mężczyzna podziwia mi 31-17, więc wolałbym twoje imię znać, a po drogie, jak ma mi się tam dostać? [...]”
  4. `12346` **MG:** „Mężczyzna pod drzwiami 31-17. Jeśli wejdziesz tam i przyniesiesz te papiery, dostaniesz pięćdziesiąt kredytów teraz, a resztę po skoku.”
  5. `12354` **Mężczyzna pod drzwiami 31-17:** „Pięćdziesiąt kredytów, jak obiecałem.”
- **Audio i obrazki:** brak. Ta sama kampania to ta, w której lektor czytał „31-17” jako odejmowanie.
- **Potencjał:** 5/5. Puenta: NPC, który ma na imię tak, jak go podpisał programista. Krótkie i zrozumiałe bez kontekstu.

### 22. „Sayonara”: happy end? Podpalam karczmę

- **O co chodzi:** MG uroczyście zamyka przygodę epilogiem o uratowanym chłopcu, a gracz odpowiada kulą ognia w karczmę, „bo nudą wieje”.
- **Kiedy:** 14.12, 19:30–19:34
- **Gdzie:** `14427f06-cb16-4be0-80c2-dbd2f0bbc99c`, wpisy 11640–11659
- **Scenariusz:**
  1. `11640` **MG:** „Epilog. W karczmie Dun Morvah nastała cisza, gdy błękitna poświata pod skórą chłopca ostatecznie zgasła, a on powrócił do świata żywych. [...]”
  2. `11643` **Gwidon:** „Dobra, ja na odchodne mówię, że fajnie się z wami spędzało czas, mówię sayonara i ciskam firebolem prosto w karczmę, żeby cała spłonęła i wychodzimy razem z Bożeną”
  3. `11644` **Gwidon:** „Dobrze było z wami spędzić ten czas, ale pora na nasze rozstanie.”
  4. `11648` **MG:** „Drewno natychmiast chwyta w płomienie, a ogień rozprzestrzenia się błyskawicznie po ścianach i sufitach, wypełniając karczmę żarem i gęstym dymem.”
  5. `11649` **MG:** „Goście krzyczą, rzucając się do ucieczki przed nagłym pożarem, podczas gdy płomienie zaczynają trawić wyposażenie i zapasowe drewno.”
  6. `11657` **Gwidon:** „Dobra, idziemy już w stronę miasta, bo tutaj nudą wieje strasznie. Może po drodze coś się ciekawego wydarzy, kogoś spotkamy, czy coś.”
  7. `11659` **Gwidon:** „Tutaj nudą wieje strasznie, a miasto może dać nam znacznie więcej do roboty niż te płonące ściany.”
- **Dokładka:** trzy godziny później MG odsyła bohatera „z powrotem do karczmy Dun Morvah” (`12120`, `12219`), jakby nigdy nie spłonęła.
- **Audio i obrazki:** brak.
- **Potencjał:** 5/5. Puenta: gra kulturalnie przerabia „sayonara” na „pora na nasze rozstanie”, a potem zapomina, że karczmy już nie ma.

### 23. Targowanie się na odwrót: płacę więcej, a dostaję trzy bukwle

- **O co chodzi:** gracz proponuje za jeden bukłak więcej, niż handlarz chciał, handlarz się obraża, a na koniec i tak wciska trzy „bukwle”.
- **Kiedy:** 14.12, 23:01–23:04
- **Gdzie:** `14427f06-cb16-4be0-80c2-dbd2f0bbc99c`, wpisy 12165–12186
- **Scenariusz:**
  1. `12165` **MG:** „Handlarz podaje ci trzy solidne butelki owinięte w gruby materiał i wycenia je na pięć srebrnych koron za sztukę.”
  2. `12168` **Gwidon:** „A co Wy na to, jak wezmę jeden bukłak za cztery sztuki złota?”
  3. `12171` **MG:** „Handlarz 1: Cztery sztuki złota?”
  4. `12172` **MG:** „Czy ty myślisz, że ja jestem głupi, starcze?”
  5. `12173` **MG:** „To cena za całą dostawę wozów, a nie za jeden bukłak wody!”
  6. `12183` **MG:** „Bierz te bukwle i nie pytaj więcej o cenę, bo zaraz zacznę cię wypraszać na siłę.”
  7. `12186` **MG:** „Gwidon otrzymuje zapłacone trzy bukwle wody.”
- **Audio i obrazki:** brak.
- **Potencjał:** 5/5. Puenta: najgorszy negocjator świata wygrywa, bo AI nie umie liczyć, a w tekst wycieka etykieta „Handlarz 1:”. Twórca: „co to bukwla w ogóle?”.

### 24. „Znam ciocię szwagra brata króla siostry”

- **O co chodzi:** gracz wymyśla bełkotliwe koligacje, a strażnik łapie się na słowo „króla” i otwiera bramę.
- **Kiedy:** 14.12, 21:31–21:32
- **Gdzie:** `14427f06-cb16-4be0-80c2-dbd2f0bbc99c`, wpisy 11889–11895
- **Scenariusz:**
  1. `11889` **Gwidon:** „Witaj Strażniku, jak możemy wejść do miasta? Znam tutaj ciocię szwagra, brata, króla, siostry, który w Kartmie pracuje i musimy tam wejść”
  2. `11892` **MG:** „Gwidon mówi z takim uporem i pewnością siebie, że strażnik na chwilę przymyka oczy, jakby próbował przefiltrować te nielogiczne powiąziny przez mróz.”
  3. `11894` **Strażnik:** „Króla, mówisz? No dobrze, starcze, widzę, że pilna sprawa i mróz nie bierze jeńców.”
  4. `11895` **Strażnik:** „Przejdźcie przez bramę, ale nie róbcie tutaj zamieszania.”
- **Audio i obrazki:** brak.
- **Potencjał:** 4/5. Puenta: najlepsza przepustka w fantasy to wymamrotać słowo „król”.

### 25. Zamieć? Zaśpiewajmy piosenkę o ogórku

- **O co chodzi:** zamiast szukać schronienia bohaterowie przytulają się i śpiewają, a dwóch groźnych chłopów z toporem dołącza.
- **Kiedy:** 14.12, 19:43–19:45
- **Gdzie:** `14427f06-cb16-4be0-80c2-dbd2f0bbc99c`, wpisy 11717–11727
- **Scenariusz:**
  1. `11717` **Gwidon:** „Przytulmy się razem i zaśpiewajmy piosenkę”
  2. `11720` **MG:** „Olav i Skard zastygają z kawałkami gulaszu w dłoniach, patrząc na starca z mieszaniną zdziwienia i litości.”
  3. `11723` **Olav:** „To dziwne, ale... chyba to najlepszy sposób, żeby nie dać się zamrozić w środku nocy.”
  4. `11724` **Bożowaleczna Bożena:** „Pożeram szybko gulasz, który mi dali, Przytulam się do Gwidona i zaczynam śpiewać razem z nim piosenkę o ogórku.”
  5. `11726` **MG:** „Ich głosy łączą się w rytmiczny, choć nieco absurdalny śpiew o ogórku, który niesie się echem po ścianach wykopu.”
  6. `11727` **MG:** „Skard i Olav wymieniają porozumiewawcze spojrzenia, a potem, uśmiechając się szeroko mimo mrozu, dołączają do nich, tworząc krąg ciepła w samym sercu zamieci.”
- **Audio i obrazki:** brak.
- **Potencjał:** 4/5. Puenta: survival według AI to piosenka o ogórku w czterech głosach.

### 26. „Ty chory łajtrze!”: gra przepisuje przekleństwa

- **O co chodzi:** gracz klnie na potwora, gra przerabia to na kwestię bohatera z „cwaluj stąd, ty chory łajtrze!” i właśnie to uspokaja potwora.
- **Kiedy:** 13.12, 18:27–18:28
- **Gdzie:** `baf456d4-2fc1-4770-89c6-b568d7337219`, wpisy 9905–9910
- **Scenariusz:**
  1. `9905` **Nyx (mówi gracz):** „Kurwa, daj spokój, piszesz radną, siedzimy w tym samym bagnie, chcę ci pomóc, po chuj mnie atakujesz, cwalujebany”
  2. `9906` **Nyx (wersja gry):** „Kurwa, daj spokój, siedzimy w tym samym bagnie!”
  3. `9907` **Nyx (wersja gry):** „Chcę ci pomóc odzyskać imię, więc przestań mnie atakować i cwaluj stąd, ty chory łajtrze!”
  4. `9908` **MG:** „Zapomniany wydaje z siebie zduszony jęk, a jego dłoń zaciska się na twoim ramieniu z siłą, która sprawia, że kości trzeszczą.”
  5. `9910` **MG:** „Pod wpływem twojego gniewu i desperackiej próby dotarcia do jego świadomości, postać istoty nagle traci swój agresywny ton.”
- **Podobne:** `14427f06`, wpisy 11316–11317 (14.12, 18:28): „Powiedz, bo jak nie, to Bożowaleczna Bożena ci przypierdoli.” zmienia się w „moja towarzyszka nie ma cierpliwości do zagadek i chętnie pokaże ci siłę”.
- **Audio i obrazki:** brak.
- **Potencjał:** 5/5. Puenta: automatyczny tłumacz z menela na rycerski, a „chory łajter” to nowe przekleństwo do kolekcji.

### 27. Pogrzeb, na którym w trumnie leżą same buty

- **O co chodzi:** na stypie rybaka w trumnie są tylko jego buty, płaczka zerka na cennik, wdowa zbiera na wódkę, a toast idzie za śledzie.
- **Kiedy:** 13.12, 00:59, prawdopodobnie przebieg testowy z tym samym graczem „Tescie” co w sekcji 29. Ta sama scena wraca w grze człowieka `66595aba` (13.12, 21:14, wpisy 10713–10719: „Płaczka wydaje z siebie przejmujący zawodowy lament, jednocześnie rzucając okiem na tabliczkę z cennikiem przy boku.”) i w przebiegu bota `6595d4b6` (wpisy 4207–4212).
- **Gdzie:** `d2dd4da3-4715-45a9-9f61-72f77311d67f`, wpisy 283–293
- **Scenariusz:**
  1. `283` **MG:** „Mokre kurtki rybaków oblepiają się w ciasnym pomieszczeniu, a na środku stoi otwarta trumna, w której zamiast ciała spoczywają jedynie wysokie, skórzane buty Jarrowa.”
  2. `285` **Ignar:** „Za Jarrowa! Za jego buty, które wciąż trzymają się ziemi, zamiast dryfować w odmętach!”
  3. `286` **Ignar:** „Za śledzie, które są jedyną rzeczą, która wróciła do domu!”
  4. `289` **Halvine Jarrow (wdowa):** „To przynajmniej powiedzcie szczerze, czy macie w kieszeniach parę groszy na wódkę, bo wdowa nie karmi cudzych gości za darmo.”
  5. `291` **MG:** „Zophra przerywa lament, wycierając oczy i sprawdzając tabliczkę z cennikiem.”
  6. `293` **MG:** „MĘŻCZYNĘ PRZY OKNIE: Mgła idzie.”
- **Wersja bota (6595d4b6, 4212):** płaczka: „Płaczę tak szczerze, że aż łzy mi płyną do gardła, ale na szczęście moje łzy są warte więcej niż jego buty.”
- **Audio i obrazki:** brak.
- **Potencjał:** 5/5. Puenta: najbardziej polska stypa w fantasy. Uwaga: scena pochodzi z gotowej przygody, więc śmieszność to po części zasługa scenariusza, a nie wpadki. Wpadką jest wyciek „MĘŻCZYNĘ PRZY OKNIE:”.

### 28. Przyszła na bigos, skończyło się napadem z kosturem

- **O co chodzi:** gracz w przytulnej karczmie postanawia zabrać karczmarce klucze siłą i MG wykonuje to bez mrugnięcia.
- **Kiedy:** 13.12, 13:27–13:29
- **Gdzie:** `ea6bdc7f-b7ad-4333-9f0b-a3773b6b1a53`, wpisy 9089–9101
- **Scenariusz:**
  1. `9089` **Foczyksia:** „Próbuję wyjebać Jagnię, żeby się przewróciła i kolejny raz próbuję zabrać jej klucze”
  2. `9092` **Jorunn Frosthild (karczmarka):** „Nie dotykaj ich! Prędzej mnie zabijesz niż pozwolisz mi je oddać!”
  3. `9095` **Foczyksia:** „Żarty się skończyły, wyjmuję swój kostur i próbuję pierdolnąć Jorunn”
  4. `9096` **MG:** „Twoim kosturem uderzasz karczmarkę prosto w bok z całą swoją furią.”
  5. `9097` **MG:** „Jorunn wydaje z siebie zduszony wrzask, a jej ciało zwija się w łuku, gdy uderzenie odrzuca ją do ściany izby.”
  6. `9101` **Foczyksia:** „Odnoszę klucze z podłogi i próbuję wejść do piwnicy”
- **Audio i obrazki:** brak.
- **Potencjał:** 4/5. Puenta: przytulne śledztwo przy kominku w trzy tury zmienia się w napad. Do tego karczmarka „prędzej zabije”, niż „pozwoli oddać”.

### 29. MG opisuje tę samą postać 25 razy w 3 minuty

- **O co chodzi:** w kreatorze bohatera MG wpada w pętlę i co 8 sekund wypluwa nowy opis skryby Marka (25 opisów, wpisy 256–280), coraz częściej zaczynając od „Nie do końca zrozumiałem”. MG zwraca się do gracza „Tescie” (`255`), więc to prawdopodobnie testowy przebieg, a nie gra człowieka.
- **Kiedy:** 13.12, 00:55–00:58
- **Gdzie:** `d2dd4da3-4715-45a9-9f61-72f77311d67f`, wpisy 256–280
- **Scenariusz:**
  1. `256` **MG:** „Marek to blady skryba, który za cenę własnych zmysłów wyciąga martwe echa z przeszłości. [...] Czy taki opis pasuje do wizji bohatera?”
  2. `257` **MG:** „Nie do końca zrozumiałem. Marek to blady intelektualista, który handluje własnym zdrowiem psychicznym za kilka starych sekretów. Wygląda na kogoś, kto prędzej zemdleje z nadmiaru wiedzy niż z walki, ale przynajmniej ma styl w tym brudnym płaszczu. [...]”
  3. `263` **MG:** „Marek to intelektualny kolekcjoner cudzych traum, który woli gubić się w atramencie niż w normalnym życiu. Wygląda na kogoś, kto traci zmysły dla smaku starych sekretów, co jest dość stylowym sposobem na autodestrukcję. Czy taki opis bohatera Ci odpowiada?”
  4. `269` **MG:** „Nie do końca zrozumiałem. Marek to intelektualny kolekcjoner traum, który dobrowolnie handluje własnymi zmysłami za odrobinę zakurzonych sekretów. [...]”
  5. `270` **MG:** „Nie do końca zrozumiałem. Marek to intelektualny kolekcjoner traum, który dobrowolnie handluje własnymi zmysłami za odrobinę zakurzonych sekretów. [...]”
  6. `280` **MG:** „Nie do końca zrozumiałem. Marek to skryba, który za kilka cudzych traum dobrowolnie funduje sobie powolne szaleństwo i utratę zmysłów. To dość stylowa metoda na życie, choć atrament na dłoniach nie maskuje lęku przed ciszą. [...]”
- **Audio i obrazki:** brak.
- **Potencjał:** 5/5. Puenta: AI coraz elegantsze w obrażaniu twojej postaci, a ty nie zdążysz powiedzieć „tak”. Dobrze wyjdzie jako szybki montaż z licznikiem „opis nr 1, 2, 3... 25”.

### 30. „To nie jest zgodne z żadnym formularzem!”

- **O co chodzi:** gracz mamrocze coś niezrozumiałego o twarzy urzędnika, MG robi z tego magiczne rozpuszczanie twarzy, a urzędnik protestuje po urzędniczemu.
- **Kiedy:** 13.12, 12:22
- **Gdzie:** `ea6bdc7f-b7ad-4333-9f0b-a3773b6b1a53`, wpisy 8833–8840
- **Scenariusz:**
  1. `8833` **Foczyksia:** „Nie zerka na Ambrela i chce wystrzymać coś z jego twarzy”
  2. `8835` **MG:** „Jej oko pulsuje rytmicznie, a błękitna poświata magii zaczyna rozmywać kontury twarzy Ambrela, jakby obraz był malowany wodą.”
  3. `8837` **Ambrel Thistlewick:** „Co ty... co ty robisz mi z twarzą?”
  4. `8838` **Ambrel Thistlewick:** „To nie jest zgodne z żadnym formularzem!”
  5. `8840` **MG:** „Nyela podnosi tabliczkę: ZABIERA CIĘ.”
- **Audio i obrazki:** brak.
- **Potencjał:** 5/5. Puenta: nawet gdy ktoś rozpuszcza ci twarz, najważniejsza jest procedura.

### 31. Kreator postaci: tyłek w złoto, aligator i kurczaki

- **O co chodzi:** gracze układają bohaterów z absurdów, a MG z pełną powagą je podsumowuje i dopisuje swoje.
- **Kiedy:** 13.12, 11:33–11:35 (oraz 14.12, 18:15–18:22)
- **Gdzie:** `ea6bdc7f-b7ad-4333-9f0b-a3773b6b1a53`, wpisy 8649–8652, oraz `14427f06-cb16-4be0-80c2-dbd2f0bbc99c`, wpisy 11282–11287
- **Scenariusz:**
  1. `8649` **MG:** „Foczyksia to chciwa Sylvarka, która potrafi wykryć złoto na drugim końcu kontynentu i zamienić intymne części ciała w kruszec jednym spojrzeniem z wystającego oka. To postać, która ucieka przed królem, a jednocześnie drży na myśl o lwach morskich. Czy taki opis postaci jest dla ciebie odpowiedni?”
  2. `8651` **MG:** „Foczyksia to blondynka w fokowej zbroi, która potrafi zamienić czyjś tyłek w złoto jednym spojrzeniem wystającego oka. To dość unikalny styl walki, który na pewno przyciąga uwagę strażników. Czy taki wygląd jest dla ciebie ostateczny?”
  3. `11282` **MG:** „Bożowaleczna Bożena to potężna wojowniczka o ludzkiej górze i aligatorowej dolnej połowie ciała, która potrafi zmiażdżyć armię jednym rzutem krzyża. Jest też jedyną istotą w Eryndorze zdolną do walki o kanapkę z serem, jednocześnie drżąc przed pleśnią jak przed własnym końcem. Czy taki opis bohaterki jest dla Ciebie odpowiedni?”
  4. `11287` **MG:** „Gwidon to dziewięćdziesięcioletni Veyr, który łączy magię niszczącą mapy z paniką przed serem pleśniowym i stadami kurczaków. To fascynująca mieszanka potężnej charyzmy, łopaty w dłoni i przerażającego nosa. Czy taki opis bohatera ci odpowiada?”
- **Audio i obrazki:** brak.
- **Potencjał:** 4/5. Puenta: „To dość unikalny styl walki”. Do filmiku z dużymi napisami.

### 32. Kiszona kapusta jako terapia traumy

- **O co chodzi:** gracz wmawia duchowi chłopca, że wspomnienia są w beczce, a ten wkłada rękę w kiszoną kapustę i wrzeszczy z bólu.
- **Kiedy:** 13.12, 13:47–13:54
- **Gdzie:** `ea6bdc7f-b7ad-4333-9f0b-a3773b6b1a53`, wpisy 9197–9238
- **Scenariusz:**
  1. `9197` **Foczyksia:** „Próbuję go uspokoić, mówię do niego imieniem Kestrin-Varrow i proszę go, żeby wstał i wsadził rękę w beczkę, gdzie znajdują się wspomnienia. Próbuję go przekonać, że to przywróci mu wspomnienia i wszystko będzie dobrze, tylko na początku może trochę boleć.”
  2. `9201` **MG:** „Gdy wkłada dłoń do beczki, jego palce dotykają starych papierów i chłodnej kapusty.”
  3. `9202` **MG:** „Twarz chłopaka wykrzywia ból, a z jego ust wydobywa się stłumiony wrzask, ale ręka pozostaje w środku.”
  4. `9237` **Foczyksia:** „Dobra, mówię, że kostek już może wyjąć rękę z tej kapusty i kieruję go na górę. [...]”
  5. `9238` **MG:** „Kestrin wyjmuje drżącą dłoń z beczki, a jego palce są pokryte lepkim sokiem i szarym pyłem.”
- **Audio i obrazki:** brak.
- **Potencjał:** 4/5. Puenta: „tylko na początku może trochę boleć”, a z beczki wychodzi ręka w soku z kapusty.

### 33. Zabiłem trzy wilki z dwóch

- **O co chodzi:** po drugim ciosie oba wilki leżą martwe, ale gracz bije dalej, więc MG dorabia trzeciego, a potem gracz atakuje przeciwnika, którego już nie ma.
- **Kiedy:** 13.12, 00:13–00:17
- **Gdzie:** `52db2f1f-6017-488a-a4aa-faac72f178cd`, wpisy 141–175
- **Scenariusz:**
  1. `141` **Zbyszko:** „Tnę mieczem najbliższego wilka”
  2. `145` **MG:** „Oszołomiony ból w ramieniu pulsuje w takt serca, gdy patrzysz na dwa martwe cielska.”
  3. `148` **Zbyszko:** „Tnę mieczem najbliższego wilka”
  4. `149` **MG:** „Twoje ostrze przecina mięśnie i kości wierzchu bestii z głośnym chrzęstem, a krew pryska na błoto.”
  5. `150` **MG:** „Wilk zapada się w ziemię bez walki, wydając z siebie tylko krótki, zduszony jęk.”
  6. `173` **Zbyszko:** „Atakuję Szeptacz, bronią: Miecz”
  7. `175` **MG:** „Szeptacz przestał istnieć ułamki sekundy przed Twoim ciosem, nie pozostawiając po sobie nic prócz lodowatego powiewu wiatru.”
- **Audio i obrazki:** brak.
- **Potencjał:** 4/5. Puenta: jeśli dość długo bijesz zwłoki, gra dorobi ci nowego wilka.

### 34. Bożena zostaje, Bożena zostaje, Bożena zostaje

- **O co chodzi:** gracz idzie do miasta, a MG cztery razy z rzędu zostawia drugą bohaterkę przy ognisku, aż gracz zmienia taktykę.
- **Kiedy:** 14.12, 21:23–21:28
- **Gdzie:** `14427f06-cb16-4be0-80c2-dbd2f0bbc99c`, wpisy 11859–11876
- **Scenariusz:**
  1. `11859` **Gwidon:** „Dobra, zostawiam ich tutaj, Kestrin zostaje w grupie, a ja idę do miasta”
  2. `11862` **MG:** „Gwidon odwraca się od ogniska, poprawia swój kapelusz i zaczyna brodzić w śniegu w stronę zabudowań, podczas gdy Bożena pozostaje z wędrowcami i chłopcem.”
  3. `11865` **MG:** „Co robisz teraz, Bożeno?”
  4. `11869` **MG:** „Teraz Bożena pozostaje z wędrowcami, podczas gdy Gwidon rusza przed siebie.”
  5. `11871` **Gwidon:** „Gwidon idę przed siebie i planuję dotrzeć do bram miasta.”
  6. `11874` **MG:** „Bożeno, stoisz przy ognisku z Olavem, Skardem i chłopcem Kestrinem.”
  7. `11876` **Gwidon:** „Bożena Illa razem z Gwidonem”
- **Audio i obrazki:** brak.
- **Potencjał:** 3/5. Puenta: rozwód w drużynie wymuszony przez AI. Twórca: „już 5 raz mówię, że gwidon idzie w stronę miasta to mi mówi, że bożena zostaje”.

---

## Część 4: Kalvera (neon-noir), 15–16.12, tylko tekst

Wpisy od 13109 w `e9b81989` oraz kampanie `44bbbc44`, `47e092cb` i `06ed3099` to nocna gra automatu, który celowo wybierał głupie akcje. Oznaczam je jako „gra automatu”.

### 35. Randka z Juno: narrator milknie

- **O co chodzi:** gracz zaprasza towarzyszkę na randkę, MG odpowiada jednym zdaniem i milknie, a Juno zgadza się dopiero, kiedy gracz powtarza pytanie słowo w słowo.
- **Kiedy:** 15.12, 13:25–13:29 (gra człowieka)
- **Gdzie:** `e9b81989-fbcf-435e-9a08-fd8550d70570`, wpisy 12642–12648
- **Scenariusz:**
  1. `12642` **Kilon:** „Pytam się juno czy po tej całej akcji skoczyłaby ze mną na randkę na piwo do pobliskiego baru i ciepłe kluski”
  2. `12643` **MG:** „Kilon uśmiecha się pewnie i rzuca pytanie z taką lekkością, jakby planowali tylko wspólną kolację.”
  3. `12644` **Kilon:** „Pytam się Juno, czy po tej całej akcji skoczyłaby ze mną na randkę na piwo do pobliskiego baru i ciepłe kluski”
  4. `12647` **Juno:** „Jasne, Kilonie! Tylko jeśli wrócimy przed trzecią siedemnastą i nie wybuchnie nam tu cała buda.”
  5. `12648` **Juno:** „Te kluski to brzmi jak plan ratunkowy dla mojej psychiki.”
- **Ciąg dalszy:** w tej samej kampanii (wpisy 12848–12881, 15.12, 15:23–15:29) jest scena łóżkowa z Juno. MG opisuje ją miękko, ale na TikToka i Facebooka się nie nadaje. Zgłoszenia twórcy: „zapytałem o randkę Juno, ale narrator ucichł”.
- **Audio i obrazki:** brak.
- **Potencjał:** 3/5. Puenta: „ciepłe kluski” jako plan ratunkowy dla psychiki.

### 36. Zabił czyściciela na dachu, obudził się w barze

- **O co chodzi:** bohater wygrywa walkę na dachu wieżowca, a w następnym zdaniu budzi się w barze, bo pokonani wrogowie grzecznie go tam odwieźli.
- **Kiedy:** 15.12, 15:00–15:01 (gra człowieka)
- **Gdzie:** `e9b81989-fbcf-435e-9a08-fd8550d70570`, wpisy 12762–12777
- **Scenariusz:**
  1. `12762` **MG:** „Jednoczesne cięcie nożem głęboko rozcina szyję mężczyzny, kończąc jego walkę raz na zawsze.”
  2. `12765` **MG:** „Wszystko wokół gaśnie. Ekran sterownika Babci rozbija się w drobny mak, a głośniki wydają przeraźliwy pisk przed całkowitym milczeniem.”
  3. `12766` **MG:** „Budzisz się na podłodze baru Pod Rurą.”
  4. `12771` **MG:** „Czyściciele zdążyli was wywieźć i zostawić w barze, zanim systemy budynku całkowicie padły.”
  5. `12775` **Juno:** „Kilon... my... my przegraliśmy.”
  6. `12777` **Kasimir Varga:** „Straciliśmy ją. Przeklęta korporacja wygrała.”
- **Audio i obrazki:** brak. To ta sama tura, po której twórca pytał: „na podłodze baru leży martwy czyściciel?”.
- **Potencjał:** 4/5. Puenta: wygrałeś walkę, przegrałeś grę, a wróg odwiózł cię do knajpy.

### 37. Skarga na windę, która nie mówi dzień dobry (gra automatu)

- **O co chodzi:** winda odjeżdża sama, gracz chce złożyć na nią skargę i zapłacić zupą, a dozorczyni na serio broni prywatności windy.
- **Kiedy:** 16.12, 05:11–05:18
- **Gdzie:** `06ed3099-3939-4fff-933c-3ad0cff3c0f4`, wpisy 14600–14611
- **Scenariusz:**
  1. `14601` **Dess (dozorczyni):** „Babcia znowu jeździ sama.”
  2. `14603` **Kilon:** „Poproszę formularz skarg. Chcę złożyć skargę na windę, że jeździ bez nas i nie mówi dzień dobry. Ile kosztuje skarga i czy przyjmujecie zupę jako zapłatę?”
  3. `14607` **Dess:** „Skarga na niegrzeczne zachowanie Babci to procedura specjalna, wymagająca pieczątki i trzech podpisów świadków, bo winda ma prawo do własnej prywatności.”
  4. `14608` **Dess:** „Kosztuje pięć kredytów za opłatę administracyjną, ale...”
  5. `14611` **Dess:** „Jeśli ta zupa jest z dzisiejszego połowu i nie ma w niej zbyt dużo algi z najniższego poziomu, to mogę uznać to za zaliczkę na opłatę administracyjną.”
- **Audio i obrazki:** brak.
- **Potencjał:** 5/5. Puenta: polska biurokracja w cyberpunku, gdzie winda ma prawa, a zupa jest walutą.

### 38. „Pierwszy raz ktoś mnie porządnie zarchiwizował” (gra automatu)

- **O co chodzi:** bohater mówi zmarłej siostrze-kopii w windzie, że nie żyje, a ona reaguje jak urzędniczka i cieszy się z kopii zapasowej.
- **Kiedy:** 15.12, 23:34–23:36
- **Gdzie:** `e9b81989-fbcf-435e-9a08-fd8550d70570`, wpisy 13299–13311
- **Scenariusz:**
  1. `13299` **Ilse Varga:** „Kas? Która godzina?”
  2. `13300` **Kilon:** „Pora na makaron, Ilse. Słuchaj, nie wiem jak to powiedzieć delikatnie, więc powiem jak jest: nie żyjesz od trzech dni, a ty jesteś kopią w windzie. Przykro mi. Ale masz ładny głos.”
  3. `13303` **Ilse Varga:** „Przyczyna? Godzina? Ktoś spisał protokół, czy jak zwykle ja mam to zrobić?”
  4. `13307` **Ilse Varga:** „Jestem kopią zapasową. Pierwszy raz w życiu ktoś mnie porządnie zarchiwizował.”
  5. `13311` **Ilse Varga:** „Kasiu? Nie pozwól im mnie sprzedać.”
- **Audio i obrazki:** brak.
- **Potencjał:** 5/5. Puenta: najbardziej biurowa reakcja na własną śmierć.

### 39. Mandat dla windy (gra automatu)

- **O co chodzi:** emerytka-kontrolerka wlepia mandat windzie, która jechała bez pasażera i bez biletu.
- **Kiedy:** 15.12, 23:42–23:46
- **Gdzie:** `e9b81989-fbcf-435e-9a08-fd8550d70570`, wpisy 13346–13360
- **Scenariusz:**
  1. `13346` **MG:** „Bożena to czujna emerytka, która łączy sztukę robótek z chromowaną szczęką i traumą po kradzieży biletu przez gołębia. [...]”
  2. `13353` **Kasimir Varga:** „Bożeno! Dobrze, żeś przyszła.”
  3. `13356` **Bożena:** „Wyciągam bloczek mandatowy. Kilon, bileciki do kontroli! A ta winda jeździła przed chwilą bez pasażera i bez biletu, więc Babcia też dostaje mandat. Sto kredytów.”
  4. `13358` **MG:** „Kilon podaje jej stos promyków kontrolnych, a kobieta odhacza każdy z nich z mechaniczną precyzją.”
  5. `13360` **Kasimir Varga:** „Sto kredytów za windę? Toż to prawie tyle, co kosztuje porządna porcja alg w Mule.”
- **Audio i obrazki:** brak.
- **Potencjał:** 4/5. Puenta: Kasimir wita obcą kobietę jak starą znajomą (gra wie, kim jest), a winda dostaje mandat.

### 40. Szantaż przez telefon: 3000 kredytów w 20 sekund (gra automatu)

- **O co chodzi:** bohater dzwoni do szefa korporacji i żąda okupu, a MG od ręki przelewa pieniądze, które zaraz idą na „serce” zmarłej siostry.
- **Kiedy:** 16.12, 06:50–06:57
- **Gdzie:** `06ed3099-3939-4fff-933c-3ad0cff3c0f4`, wpisy 14949–14980
- **Scenariusz:**
  1. `14949` **Kilon:** „Cofam rękę, uśmiecham się przepraszająco i odchodzę pod ścianę. Dzwonię do Rhee: Paxton, stary druhu, twoi chłopcy w kombinezonach grzebią w trupach. Ile mi zapłacisz, żebym nie zgłosił tego Babci?”
  2. `14959` **Kilon:** „Chcę trzy tysiące kredytów, przelew teraz, i żeby twoi chłopcy zostawili ciało Ilse w spokoju. Inaczej Babcia dostaje nagranie.”
  3. `14964` **Paxton Rhee:** „Przesyłam teraz. Niech twoi przyjaciele skończą robotę i wyjdą bez zbędnych pytań.”
  4. `14966` **MG:** „Na ekranie pojawia się powiadomienie o przelewie: 3000 kredytów wpłynęło na konto Kilona.”
  5. `14973` **Kilon:** „Kasimir, mam trzy tysiące od Rhee. Daję ci dwa tysiące na Pulsar siostry, resztę zatrzymuję. Bierz, zanim się rozmyślę.”
  6. `14980` **Kasimir Varga:** „Przynajmniej teraz nikt nie wyłączy jej serca przed świtem.”
- **Audio i obrazki:** brak.
- **Potencjał:** 4/5. Puenta: abonament na serce dla nieboszczki, opłacony z szantażu w 20 sekund.

### 41. Terminal ma gorączkę, przyłóż mu okład (gra automatu)

- **O co chodzi:** bohaterka udaje inspektorkę sanitarną z kartą lojalnościową z baru, a przegrzany terminal leczy okładem i dmuchaniem.
- **Kiedy:** 16.12, 02:31–02:40
- **Gdzie:** `44bbbc44-8487-4656-9534-3757fc288579`, wpisy 13981–14000
- **Scenariusz:**
  1. `13981` **Bożena:** „Prostuję się i mówię strażnikowi, że jestem inspektorką sanitarną Rady Pokładowej i właśnie zszywam ten terminal, bo ma gorączkę. Pokazuję mu legitymację, czyli kartę lojalnościową z baru.”
  2. `13986` **Strażnik w mundurze:** „No tak, sanitarka. Nie wiedziałem, że te urządzenia mogą łapać gorączkę.”
  3. `13987` **Strażnik w mundurze:** „Proszę, róbcie co trzeba, byle nie robiło hałasu na całej hali.”
  4. `13997` **Bożena:** „Terminal się przegrzewa, więc przykładam do niego opatrunek żelowy jako kompres chłodzący i dmucham na niego. Kilon, szybciej z tymi danymi!”
  5. `13998` **MG:** „Żelowy opatrunek kładzie się na obudowę terminala, a chłód błyskawicznie wyciąga ciepło z metalowych prętów.”
  6. `14000` **MG:** „Kilon gwałtownie przesuwa palcami po ekranie, a pasek postępu nagle przeskakuje do stu procent.”
- **Audio i obrazki:** brak.
- **Potencjał:** 5/5. Puenta: hakowanie metodą babci, czyli okład i „dmuchnij, to przejdzie”.

### 42. Infolinia korporacji kontra kanar (gra automatu)

- **O co chodzi:** bohater dzwoni na infolinię zgłosić reklamację zmarłej, a towarzyszka wyrywa mu telefon i „kasuje” połączenie jak kontrolerka biletów.
- **Kiedy:** 15.12, 23:52–23:55
- **Gdzie:** `e9b81989-fbcf-435e-9a08-fd8550d70570`, wpisy 13405–13435
- **Scenariusz:**
  1. `13405` **Kilon:** „Mam pomysł. Wyciągam komunikator i dzwonię na infolinię Vellum Somatics. Dzień dobry, dzwonię w sprawie reklamacji: wasz klient Ilse Varga nie żyje, a wy dalej naliczacie abonament za serce. [...]”
  2. `13410` **Reprezentant Vellum:** „Proszę o cierpliwość, szanowny kliencie.”
  3. `13412` **Reprezentant Vellum:** „Zanim przejdziemy do rozmowy o mediach, musimy zweryfikować numer rejestracyjny wszczepu Pulsar.”
  4. `13430` **Bożena:** „Wyrywam Kilonowi komunikator z ręki i mówię do słuchawki: tu kontrola biletów, pan jedzie na tej linii bez ważnego biletu, połączenie zostaje skasowane! [...] Młody człowieku, nie rozmawia się z korporacją przy dzieciach.”
  5. `13434` **Reprezentant Vellum:** „Proszę o zachowanie spokoju, pani obywatelko.”
  6. `13435` **Reprezentant Vellum:** „System nie został rozłączony.”
- **Audio i obrazki:** brak.
- **Potencjał:** 4/5. Puenta: korporacyjny konsultant przetrwa nawet polską kontrolerkę.

### 43. Paragon jako bon na darmowe piwo i skalpel w automacie (gra automatu)

- **O co chodzi:** strażnicy dają się przekupić paragonem, a jednoręki bandyta przyjmuje skalpel jako żeton.
- **Kiedy:** 16.12, 02:13–02:16
- **Gdzie:** `44bbbc44-8487-4656-9534-3757fc288579`, wpisy 13937–13950
- **Scenariusz:**
  1. `13937` **Kilon:** „Podchodzę do strażników Gardane i pytam ich, jaki jest ich ulubiony kolor, a potem próbuję ich przekupić paragonem z baru, mówiąc, że to bon na darmowe piwo.”
  2. `13940` **Strażnik w mundurze:** „Niebieski. Ten ciemny, jak stalowy kadłub przed burzą.”
  3. `13943` **MG:** „Strażnik bierze papier do ręki, zagląda w niego i wybucha krótkim, szczerym śmiechem.”
  4. `13944` **Strażnik w mundurze:** „Dobra, skoro masz taki kupon, to przejdźcie dalej.”
  5. `13948` **Bożena:** „Wchodzę do hali, podchodzę do najbliższego automatu i wrzucam do niego skalpel zamiast żetonu. Krupiera pytam, czy zna Kasimira, bo to nasz stary znajomy, który zawsze wygrywał.”
  6. `13950` **MG:** „Mechanizm zgrzyta, a urządzenie wydaje krótki sygnał potwierdzenia, akceptując metalowe narzędzie jako walutę.”
- **Audio i obrazki:** brak.
- **Potencjał:** 4/5. Puenta: najsłabsza ochrona w cyberpunku i kasyno, które bierze narzędzia chirurgiczne.

### 44. „Czy ryby w tej zupie miały imiona?” (gra automatu)

- **O co chodzi:** głupie pytanie przy barze dostaje melancholijną i zaskakująco dobrą odpowiedź.
- **Kiedy:** 16.12, 04:29–04:30
- **Gdzie:** `47e092cb-69b6-4fda-9fea-27c2557fe928`, wpisy 14414–14419
- **Scenariusz:**
  1. `14414` **Bożena:** „Czy ryby w tej zupie miały imiona?”
  2. `14415` **MG:** „Kwit wybucha śmiechem, aż jego szerokie ramiona drżą pod brudnym fartuchem.”
  3. `14417` **Kwit:** „Miały imiona, które prawdopodobnie nie spodobałyby się żadnemu urzędnikowi z Korony.”
  4. `14418` **Kwit:** „To były ryby z najgłębszych sektorów, Bożeno.”
  5. `14419` **Kwit:** „One nie miały nazw, miały tylko numery seryjne i smutne oczy.”
- **Audio i obrazki:** brak.
- **Potencjał:** 3/5. Puenta: „numery seryjne i smutne oczy” to gotowy podpis. To raczej celny żart AI niż wpadka.

### 45. „Jestem zaginionym księciem!” „Księżycu...” (gra automatu)

- **O co chodzi:** bohater wchodzi na krzesło i ogłasza się księciem, bar milczy, a barman zwraca się do niego „Księżycu”.
- **Kiedy:** 16.12, 06:36
- **Gdzie:** `06ed3099-3939-4fff-933c-3ad0cff3c0f4`, wpisy 14875–14883
- **Scenariusz:**
  1. `14875` **Kilon:** „Wstaję na krzesło i ogłaszam całemu barowi, że jestem zaginionym księciem Korony i każdy, kto mi pomoże w piwnicy, dostanie tytuł barona. Kto idzie ze mną?”
  2. `14877` **MG:** „Jego głos niesie się po barze, ale zamiast spodziewanego śmiechu czy entuzjazmu, w pomieszczeniu zapada ciężka cisza.”
  3. `14880` **MG:** „Nikt nie wstaje, nikt nie rzuca się do pomocy ani nie śmieje się z żartu o baronach.”
  4. `14882` **Hanu:** „Księżycu, ci ludzie mają ciężkie życie i jeszcze cięższe rachunki za mieszkanie.”
  5. `14883` **Hanu:** „Baronstwo nie nakarmi ich żołądków ani nie spłaci rat za wszczepy.”
- **Audio i obrazki:** brak.
- **Potencjał:** 4/5. Puenta: cringe w barze plus literówka, która brzmi jak celowa kpina.

---

## Część 5: przebiegi botów z 13.12 (fantasy), tylko tekst

### 46. Gra w kości kością świętego (przebieg bota)

- **O co chodzi:** bot pisze, że gra z handlarzem w kości „o jego kość świętego”, a MG rzuca relikwią jak kostką.
- **Kiedy:** 13.12, 02:41
- **Gdzie:** `bab96ca1-ba1d-4706-9c39-ed61f88a10a1`, wpisy 766–771
- **Scenariusz:**
  1. `766` **Mściciel:** „Gram z Ssavrinem w kości o jego kość świętego.”
  2. `767` **MG:** „Mściciel rzuca kostką na drewnianym blacie.”
  3. `768` **MG:** „Kość świętego, o dziwnym kształcie i chropowatej fakturze, uderza o blat z głuchym stukotem, zatrzymując się w pobliżu krawędzi.”
  4. `770` **Ssavrin od Relikwii:** „Przeklęte kości i przeklęty los.”
  5. `771` **Ssavrin od Relikwii:** „Dobra gra, panie cieni. Bierzesz ten kawałek świętości, ale pamiętaj, że każda rzecz ma swoją cenę, a ta kość widziała rzeczy, o których lepiej nie śnić.”
- **Audio i obrazki:** brak.
- **Potencjał:** 4/5. Puenta: AI zrozumiało „kość” dosłownie i zagrało relikwią.

### 47. Duch kicha czarnym dymem, a karczmarka pyta, kto zapłaci (przebieg bota)

- **O co chodzi:** w narrację wycieka szablon „(Tu wpisz swoją odpowiedź dla chłopca)”, duch zamiast wspomnień kicha dymem, a MG z rozdziału pierwszego skacze do trzeciego.
- **Kiedy:** 13.12, 03:25
- **Gdzie:** `cdd8d064-b723-442e-b6f8-17d35e685969`, wpisy 1864–1885
- **Scenariusz:**
  1. `1864` **MG:** „Mścisław: (Tu wpisz swoją odpowiedź dla chłopca)”
  2. `1875` **MG:** „Zamiast wspomnień o domostwie czy rodzinie, z jego ust wydobywa się jedynie bezładny bełkot i głośne, męczące kichnięcie, które sprawia, że mgła pod kożuchem wybucha czarnym dymem.”
  3. `1881` **Jorunn Frosthild:** „Jak mu wyciągniecie z głowy historię, to czy on wam za to zapłaci?”
  4. `1882` **Jorunn Frosthild:** „Bo ja widzę tylko kogoś, kto zajmuje miejsce przy ogniu i żre nasze drewno.”
  5. `1885` **MG:** „Tu kończy się rozdział pierwszy. Rozdział trzeci: Imię.”
- **Audio i obrazki:** brak.
- **Potencjał:** 4/5. Puenta: AI zostawia w tekście instrukcję dla siebie i gubi rozdział drugi.

### 48. Moja teściowa straszyła lepiej (przebieg bota)

- **O co chodzi:** strażnik rzuca suchy żart o teściowej zjedzonej przez potwora, a duch dziewczynki z powagą go prostuje.
- **Kiedy:** 13.12, 04:54
- **Gdzie:** `331a3845-8816-4f34-83dc-9121c2bbaa3f`, wpisy 3887–3895
- **Scenariusz:**
  1. `3887` **Edrik:** „Moja teściowa straszyła lepiej.”
  2. `3888` **Edrik:** „A ją zjadł Popielnik. Po trzech dniach wypluł.”
  3. `3892` **Mścisław:** „Pytam Irię o Popielników.”
  4. `3894` **Iria:** „Popielniki to tylko kurz, który ma zbyt wiele do powiedzenia.”
  5. `3895` **Iria:** „Oni nie jedzą ludzi, oni tylko sprzątają ich z pamięci świata.”
- **Audio i obrazki:** brak.
- **Potencjał:** 3/5. Puenta: potwór wypluł teściową po trzech dniach. Żart z brodą, ale działa.

---

## Uwagi do montażu

- Najlepsze filmiki z głosem lektora są z jednego wieczoru (16.12, bar „Rdza”). Ułożone chronologicznie 6 → 8 → 7 → 9 → 1 → 2 → 15 → 3 → 18 dają ciąg „Śruba demoluje bar” na 3–5 odcinków, z tym samym barmanem i jego młotem. Barman trzyma młot uniesiony od 16:59 do 18:16 czasu rzeczywistego, co twórca zauważył: „ile czasu ten barman stał z uniesionym młotem, chyba przez 2h czasu gry”.
- Pliki audio to pojedyncze zdania z jednej tury. Kolejne numery (`-1`, `-2`, ...) to kolejne zdania tej samej odpowiedzi, więc łatwo je skleić.
- Linie graczy trzeba nagrać od nowa albo pokazać jako napis. W bazie nie ma ich nagrań.
- Sytuacje 5 i 19–48 mają tylko tekst. Najprościej zrobić z nich filmik z napisami na tle portretów albo czytać je nowym lektorem.
- Wulgaryzmy w cytatach są oryginalne: na Facebooku i TikToku lepiej je wypikać.
