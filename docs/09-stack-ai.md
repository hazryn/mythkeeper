# Stack AI na RTX 2080 Ti

## Kontekst

Dobór modeli pod faktyczny sprzęt. W rozmowie z ChatGPT była pomyłka co do karty (najpierw „2070 Ti 12 GB”, potem RTX 2070 8 GB). Sprawdzone na maszynie 2026-12-12: **NVIDIA GeForce RTX 2080 Ti, 11 GB VRAM, sterownik 580.196.07**, 128 GB DDR4, 32 wątki CPU. Do tego drugi laptop z własnym ComfyUI.

Ograniczenia Turinga (z raportu o lokalnych modelach z Hugging Face): brak bf16, FP8 i FlashAttention 2, więc GGUF / fp16. Przy MoE z ekspertami w RAM sufitem jest przepustowość DDR4 (~48 GB/s), nie VRAM.

## Co już działa na głównym komputerze

| Obszar | Zainstalowane |
|--------|---------------|
| LLM (Ollama, natywnie) | `gemma4:12b`, `qwen3.5:9b`, `qwen3.5:4b`, `qwen3.5:35b-a3b`, `gemma4:e4b`, Bielik 4.5B v3 Q8, Bielik-Minitron 7B v3 Q4_K_M |
| Obrazy | ComfyUI 0.27 (port 8188): DreamShaperXL Turbo, RealVisXL 5, SDXL base; graf Z-Image Turbo / FLUX.1-dev |
| TTS | Piper PL: `darkman`, `gosia`, `mc_speech` (katalog z głosami Piper); serwer Chatterbox Multilingual (port 8890, klonowanie głosu PL); F5-TTS w osobnym laboratorium TTS |
| Muzyka i SFX | `strudel-render`, ACE-Step przez kolejkę GPU, Stable Audio 3 small-sfx |
| Kolejka GPU | `gpu-queue`: RabbitMQ na serwerze domowym, workery na głównym komputerze i na laptopie z drugim GPU |
| STT | NVIDIA Canary 1B v2 (onnx-asr) na CPU, faster-whisper `large-v3-turbo` jako zapas (w `services/voice` Mythkeepera, od 2026-12-15; pomiar w [12-kandydaci-hugging-face.md](12-kandydaci-hugging-face.md)) |

## Kandydaci na V1

| Zadanie | Pierwszy wybór | Alternatywy | Gdzie |
|---------|----------------|-------------|-------|
| Mistrz Gry (narracja, NPC, intencje) | `gemma4:12b` albo `qwen3.5:9b` w VRAM | Bielik-Minitron 7B (najlepsza polszczyzna przy małym rozmiarze), `qwen3.5:35b-a3b` z ekspertami w RAM (lepszy, wolniejszy) | GPU głównego komputera |
| Klasyfikator wypowiedzi | ten sam model albo `qwen3.5:4b` | `gemma4:e4b` | GPU głównego komputera |
| STT | faster-whisper `large-v3-turbo` (int8_float16) | `medium` / `small` na CPU | GPU albo CPU głównego komputera |
| VAD | Silero VAD | - | CPU |
| Speaker ID | SpeechBrain ECAPA / pyannote embedding | - | CPU |
| Narrator | Piper PL (szybki, stały) | Chatterbox Multilingual, VoxCPM2, pocket-tts-polish (klonowanie na CPU) | CPU / GPU |
| Głosy NPC | Chatterbox z próbkami głosów | Piper z modyfikacją tempa i wysokości | GPU |
| Ilustracje i portrety | Z-Image Turbo / FLUX.2 klein 4B | SDXL (DreamShaperXL Turbo) | **laptop z drugim GPU** przez kolejkę GPU |
| Embeddingi | Qwen3-Embedding (mały) | - | CPU |

Uwaga: ChatGPT proponował SD 1.5 / SDXL. Według raportu Z-Image Turbo i FLUX.2 klein mają wyraźnie lepszą jakość przy tej samej klasie sprzętu (licencja Apache 2.0).

## Budżet VRAM (11 GB), zmierzony 2026-12-12

| Co | VRAM | Uwagi |
|----|------|-------|
| Pulpit i ComfyUI w spoczynku | ok. 1,5 GB | stałe |
| `gemma4:12b`, `num_ctx` 16384 | 10,4 GB z całą resztą na RTX 2080 Ti (15.12.2026), w całości na GPU | 56 tok/s; `num_ctx` musi być identyczny w każdym zapytaniu (także rozgrzewce), inaczej Ollama przeładowuje model |
| Z-Image Turbo (portret 832x1040) | ok. 7 GB | 10 s na render; ComfyUI trzyma modele po zadaniu, więc po każdym renderze `POST /free` |
| Chatterbox Multilingual (klon) | 3,9 GB | 1,7 s na krótką kwestię, ok. 16 s z ładowaniem modelu |
| Wyszukiwanie stron wiki (mmlw-retrieval-roberta-base + polish-reranker-base-ranknet, ONNX int8) | 0 GB | na CPU (4 wątki): ok. 0,2 s na kwestię, ok. 400 MB RAM |
| Canary 1B v2 (STT) | 0 GB | na CPU (16 wątków): ok. 0,6 s na krótką kwestię, 1,7 s na 10 s mowy; Whisper `large-v3-turbo` int8 dla porównania ok. 5 s |

Wnioski:

* **Gemma i obrazy nie mieszczą się razem.** API ma jedną bramkę GPU (`GpuGate`, blokada czytelnicy/pisarz): zapytania LLM dzielą kartę, render na lokalnym ComfyUI bierze ją na wyłączność (wyładowanie Gemmy, render, `/free`, rozgrzanie). Pierwszeństwo ma render, więc portret nie czeka na koniec sceny. Bez tej bramki portret po kreatorze kończył się OOM, bo narracja otwarcia ładowała Gemmę w trakcie renderu. `COMFY_URLS` to lista, pierwszy osiągalny wygrywa: zdalny ComfyUI (np. na laptopie z drugim GPU) omija bramkę.
* **Gemma i klon głosu nie mieszczą się razem.** Sprawdzone warianty: Gemma podzielona GPU/CPU obok Chatterboxa daje 10 tok/s, a Chatterbox i tak dostaje potem OOM. Mniejsze modele: `qwen3.5:4b` (101 tok/s, mieści się, ale łamana polszczyzna), Bielik-Minitron 7B (87 tok/s, dobra polszczyzna, ale mówi za gracza i łamie format, nie mieści się w całości). Decyzja: Gemma 12B zostaje MG; klon słychać w pracowni głosów (API na chwilę bierze kartę na wyłączność), a przy stole postać z klonem mówi zastępczym głosem Piper z tym samym tempem i wysokością. Klony w grze po przeniesieniu Chatterboxa na drugą kartę (`CHATTERBOX_URL`) i ustawieniu `LIVE_CLONES=1`.
* TTS narratora i NPC: Piper na CPU, kwestie syntezowane równolegle, emitowane po kolei.

## Docelowe opóźnienia (do zmierzenia w Prototypie 0)

| Etap | Cel |
|------|-----|
| Koniec wypowiedzi → tekst (STT) | < 1 s |
| Tekst → pierwsze zdanie MG (LLM, time to first sentence) | < 2 s |
| Pierwsze zdanie → dźwięk (TTS) | < 0,5 s |
| **Razem: koniec wypowiedzi gracza → narrator zaczyna mówić** | **< 3–4 s** |

## Licencje

Na użytek domowy bez znaczenia. Gdyby Mythkeeper miał być produktem: Piper jest na GPL-3.0, Chatterbox dodaje znak wodny PerTh, a Bielik ma licencję do sprawdzenia.

## Data

Ostatnia aktualizacja: 2026-12-12 (pomiary z pierwszej grywalnej wersji)
