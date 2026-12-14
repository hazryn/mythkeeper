# Audio: nasłuch, głosy i Audio Director

## Kontekst

Audio jest w Mythkeeperze częścią prowadzenia sesji, nie dodatkiem. Dla immersji ważniejsze niż animacje. Dokument opisuje nasłuch graczy (Always-On Voice), głosy narratora i NPC oraz Audio Director (muzyka, ambient, SFX).

## Always-On Voice: nasłuch graczy

Gracze mówią normalnie, bez push-to-talk. Każdy telefon wysyła osobny strumień audio.

```text
Telefon gracza 1 ─┐
                  ├─> Voice Gateway (kanał = gracz) -> VAD -> Speaker ID + STT -> klasyfikator wypowiedzi -> AI GM
Telefon gracza 2 ─┘
```

| Technologia | Zadanie |
|-------------|---------|
| Silero VAD | Wykrywanie początku i końca mowy |
| faster-whisper | Transkrypcja PL |
| Speaker embeddings (SpeechBrain / pyannote) | Dopasowanie głosu do profilu gracza |
| Web Audio API / getUserMedia | Przechwytywanie audio w PWA |

Kto mówi: podstawą jest **kanał** (czyj telefon). Speaker ID jest zabezpieczeniem, bo telefon gracza 1 słyszy też gracza 2. Przy niepewności MG pyta („To mówiła pierwsza czy druga postać?”), można też ręcznie przypisać wypowiedź.

Profil głosu: przy pierwszym uruchomieniu każdy gracz mówi 20–30 s, system zapisuje embedding.

Jak ta koncepcja wygląda po stronie implementacji (VAD na telefonie, sito na serwerze), opisuje [11-mowienie-bez-przycisku.md](11-mowienie-bez-przycisku.md).

### Problem: narrator z głośników

Telefony nagrają też głos narratora z głośników komputera. Zabezpieczenia:

1. **Znany sygnał TTS**: system wie, co i kiedy odtwarza. V1: wypowiedzi wykryte w trakcie odtwarzania narracji odrzucamy albo oznaczamy jako możliwe przerwanie.
2. **Speaker ID**: głos narratora ma własny profil, odróżniany od graczy.
3. **Echo suppression** w przeglądarce, ale nie opieramy na nim całości, bo AEC telefonu nie zna dźwięku z innego urządzenia.

**Barge-in** (przerwanie narratora w pół zdania: „Zaraz, zapytam go o ubranie”): V1 obsługuje wykrycie nowej wypowiedzi i wyciszenie narratora, V1.1 pełne rozpoznawanie mowy w trakcie narracji.

### Ograniczenia telefonów

* PWA w tle albo przy zablokowanym ekranie może stracić mikrofon, więc telefon leży na stole z aktywnym ekranem (Wake Lock API).
* Wyraźny wskaźnik nasłuchu i przycisk wyciszenia.
* Surowe nagrania domyślnie nie są zapisywane.
* Do przetestowania: ile głosu drugiej osoby łapie każdy telefon.

## Głosy narratora i NPC

Trzy kategorie:

1. **Narrator**: jeden stały, rozpoznawalny głos, spokojny i literacki.
2. **NPC**: stałe profile głosowe przypisane do postaci (karczmarz chrapliwy, goblin piskliwy).
3. **Dźwięki systemowe**: rzuty, sukcesy, porażki, odkrycia.

```json
{ "npcId": "innkeeper_01", "voice": { "profile": "rough_male_01", "pitch": "low", "speed": 0.9, "emotion": "suspicious" } }
```

Strumieniowanie: LLM generuje narrację, TTS dostaje pierwsze zdanie od razu, kolejne są syntezowane w tle, Audio Director ścisza muzykę na czas mowy. Opcje: powtórz ostatnią wypowiedź, napisy, osobne suwaki głośności (narrator, NPC, muzyka, ambient), wyłączenie samego głosu.

## Audio Director

Moduł frontendowy na ekranie głównym (Web Audio API), sterowany zdarzeniami z backendu (Socket.IO).

| Warstwa | Przykład |
|---------|----------|
| Narrator | Głos MG |
| NPC | Karczmarz, strażnik, kupiec |
| Muzyka | Lutnia, orkiestra, napięcie |
| Ambient | Gwar, ogień, wiatr, deszcz |
| SFX | Drzwi, kroki, miecze, magia |

**Muzyka dynamiczna** to zestawy zsynchronizowanych warstw (stemów): melodia, rytm, perkusja, warstwa napięcia, warstwa emocjonalna. AI ustawia nastrój sceny (np. `tension: 0.7`), Audio Director płynnie podnosi warstwę napięcia i ścisza resztę. Przy walce crossfade do tematu walki. Muzyki nie generujemy na żywo.

| Scena | Muzyka i dźwięki |
|-------|------------------|
| Karczma | Lutnia, rozmowy, kufle, ogień |
| Las / nocny las | Wiatr, ptaki, liście / owady, sowy, niepokojący ambient |
| Loch | Krople, echo, niskie drony |
| Walka / boss | Dynamiczna muzyka, metal / cięższe instrumenty |
| Smutna scena | Spokojny ambient, pojedyncze instrumenty |
| Miasto | Gwar targu, konie, wozy |

## Skąd wziąć zasoby audio (Claude)

Wszystko da się przygotować offline na sprzęcie, który już jest:

* **Pętle muzyczne z dokładnym BPM i tonacją**: Strudel (`strudel-render`, OGG/WAV bez szwu). Stemy jednego utworu można renderować osobno z tego samego kodu, więc warstwy są idealnie zsynchronizowane.
* **Muzyka „nagrana”**: ACE-Step 1.5 przez kolejkę GPU.
* **SFX i ambient**: Stable Audio 3 small-sfx (checkpoint jest w ComfyUI).
* **Narrator i NPC**: patrz [09-stack-ai.md](09-stack-ai.md).

## Data

Ostatnia aktualizacja: 2026-12-12
