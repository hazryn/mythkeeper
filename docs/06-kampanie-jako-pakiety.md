# Kampanie jako pakiety treści

## Kontekst

Decyzja (2026-12-12): Mythkeeper ma być od początku gotowy na kolejne kampanie, a nie zbudowany pod jedną przygodę. „Ostatnie Światło” to pierwsza zawartość, nie część silnika. Dokument opisuje, jak to zapewnić.

## Zasada

**Silnik nie zna żadnej kampanii.** Wszystko, co dotyczy świata i przygody, to dane: NPC, lokacje, sekrety, punkty zwrotne, ton, głosy, muzyka, styl grafik. Silnik, Mistrz Gry i Audio Director czytają je z bazy. Nowa kampania to nowy pakiet treści, bez zmian w kodzie.

Test poprawności: jeśli w kodzie (poza seedami i testami) pojawia się „Brzeziny”, „Mira” albo „Eryndor”, to błąd architektury.

## Trzy poziomy treści

```text
Ruleset (zasady)        np. d20-mythkeeper v1: cechy, umiejętności, testy, walka, magia, rozwój
  └─ World (świat)      np. Eryndor: lore z poziomami dostępu, regiony, ludy, szkoły magii, frakcje, bestiariusz, ton bazowy, styl artystyczny, biblioteka audio
       └─ Campaign      np. Ostatnie Światło: start, NPC, lokacje, sekrety MG, rozdziały i punkty zwrotne, zakończenia, ustawienia tonu, zestawy muzyczne
            └─ Playthrough (rozgrywka)   konkretne przejście: bohaterowie, stan świata, GameEvent, pamięć, sesje
```

* Jeden świat obsługuje wiele kampanii (saga Eryndoru: Ostatnie Światło, Kronikarze Zapomnienia, Siedem Kręgów, Ostatni Splot).
* Ta sama kampania może być rozegrana wiele razy (każde przejście ma osobny stan).
* Inne światy i gatunki później (np. gotycki horror, low fantasy) to po prostu kolejny World, ewentualnie z innym Rulesetem.

## Pakiet kampanii

Format plikowy (YAML/Markdown + obrazy/audio), wersjonowany w repo i importowany do bazy. Dzięki temu kampanię da się pisać ręcznie, generować z pomocą AI, poprawiać w edytorze i trzymać w gicie.

```text
content/
├── rulesets/d20-mythkeeper/ruleset.yaml
└── worlds/eryndor/
    ├── world.yaml            # nazwa, ton bazowy, styl graficzny, ruleset
    ├── lore/*.md             # wpisy lore z poziomem dostępu (public/regional/gm)
    ├── bestiary/*.yaml
    ├── audio/                # biblioteka muzyki, ambientów i SFX świata
    └── campaigns/ostatnie-swiatlo/
        ├── campaign.yaml     # tytuł, opis, długość, poziom zagrożenia, ustawienia tonu, lokacja startowa
        ├── npcs/*.yaml       # wygląd, osobowość, humor, sekret, wiedza, profil głosu, portret
        ├── locations/*.yaml  # opis, warianty nastroju, zestaw audio, ilustracje, mapa
        ├── secrets.yaml      # sekrety MG i warunki ich odkrycia
        ├── beats.yaml        # rozdziały, punkty zwrotne, wyzwalacze, możliwe zakończenia
        └── assets/           # gotowe portrety, ilustracje, muzyka kampanii
```

Walidacja pakietu przy imporcie (schemat, spójność odwołań, brak sierot), żeby AI nigdy nie dostało dziurawej kampanii.

## Co przechodzi między kampaniami

| Element | Zachowanie |
|---------|------------|
| Bohaterowie | Przechodzą dalej z poziomem, ekwipunkiem, blizny i historią. Można też zacząć nowymi |
| Stan świata | Skutki zakończenia zapisane jako fakty świata dla danej sagi (np. „Brzeziny ocalone, Serce Splotu zamknięte”). Kolejna kampania startuje z tym stanem |
| Relacje z NPC | NPC świata (np. frakcje, postacie wracające w sadze) pamiętają bohaterów |
| Pamięć kampanii | Podsumowanie zakończonej kampanii jako „kronika” dostępna dla MG w następnych |
| Odkryte sekrety | Wiedza graczy przechodzi dalej, MG nie traktuje jej jako nowości |

Do tego **Saga** jako encja łącząca kolejne kampanie w jednym świecie z jednym zestawem bohaterów.

## Skąd brać nowe kampanie

1. **Ręcznie**: piszemy pakiet (z pomocą Claude) w repo.
2. **Tryb projektowania z AI** (z rozmowy z ChatGPT): AI proponuje kampanię w granicach kanonu świata (premisa, NPC, sekrety, rozdziały), wynik ląduje jako szkic pakietu, a człowiek poprawia przed grą. Grafiki i muzyka generowane wsadowo przed sesją, nie w trakcie.
3. **Kampania otwarta**: bez scenariusza, MG tworzy przygody na bieżąco, ale nowe fakty zapisuje do kanonu kampanii.
4. **Krótkie jednostrzały** (1–2 sesje) jako tani sposób na testowanie nowych tonów, np. czysty horror albo czysta komedia.

## Ustawienia per kampania

Każda kampania ma własny profil (dziedziczony ze świata i nadpisywany): suwaki grozy, makabry, czarnego humoru, przemocy, romansu, tematy wykluczone, długość scen, intensywność walki, styl narratora i głos narratora. Te same mechanizmy obsłużą lekką przygodę i ciężki horror.

## Wpływ na roadmapę

* Etap 1 (Game Engine) od razu na modelu Ruleset / World / Campaign / Playthrough, bez skrótów „na razie jedna kampania”.
* Importer pakietów i walidacja to część Etapu 1.
* „Ostatnie Światło” powstaje jako pierwszy pakiet treści, nie jako seed w kodzie.
* Druga, krótka kampania (jednostrzał) jako test, że silnik naprawdę nie zależy od pierwszej.

## Data

Ostatnia aktualizacja: 2026-12-12
