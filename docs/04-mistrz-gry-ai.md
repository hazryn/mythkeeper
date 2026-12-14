# Mistrz Gry AI: prompty i protokół

## Kontekst

Jak Mistrz Gry AI rozmawia z modelem językowym: rodzaje wywołań, budowa kontekstu, formaty wyjścia i walidacja. Rozwija sekcje „AI Orchestrator” i „Protokół akcji AI” z rozmowy z ChatGPT. Implementacja: moduł `game-master` w `apps/api`.

Zasada: **model proponuje, silnik decyduje.** Każde wyjście modelu, które zmienia stan, przechodzi walidację względem pakietu kampanii i reguł. Model nie ma dostępu do bazy.

## Wywołania modelu

| Wywołanie | Kiedy | Format | Strumień |
|-----------|-------|--------|----------|
| `interpret` | Po każdej wypowiedzi gracza | JSON (schemat) | Nie |
| `narrate` | Po rozstrzygnięciu akcji przez silnik | Linie z mówcą | Tak |
| `aftermath` | Równolegle z odtwarzaniem narracji | JSON (schemat) | Nie |
| `creator.turn` | Każda wymiana w kreatorze postaci | JSON (schemat) | Nie |
| `creator.finalize` | Koniec kreatora | JSON (schemat) | Nie |
| `portrait.prompt` | Po utworzeniu postaci albo nowego NPC | JSON (prompt po angielsku) | Nie |
| `summary` | Koniec sesji | Tekst + JSON faktów | Nie |

### interpret

Wejście: wypowiedź z identyfikatorem gracza i kontekst sceny. Wyjście:

```json
{
  "kind": "GAME_ACTION",
  "action": "NPC_INTERACTION",
  "target": "mira",
  "skill": "persuasion",
  "difficulty": 10,
  "helpers": ["seat-2"],
  "reason": "Lira przekupuje Mirę, żeby powiedziała prawdę"
}
```

* `kind`: `GAME_ACTION`, `GM_QUESTION`, `TABLE_TALK`, `RULES_QUESTION`. `TABLE_TALK` kończy przetwarzanie (wypowiedź zapisana, bez reakcji MG).
* `action`: `NPC_INTERACTION`, `SKILL_CHECK`, `EXAMINE`, `MOVE`, `ATTACK`, `CAST_SPELL`, `USE_ITEM`, `NONE`.
* `skill`: klucz z rulesetu albo `none`. `difficulty`: 0, 5, 10, 15, 20.
* Silnik może zmienić trudność (np. modyfikator za relację z NPC) i decyduje, czy test w ogóle jest potrzebny.

### narrate

Strumień linii w formacie `MÓWCA: tekst`:

```text
NARRATOR: Mira patrzy na kubek długo.
MIRA: Nie wiem. Od tygodnia stawiam go co wieczór. Ręka sama sięga.
NARRATOR: Za oknem gaśnie latarnia.
```

* Dozwoleni mówcy: `NARRATOR` i identyfikatory NPC obecnych w scenie (wielkimi literami). Nieznany mówca jest traktowany jak narrator.
* Parser tnie strumień na linie, a linie na zdania. Każde zdanie od razu idzie do TTS z głosem mówcy, więc pierwsze słowa słychać, zanim model skończy pisać.
* Model nie podaje liczb mechaniki, poza tymi, które dostał w wyniku silnika.

### aftermath

Po narracji model proponuje skutki dla stanu gry:

```json
{
  "journal": [{"seat": "all", "kind": "clue", "text": "Przed każdym zniknięciem ktoś widział dziewczynkę z latarnią."}],
  "relations": [{"npc": "mira", "delta": 1, "reason": "Lira dobrze zapłaciła"}],
  "moveTo": null,
  "npcsPresent": ["mira", "wit", "stranger"],
  "suggestions": {"seat-1": ["Pytam Wita o zeszyt"], "seat-2": ["Oglądam pusty kubek"]},
  "private": [{"seat": "seat-1", "text": "Kątem oka widzisz, że nieznajomy ma na dłoni ten sam znak co Mira."}]
}
```

Silnik akceptuje tylko istniejących NPC i lokacje z pakietu, ogranicza `delta` relacji do -2..+2 i odrzuca resztę bez przerywania gry.

### creator.turn i creator.finalize

Kreator to rozmowa, w której MG zbiera: kim chcesz być (archetyp), skąd pochodzisz (lud), w czym jesteś dobry (mocna strona), czego się boisz, jak wyglądasz, jak się nazywasz. Każda tura zwraca:

```json
{
  "say": "Kim chciałbyś być w tym świecie? Kimś, kto rozwiązuje problemy mieczem, sprytem, a może magią?",
  "options": ["Wojownikiem z blizną", "Złodziejem z dobrym sercem", "Magiem, który za dużo pamięta"],
  "done": false,
  "draft": {"archetype": null, "ancestry": null, "name": null}
}
```

`finalize` zwraca pełną postać (imię, lud, archetyp, mocna strona, koncepcja, historia, wygląd, charakter, lęk, cel). Statystyki wylicza silnik z reguł (archetyp, lud, mocna strona), nie model.

## Budowa kontekstu (Context Builder)

Kolejność bloków w prompcie systemowym (od najbardziej stałych, dla cache KV):

1. **Rola i reguły MG** (stałe): kim jest, czego nie robi (mechanika, zdradzanie sekretów), format wyjścia.
2. **Profil tonu** kampanii: suwaki, linie i zasłony (patrz [08-ton-narracji.md](08-ton-narracji.md)).
3. **Skrót świata**: Public Lore Eryndoru (kilkanaście zdań).
4. **Kampania**: premisa, bieżący rozdział i jego cel, sekrety MG istotne w tym rozdziale (oznaczone „nie zdradzaj wprost”).
5. **Lokacja**: opis, nastrój, pora dnia, co tu można znaleźć.
6. **NPC obecni**: wygląd, osobowość, styl humoru, co wiedzą, co ukrywają, stosunek do bohaterów.
7. **Bohaterowie**: imię, lud, archetyp, wyróżniki, aktualny stan.
8. **Wiedza graczy**: dziennik (odkryte wskazówki), żeby MG nie powtarzał odkryć jak nowości.
9. **Ostatnie wydarzenia**: ostatnie 8–12 wymian z transkrypcji, starsze jako podsumowanie.
10. **Zadanie**: wypowiedź gracza i (przy `narrate`) wynik silnika.

Budżet: do ok. 6–8 tys. tokenów kontekstu przy modelach 7–12B. Lore spoza sceny nie trafia do promptu (w V2 wyszukiwanie semantyczne przez pgvector).

## Odporność

* Każde wywołanie JSON ma schemat (`format` w Ollamie), walidację i jedną ponowną próbę z komunikatem błędu. Po drugiej porażce: bezpieczny fallback (np. `GM_QUESTION` i zwykła narracja).
* Niektóre modele ignorują schemat (Qwen 3.5 w Ollamie zwraca własne pola), więc parser jest tolerancyjny, a wybór modelu uwzględnia zgodność ze schematem (patrz wyniki Prototypu 0).
* Limit czasu na wywołanie. Gdy model milczy, narrator mówi neutralną kwestię („Chwilę… świat się zastanawia”), a żądanie wraca do kolejki.
* Jedna kolejka na kampanię: wypowiedzi przetwarzane po kolei, a wypowiedź w trakcie narracji czeka (w V1.1 może przerwać narrację).

## Model

Wybór na podstawie benchmarku z Prototypu 0 (szybkość, zgodność ze schematem, polszczyzna, trzymanie tonu). Model jest konfigurowalny (`LLM_MODEL`), a interfejs `LLMProvider` pozwala podmienić Ollamę na llama.cpp albo inny runtime.

## Data

Ostatnia aktualizacja: 2026-12-12
