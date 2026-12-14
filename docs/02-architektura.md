# Architektura V1

## Kontekst

Architektura V1 ustalona w rozmowie z ChatGPT 2026-12-12, z poprawkami Claude (sekcja „Uwagi i odstępstwa”). Modularny monolit plus osobne procesy dla ciężkich usług AI. Bez mikroserwisów.

## Trzy warstwy

1. **AI Game Master**: rozumie wypowiedzi, prowadzi narrację, odgrywa NPC, proponuje akcje i wydarzenia.
2. **Game Engine**: waliduje akcje, zasady, rzuty, walkę, HP, przedmioty, konsekwencje. Zasady są w kodzie, nie w prompcie.
3. **Campaign State**: świat, bohaterowie, NPC, relacje, zadania, wydarzenia, historia.

Najważniejsza reguła: AI może tylko **proponować** zmianę stanu. Backend ją waliduje i zatwierdza. Model nie ma dostępu do SQL.

## Przepływ akcji gracza

1. **Voice Gateway** odbiera audio z telefonu gracza, dokleja `playerId` i `campaignId`.
2. **VAD + STT** wykrywa wypowiedź i zamienia ją na tekst (`PlayerInput`).
3. **Klasyfikator wypowiedzi** decyduje: akcja w grze, pytanie do MG, rozmowa między graczami czy komentarz. Tylko dwie pierwsze idą dalej.
4. **Context Builder** zbiera scenę, kartę postaci, wiedzę gracza, historię rozmowy z NPC i pasujące wspomnienia kampanii.
5. **LLM (intencja)** zwraca ustrukturyzowaną propozycję akcji.
6. **Game Engine** sprawdza: czy postać istnieje, czy jest w tej lokacji, czy akcja jest możliwa, czy trzeba testu. Rzuca k20, liczy wynik i skutki.
7. **LLM (narracja)** dostaje zatwierdzony wynik i pisze odpowiedź narratora i NPC.
8. **State Manager** zapisuje `GameEvent` i nowy stan.
9. **Audio + UI**: TTS czyta narrację zdaniami w miarę generowania, ekran pokazuje napisy, telefon aktualizuje dziennik.

## Protokół akcji AI

```json
{
  "action": "NPC_INTERACTION",
  "actor": "player_1",
  "target": "innkeeper_01",
  "intent": "ASK_ABOUT_MISSING_TRAVELERS",
  "requiresCheck": true,
  "skill": "persuasion"
}
```

Narzędzia (tool calling) dla modelu: `get_character_sheet`, `get_location_details`, `get_npc_memory`, `get_inventory`, `request_skill_check`, `request_combat_action`, `propose_quest_update`, `propose_world_event`.

Interfejs `LLMProvider` (`generate`, `stream`, `generateStructured<T>(input, schema)`), żeby Game Engine nie wiedział, czy pod spodem jest Ollama, llama.cpp czy coś innego.

## Pamięć kampanii

| Warstwa | Zawartość |
|---------|-----------|
| Krótkoterminowa | Bieżąca scena, ostatnie wypowiedzi, aktywni uczestnicy, nierozwiązane akcje |
| Długoterminowa | Podsumowania sesji, ważne wydarzenia, relacje, obietnice, decyzje |
| Wiedza o świecie | Historia, geografia, frakcje, religie, polityka |
| Sekrety (tylko MG) | Prawdziwe motywacje NPC, ukryte questy, przyszłe wydarzenia, plany antagonistów |

Rozdzielamy: **fakty świata**, **przekonania postaci (NPC)**, **wiedzę gracza**, **wiedzę MG**. Pamięć AI budujemy z `GameEvent` i podsumowań, nie z surowego czatu. Wyszukiwanie semantyczne: pgvector.

Lore świata nie trafia w całości do promptu. Leży w bazie jako encje i dokumenty z poziomem dostępu (Public Lore, Regional Lore, Character Knowledge, NPC Knowledge, GM Secrets) i rozróżnieniem kanonu świata od kanonu kampanii (fakty twórców, wydarzenia AI, decyzje graczy, plotki, nieodkryte tajemnice). Context Builder dobiera tylko to, co dotyczy sceny i co dana postać lub NPC może wiedzieć. Szczegóły w „Świat: Kroniki Eryndoru”.

Ton (groza i czarny humor) i ustawienia z „sesji zero” są częścią promptu systemowego MG i profilu kampanii (patrz [08-ton-narracji.md](08-ton-narracji.md)).

Dwa tryby AI: **projektowanie kampanii** (świat, NPC, sekrety, do ręcznej edycji przed grą) i **prowadzenie sesji** (korzysta z przygotowanej treści, improwizuje tylko przy nieprzewidzianych akcjach).

## Model danych (V1)

| Encja | Odpowiedzialność |
|-------|------------------|
| Campaign | Kampania i ustawienia |
| Player | Osoba przy stole (profil głosu, urządzenie) |
| Character | Postać gracza i statystyki |
| World | Świat, lore, geografia |
| Location | Lokacja i jej stan |
| NPC | Postać niezależna, profil głosu, portret |
| NPCMemory | Wspomnienia i przekonania NPC |
| Faction | Frakcje |
| Quest | Zadania i etapy |
| Item / Inventory | Przedmioty i ekwipunek |
| Session / Scene | Sesje i sceny |
| GameEvent | Historia zmian stanu |
| WorldFact | Fakty i sekrety świata |
| Memory | Podsumowania i embeddingi |
| Asset | Obrazy, audio, seed i parametry generowania |

`GameEvent` (np. `CharacterCreated`, `PlayerEnteredLocation`, `SkillCheckResolved`, `ItemAcquired`, `QuestAccepted`, `NpcRelationshipChanged`, `CharacterDamaged`) zapisywany transakcyjnie razem z aktualizacją stanu. Bez pełnego event sourcingu, ale z możliwością odtworzenia kampanii, cofnięcia błędu i generowania dziennika.

## Zdarzenia realtime

| Zdarzenie | Kierunek |
|-----------|----------|
| `player.input.started` / `completed` | Telefon → API |
| `player.input.transcribed` | STT → API |
| `game.action.proposed` | AI → Engine |
| `game.action.resolved` | Engine → API |
| `gm.narration.created` | AI → API |
| `audio.play.requested` | API → ekran główny |
| `asset.generation.completed` | Worker → API |
| `campaign.state.updated` | Engine → klienci |

Transport: **audio z telefonów przez WebRTC** (niskie opóźnienie, wbudowane echo cancellation i redukcja szumu), **Socket.IO** dla zdarzeń gry, kart postaci i komunikatów.

Każde zdarzenie ma `eventId`, `campaignId`, `sessionId`, `timestamp`, `version` i `playerId`, jeśli dotyczy.

## Moduły backendu

```text
campaigns/ players/ characters/ world/ locations/ npcs/ quests/ inventory/
game-engine/  (actions, dice, combat, rules, events)
game-master/  (context-builder, prompt-manager, tools, narration, utterance-classifier)
memory/
audio/        (voice-gateway, speech-to-text, text-to-speech, audio-director)
image-generation/ realtime/ jobs/ persistence/
```

`game-master` nie zmienia ekwipunku sam, prosi o to `game-engine`.

## Wdrożenie

| Maszyna | Usługi |
|---------|--------|
| Główny komputer (RTX 2080 Ti) | Ollama, ComfyUI, STT, TTS, AI worker ze schedulerem GPU |
| Serwer 64 GB DDR5 (docelowo) | API, frontend, PostgreSQL + pgvector, Redis, MinIO, reverse proxy z HTTPS |
| Urządzenia | Monitor/TV (Game Table), telefon gracza 1, telefon gracza 2 |

Dwa osobne pliki Compose (`infrastructure/pc`, `infrastructure/server`). Pierwszą działającą wersję można postawić w całości na PC i rozdzielić później.

Scheduler GPU, priorytety: P0 odpowiedź MG, P1 TTS narratora, P2 STT (jeśli na GPU), P3 grafiki, P4 przygotowanie materiałów na przyszłość.

**HTTPS w LAN jest obowiązkowy**: przeglądarki dają dostęp do mikrofonu tylko w bezpiecznym kontekście, więc `http://<IP w LAN>` nie wystarczy.

## Uwagi i odstępstwa (Claude, 2026-12-12)

* **Stack frontu i ORM.** ChatGPT proponował Next.js + Prisma. Sprawdzony wzorzec autora to monorepo NestJS + Nuxt + TypeORM + shadcn-vue. Rekomendacja: zostać przy nim, bo gotowe są szkielety, konwencje, testy i deploy. **Do decyzji.**
* **AI worker w Pythonie** (STT, VAD, Speaker ID, TTS) jako osobna usługa HTTP/WebSocket. To naturalne, bo te biblioteki są pythonowe. NestJS rozmawia z nim jak z Ollamą i ComfyUI.
* **Kolejka GPU.** W domowym laboratorium AI jest już kolejka GPU (`gpu-queue`: RabbitMQ na serwerze domowym plus workery na komputerze z RTX 2080 Ti i na laptopie z drugim GPU) dla ComfyUI. Grafiki do Mythkeepera mogą iść tą drogą zamiast osobnego BullMQ.
* **HTTPS w LAN.** Najprościej: prawdziwa domena (np. subdomena własnej domeny) wskazująca na adres LAN i certyfikat Let's Encrypt przez DNS-01. Wtedy telefony nie muszą ufać lokalnemu CA (mkcert to wariant zapasowy).
* **Który to „serwer 64 GB DDR5”?** Do potwierdzenia: serwer domowy czy nowy mini PC (64 GB). W V1 wystarczy główny komputer.
* **3D i narzędzia gamedevowe** (Sculta, BoneDry, Claude Code Game Studios) nie są potrzebne w V1: oprawa to ilustracje 2D, portrety i mapy, a aplikacja ma backend i stan kampanii, więc szablon prototypów przeglądarkowych nie pasuje.

## Data

Ostatnia aktualizacja: 2026-12-12
