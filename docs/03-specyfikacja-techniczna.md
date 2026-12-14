# Technical Blueprint 1.0

## Kontekst

Technical Blueprint 1.0: specyfikacja, z której budujemy kod. Uzupełnia [Architekturę V1](02-architektura.md), [Kampanie jako pakiety treści](06-kampanie-jako-pakiety.md), [Mistrza Gry AI: prompty i protokół](04-mistrz-gry-ai.md), [Zasady gry: d20 Mythkeeper](07-zasady-d20.md) i [UX: ekran stołu i telefon gracza](05-ux-stol-i-telefon.md). Stan na start implementacji pierwszego grywalnego wycinka (2026-12-12).

Decyzje techniczne (Claude, po decyzji „działaj bez pytań”):

| Obszar | Wybór | Dlaczego |
|--------|-------|----------|
| Monorepo | pnpm workspaces | Jeden `pnpm dev`, wspólne zależności |
| Backend | NestJS 11 + TypeORM + PostgreSQL 17 (obraz pgvector) | Standard autora, moduły, DI, migracje |
| Frontend | Nuxt 4 + Tailwind 4 + Pinia | Standard autora, auto-importy, PWA dla telefonów |
| Realtime | Socket.IO (`@nestjs/websockets`) | Pokoje per kampania, reconnect |
| Logika gry | `packages/engine`: czysty TypeScript bez frameworka, testy Vitest | Zasady testowalne w izolacji, współdzielone przez API i web |
| Walidacja treści | Zod (schematy pakietów i wyjść modelu) | Jeden schemat na typ, czytelne błędy |
| Głos | `services/voice`: Python 3.12 + FastAPI (uv) | STT/TTS to ekosystem Pythona |
| STT | faster-whisper | Najlepszy polski WER wśród lokalnych |
| TTS | Piper PL (szybki) + Chatterbox Multilingual (klonowanie, przez osobny serwer Chatterbox na porcie 8890) | Piper od razu, Chatterbox dla charakterystycznych głosów |
| LLM | Ollama, model z benchmarku Prototypu 0 | Już działa na głównym komputerze |
| Grafiki | ComfyUI, Z-Image Turbo (laptop z drugim GPU, a gdy wyłączony: główny komputer) | Sprawdzony graf Z-Image Turbo |
| HTTPS | Caddy `tls internal` na 5060 | Mikrofon w telefonie wymaga HTTPS |

## Struktura repozytorium

```text
mythkeeper/
├── package.json, pnpm-workspace.yaml, Makefile, .env.example
├── apps/
│   ├── api/                      NestJS
│   │   └── src/
│   │       ├── main.ts, app.module.ts, config/
│   │       ├── content/          ładowanie i walidacja pakietów z content/
│   │       ├── campaigns/        kampanie, miejsca przy stole (seats), stan gry, sesja zero
│   │       ├── characters/       postacie graczy
│   │       ├── creator/          kreator postaci prowadzony przez MG
│   │       ├── game-master/      LLMProvider (Ollama), Context Builder, prompty, interpret, narrate, aftermath, kolejka tur
│   │       ├── speech/           klient usługi głosu, potok narracji (zdania → TTS → media)
│   │       ├── images/           klient ComfyUI, kolejka portretów
│   │       ├── journal/          dziennik, relacje z NPC, wiadomości prywatne
│   │       ├── realtime/         gateway Socket.IO
│   │       └── media/            zapis i serwowanie plików (audio, obrazy)
│   └── web/                      Nuxt
│       └── app/
│           ├── pages/            index (lobby), table/[id] (TV), play/[id]/[seat] (telefon), voices
│           ├── components/       table/*, play/*, common/*
│           └── composables/      useGame (socket + stan), useAudioDirector, usePushToTalk
├── packages/engine/              zasady d20, kości, testy, budowanie postaci, parser narracji, schematy pakietów
├── services/voice/               FastAPI: /stt, /tts, /voices
├── content/
│   ├── rulesets/d20-mythkeeper/ruleset.yaml
│   └── worlds/eryndor/
│       ├── world.yaml, lore/*.md, assets/
│       └── campaigns/ostatnie-swiatlo/  campaign.yaml, npcs/*.yaml, locations/*.yaml, secrets.yaml, beats.yaml, assets/
├── infrastructure/               compose.yaml (postgres, caddy), Caddyfile
├── storage/                      wygenerowane media (gitignore)
└── prototypes/voice-lab/         benchmarki modeli
```

## Model danych (PostgreSQL, snake_case)

| Tabela | Kolumny (najważniejsze) |
|--------|-------------------------|
| `campaigns` | `id`, `world_id`, `campaign_pack_id`, `title`, `phase` (`lobby`, `session_zero`, `creation`, `playing`), `tone` jsonb, `location_id`, `npcs_present` text[], `chapter`, `voices` jsonb (narrator, NPC → głos), `creation_seat`, `created_at`, `updated_at` |
| `seats` | `id`, `campaign_id`, `seat_no` (1, 2), `player_name`, `joined_at`, `character_id` |
| `characters` | `id`, `campaign_id`, `seat_id`, `name`, `ancestry`, `archetype`, `attributes` jsonb, `trained` text[], `hp`, `hp_max`, `defense`, `echo_strain`, `echo_max`, `level`, `xp`, `equipment` jsonb, `abilities` jsonb, `profile` jsonb (koncepcja, historia, wygląd, charakter, lęk, cel), `portrait_asset_id` |
| `creator_drafts` | `id`, `campaign_id`, `seat_id`, `messages` jsonb, `draft` jsonb, `done` |
| `transcript_entries` | `id`, `campaign_id`, `seat_id`, `speaker`, `kind` (`player`, `table_talk`, `narration`, `system`), `text`, `created_at` |
| `game_events` | `id`, `campaign_id`, `type`, `payload` jsonb, `created_at` |
| `journal_entries` | `id`, `campaign_id`, `seat_id` (null = wspólne), `kind` (`clue`, `quest`, `note`, `private`), `text`, `created_at` |
| `npc_states` | `campaign_id`, `npc_id`, `relation` (-5..5), `met`, `notes` jsonb |
| `assets` | `id`, `kind` (`portrait`, `scene`, `audio`), `status` (`pending`, `ready`, `failed`), `path`, `prompt`, `seed`, `owner_type`, `owner_id`, `created_at` |

Migracje TypeORM generowane (`migration:generate`) z prawdziwym timestampem.

## REST API (`/api`)

| Metoda i ścieżka | Opis |
|------------------|------|
| `GET /content/campaigns` | Dostępne pakiety kampanii (świat, tytuł, opis, grafika) |
| `GET /campaigns`, `POST /campaigns` `{packId}` | Lista i nowa kampania |
| `GET /campaigns/:id` | Pełny stan (snapshot) do odświeżenia widoku |
| `POST /campaigns/:id/seats/:seatNo/join` `{name}` | Gracz siada przy stole |
| `POST /campaigns/:id/start` | Lobby → sesja zero |
| `PUT /campaigns/:id/tone` `{horror, gore, humor, violence, swearing, lines, veils}` | Profil tonu, sesja zero → kreator |
| `POST /campaigns/:id/seats/:seatNo/say` multipart `audio` albo JSON `{text}` | Wypowiedź gracza (push-to-talk albo tekst), odpowiedź 202, dalej przez Socket.IO |
| `POST /campaigns/:id/replay` | Powtórz ostatnią narrację |
| `POST /campaigns/:id/stop-scene` | „Stop, przewiń scenę” |
| `PUT /campaigns/:id/voices` `{narrator, npcs}` | Przypisanie głosów |
| `GET /voices`, `POST /voices` (multipart `sample`, `name`), `DELETE /voices/:id`, `POST /voices/preview` `{voice, text}` | Laboratorium głosów (proxy do usługi głosu) |
| `GET /media/*` | Wygenerowane audio i obrazy, assety pakietów |

## Zdarzenia Socket.IO (namespace `/game`)

Klient po połączeniu wysyła `join {campaignId, role: "table" | "seat", seatNo}`. Serwer trzyma pokoje `campaign:<id>` i `campaign:<id>:seat:<n>`.

| Zdarzenie (serwer → klient) | Odbiorcy | Treść |
|-----------------------------|----------|-------|
| `state` | wszyscy | Pełny snapshot kampanii (po każdej większej zmianie) |
| `player.said` | wszyscy | `{seatNo, text, kind}` po transkrypcji i klasyfikacji |
| `gm.thinking` | wszyscy | `{on}` wskaźnik pracy MG |
| `creator.prompt` | wszyscy | `{seatNo, say, options}` pytanie kreatora |
| `dice.rolled` | wszyscy | `{seatNo, skill, dice[], kept, bonus, total, dc, outcome, explain}` |
| `narration.segment` | wszyscy | `{turnId, seq, speaker, speakerName, text, audioUrl}` |
| `narration.done` | wszyscy | `{turnId}` |
| `suggestions` | miejsce | `{options[]}` podpowiedzi akcji |
| `private.message` | miejsce | `{text}` tylko na telefon adresata |
| `asset.ready` | wszyscy | `{assetId, ownerType, ownerId, url}` |
| `error` | nadawca | `{message}` |

Każde zdarzenie ma `campaignId` i znacznik czasu. Stan po rozłączeniu odtwarzany z `GET /campaigns/:id`.

## Usługa głosu (`services/voice`, port 5062)

| Endpoint | Opis |
|----------|------|
| `GET /health` | Stan, załadowane modele |
| `POST /stt` multipart `audio` | `{text, language, duration, seconds}`; faster-whisper, konwersja przez ffmpeg |
| `GET /voices` | `[{id, name, engine, description}]`, `piper:<model>` i `clone:<nazwa>` |
| `POST /voices` multipart `sample`, `name` | Normalizacja do WAV 24 kHz mono, zapis w bibliotece klonów |
| `DELETE /voices/{id}` | Usunięcie klonu |
| `POST /tts` `{text, voice, speed?, exaggeration?}` | `audio/wav`; Piper lokalnie, klony przez serwer Chatterbox |

## Potok tury (przykład)

1. Telefon wysyła nagranie push-to-talk → API zapisuje, woła `/stt`.
2. `interpret` klasyfikuje i proponuje akcję. `TABLE_TALK` kończy turę (wpis w transkrypcji, `player.said` z `kind: table_talk`).
3. Silnik rozstrzyga test (k20, przewaga przy pomocy drugiego gracza), zapisuje `game_events`, emituje `dice.rolled`.
4. `narrate` strumieniuje linie, parser tnie na zdania, każde idzie do TTS głosem mówcy, a gotowe audio jako `narration.segment` (kolejność `seq`).
5. Równolegle `aftermath` proponuje dziennik, relacje, ruch, podpowiedzi i wiadomości prywatne. Silnik waliduje i emituje zmiany.
6. TV odtwarza segmenty po kolei, Audio Director ścisza muzykę na czas mowy.

## Konfiguracja (`.env`)

`DATABASE_URL`, `LLM_MODEL`, `OLLAMA_URL`, `VOICE_URL`, `COMFY_URLS` (lista w kolejności preferencji), `CONTENT_DIR`, `STORAGE_DIR`, `PUBLIC_ORIGIN`, `NARRATOR_VOICE`, `WHISPER_MODEL`, `WHISPER_DEVICE`, `CHATTERBOX_URL`, `CHATTERBOX_VOICES_DIR`.

## Testy

* `packages/engine`: Vitest, pełne pokrycie zasad (kości z wstrzykiwanym RNG, progi wyników, przewaga, budowanie postaci, parser narracji, walidacja pakietów).
* `apps/api`: testy jednostkowe serwisów z atrapą LLM (nagrane odpowiedzi), test e2e tury z atrapą LLM i usługi głosu.
* `apps/web`: Playwright: lobby, dołączenie telefonu, kreator na tekście, tura z rzutem.
* `services/voice`: pytest dla normalizacji audio i routingu głosów.

## Pierwszy grywalny wycinek (cel tej iteracji)

* Lobby z kodami QR, dwa telefony siadają przy stole.
* Sesja zero (suwaki tonu).
* Kreator postaci prowadzony głosem narratora, odpowiedzi push-to-talk albo tekstem, portret z ComfyUI.
* Scena otwarcia w gospodzie Miry, tury z testami, NPC mówiący własnymi głosami, dziennik i podpowiedzi na telefonach.
* Laboratorium głosów z klonowaniem.
* Ilustracje lokacji i portrety NPC przygotowane wcześniej, muzyka i ambient karczmy.

## Data

Ostatnia aktualizacja: 2026-12-12
