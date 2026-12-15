# Mythkeeper

A tabletop RPG for two players at one table, with an AI Game Master that runs entirely on a home PC. The TV is the table: scene art, subtitles, dice, music and the map. Each phone is a character sheet with push-to-talk: players say what they do, the GM answers out loud in a cast of voices. No cloud, no accounts, no API keys: Gemma via Ollama plays the GM, Canary listens, Piper and Chatterbox speak, Z-Image in ComfyUI paints the portraits.

A hobby project, built as an experiment in how far one consumer GPU (an RTX 2080 Ti with 11 GB) can carry a live, spoken, illustrated game. The game itself, its rules, world and voices are in Polish; the code and this README are in English.

![The TV: the scene, the goal, the NPCs present and both heroes](docs/screenshots/table.webp)

<p align="center">
  <img src="docs/screenshots/phone.webp" width="300" alt="A phone during a turn: the narration, suggested actions and the push-to-talk button">
  &nbsp;&nbsp;
  <img src="docs/screenshots/phone-sheet.webp" width="300" alt="A phone showing the character sheet: traits, health, defence and skills">
</p>

| | |
|---|---|
| ![The start screen with the three campaigns](docs/screenshots/home.webp) | ![The world wiki with the known map under fog of war](docs/screenshots/wiki.webp) |
| Pick a campaign, or let the GM write a new adventure. | The world wiki and the known map: places stay in the fog until a table has been there. |

## What it does

- **Spoken turns.** A player holds the button (or just talks, in the hands-free mode), Canary writes it down (with the heroes' and places' names put back), the GM interprets the action, the engine rolls the dice, the GM narrates the result as a stream, and the narration is spoken sentence by sentence while it is still being written.
- **Rules belong to the engine, the story to the model.** The d20 rules (checks, combat, magic, elixirs, coins, levels) are deterministic code. The language model proposes what happens; the engine decides what the dice and the rules allow, and a scribe step turns the narration back into state changes (wounds, coins, items, faction standing, days passed).
- **A world with a memory.** Eryndor has a wiki the players unlock as they meet people and places, a calendar with feasts, factions that remember favours, places that remember clues and promises, and journeys on a great map with fog of war.
- **Campaigns are content, not code.** A campaign is a folder of YAML and Markdown with art and audio. The engine knows nothing about any particular story.
- **Voices.** Every NPC has a voice: Piper for speed, Chatterbox clones for character, built in a voice workshop from your own recordings or from a library of open Polish speech corpora.

## How it fits on one GPU

Gemma 12B takes about 8.6 GB of the 11. A portrait takes the GPU alone for about 10 s: one GPU gate in the API unloads the GM model, renders, and warms it up again. A Chatterbox clone needs about 4 GB and does not fit next to Gemma, so on one card clones play in the voice workshop only and speak at the table through a Piper stand-in. With Chatterbox on a second GPU (another machine in the home network) set `CHATTERBOX_URL` and `LIVE_CLONES=1`.

## Layout

- `packages/engine`: rules (d20 checks, character builder), content schemas and loader, narration stream parser, shared API types.
- `apps/api`: game server (NestJS, Socket.IO, Postgres). Character creator interview, turns (interpret, roll, narrate, aftermath), voices, portraits, the GPU gate.
- `apps/web`: Nuxt. `/table/:id` for the TV, `/play/:id/:seat` for phones, `/wiki/:world` for the world wiki, `/voices` for the voice workshop.
- `services/voice`: FastAPI. Speech to text (NVIDIA Canary 1B v2 through onnx-asr, faster-whisper as the fallback), the wiki pages a line is about (Polish embeddings and a reranker), Piper, the Chatterbox client and server (`chatterbox/`), audio clean-up, and the script that builds the voice library.
- `content/`: rulesets, worlds and campaign packs (YAML, Markdown, art, audio).
- `docs/`: design documents (in Polish): vision, architecture, the GM protocol, UX, rules, tone, the AI stack.
- `prototypes/voice-lab`: the first benchmark of local models for the GM and the voice loop.

## The world: Eryndor

- **Wiki** at `/wiki/:world` (left menu, page in the middle, the known map on the front page). Pages are Markdown in `content/worlds/<world>/lore/<folder>/*.md` with front matter (`title`, `access`, `kind`, `summary`, `aliases`, `image`, for factions `allies`/`foes`). Links are `[[id]]` or `[[id|text]]`, GM secrets sit in `:::gm` blocks; the loader refuses broken links. Players see general knowledge plus the people and places their table has met (`?c=<campaign>`); the GM gets up to five page summaries a turn, secrets included. The spell books (`ksiega-<school>`) and the elixir list are generated from the ruleset.
- **Magic and alchemy**: `spells.yaml` and `elixirs.yaml` next to `ruleset.yaml`. Every path has a side school (`minorSchools`: tricks and spells up to level 10, no rituals); spells are learned with level points on the phone.
- **Purse**: silver crowns in `sheet.coins`. The scribe reports coins and elixirs changing hands; the engine settles them together, so a purchase the purse cannot cover brings nothing.
- **Factions**: `campaigns.standing` (-5..5). Helping a faction sours its foes; a great service warms its allies.
- **Calendar**: `calendar` in `world.yaml` (months, the Days Between, feasts), `startDate` in each pack, `campaigns.game_day`. The scribe reports `daysPassed`; the GM hears of today's and the coming feast.
- **Places remember**: `campaigns.place_log` keeps clues, promises and turning points per place; the GM recalls them on a return, the phone map and the wiki show them.
- **Journeys**: a sequel walks the road on the great map (`kmWide`, `kmPerDay`): the calendar moves on, a story bound to its season waits for it, and the GM opens with a scene from the lands crossed.

## Run it

Requirements: Linux, an NVIDIA GPU with 11 GB or more, Docker, Node 24 with pnpm 11, uv, ffmpeg, the hunspell Polish dictionary (`hunspell-pl`), [Ollama](https://ollama.com) with `gemma4:12b`, [ComfyUI](https://github.com/comfyanonymous/ComfyUI) on :8188 with Z-Image Turbo (portraits; without it the game keeps the painted art).

Voices (all paths can be changed in `.env`):

- **Piper** (required): download the Polish voices `pl_PL-darkman-medium`, `pl_PL-gosia-medium` and `pl_PL-mc_speech-medium` (the `.onnx` and `.onnx.json` files) from [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) into `models/piper/`. Check each voice's licence on its model card.
- **Chatterbox** (optional, voice clones): `cd services/voice/chatterbox && python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt`. The voice service starts it on demand.
- **Voice library** (optional, ready-made clone samples): `services/voice/scripts/build_voice_library.py` builds about a hundred Polish reference voices from VoxPopuli (CC0) and Multilingual LibriSpeech (CC BY 4.0) into `data/voices/library/`.

The GM's knowledge of the world (optional): `cd services/voice && uv run --with "optimum[onnxruntime]>=1.23" --with transformers python scripts/export_wiki_models.py` exports two small Polish models (sentence embeddings and a reranker, Apache-2.0, about 250 MB) to `models/wiki/`. With them the GM gets the wiki page a player describes without naming it ("the wolf people from the mountains"); without them, only pages named outright.

```bash
cp .env.example .env   # once
pnpm install
pnpm start             # Postgres + Caddy, voice service, API, web
```

Open `https://<LAN IP>:5065` on the TV and accept the local certificate (Caddy `tls internal`). Phones join by scanning the QR codes in the lobby.

| Service | Port |
|---|---|
| Caddy (HTTPS, everything goes through it) | 5065 |
| API (NestJS, Socket.IO) | 5066 |
| Web (Nuxt dev) | 5063 |
| Voice (FastAPI: STT, TTS, clones) | 5062 |
| Postgres | 5480 |

Recorded voice samples (`data/voices/clones/`) are people's voices: they stay on the machine and are git-ignored.

## Tests

```bash
pnpm --filter @mythkeeper/engine test
cd apps/api && npx jest test/game-flow.spec.ts test/gpu-gate.spec.ts   # needs Postgres from compose
cd services/voice && uv run pytest -q tests/test_speech.py tests/test_voices.py
```

## Licence

The code is licensed under the [GNU Affero General Public License 3.0](LICENSE) (AGPL-3.0-only): you may use, change and share it, and anything you build on it, including a hosted service, has to be published under the same licence.

Everything in `content/` (world, rules, campaigns, art, music, sound) is under [CC BY-NC-SA 4.0](content/LICENSE.md): free to share and adapt for non-commercial use, with credit, under the same licence.

The models the game talks to (Gemma, Canary, Whisper, Piper voices, Chatterbox, Z-Image, the MMLW embeddings and Polish reranker) are not part of this repository and come with their own licences.
