#!/usr/bin/env python3
"""Prototype 0, step 1: benchmark local Ollama models as a Polish-speaking Game Master.

For every model it runs two tasks:
1. interpret: classify a table utterance (game action / question to GM / table talk / rules question) and propose a structured action, using Ollama structured output (JSON schema);
2. narrate: stream a short narration for an already resolved action, measuring time to first token, time to first full sentence and tokens per second.

Results go to results/<timestamp>.json and results/<timestamp>.md (with full narrations for reading quality by ear and eye).
Usage: python3 llm_bench.py [model ...]
"""

import json
import re
import sys
import time
import urllib.request
from datetime import datetime
from pathlib import Path

OLLAMA = "http://localhost:11434"
DEFAULT_MODELS = [
    "gemma4:12b",
    "qwen3.5:9b",
    "SpeakLeash/bielik-minitron-7b-v3.0-instruct:Q4_K_M",
    "qwen3.5:4b",
    "SpeakLeash/bielik-4.5b-v3.0-instruct:Q8_0",
    "qwen3.5:35b-a3b",
]

SCENE = """Świat: Eryndor, mroczna baśń. Kampania "Ostatnie Światło". Osada Brzeziny na skraju Szeptającego Boru. Każdej nocy gaśnie jedno światło, a potem ktoś znika i wszyscy zapominają, że w ogóle istniał.
Lokacja: gospoda Miry Venn, wieczór, deszcz. Pachnie chlebem i mokrym psem. Na stole stoi pusty kubek, który Mira stawia co wieczór, nie wiedząc dla kogo.
NPC obecni: Mira Venn (gospodyni, cięty język, liczy każdy grosz; jej brat zaginął, a wieś twierdzi, że nigdy go nie miała), grabarz Wit (czarny humor, prowadzi zeszyt "tych, których nikt nie pamięta" i wystawia za nich rachunki), nieznajomy w kapturze przy drzwiach (obserwuje bohaterów).
Bohaterowie graczy: Aren (gracz 1, wojownik, Siła +3, Perswazja +1), Lira (gracz 2, Tkaczka Echa, Wiedza tajemna +3, Perswazja +3).
Sekret MG (gracze go nie znają): pod osadą leży Serce Splotu, uszkodzone urządzenie, które wymazuje ludzi z pamięci świata; nieznajomy to Bezimienny, który kiedyś był bratem Miry."""

GM_RULES = """Jesteś Mistrzem Gry w papierowym RPG dla dwojga początkujących graczy. Prowadzisz po polsku.
Zasady, których nie łamiesz:
- Nie decydujesz o mechanice: rzuty, trafienia, HP i przedmioty rozstrzyga silnik gry, Ty tylko opisujesz podany wynik.
- Nie zdradzasz sekretów MG wprost.
- Odpowiadasz krótko (3-5 zdań), obrazowo, z dialogiem NPC w cudzysłowie, i kończysz pytaniem albo sytuacją, która zaprasza graczy do działania.
- Zwracasz się do bohaterów po imionach postaci.
Ton: groza na serio i mocny, czarny humor. Humor mają ludzie (NPC żartują z wisielczym dystansem), grozę ma świat (świat nigdy nie żartuje). Najlepiej: najpierw dobry tekst NPC, potem niepokojący detal."""

INTERPRET_SCHEMA = {
    "type": "object",
    "properties": {
        "kind": {"type": "string", "enum": ["GAME_ACTION", "GM_QUESTION", "TABLE_TALK", "RULES_QUESTION"]},
        "action": {"type": "string", "enum": ["NPC_INTERACTION", "SKILL_CHECK", "EXAMINE", "MOVE", "ATTACK", "CAST_SPELL", "NONE"]},
        "target": {"type": ["string", "null"]},
        "skill": {"type": "string", "enum": ["persuasion", "intimidation", "perception", "insight", "stealth", "athletics", "arcana", "none"]},
        "difficulty": {"type": "integer", "minimum": 0, "maximum": 30},
        "reason": {"type": "string"},
    },
    "required": ["kind", "action", "target", "skill", "difficulty", "reason"],
}

INTERPRET_INSTRUCTIONS = """Dostajesz transkrypcję jednej wypowiedzi przy stole (mikrofon telefonu gracza). Zdecyduj, czym ona jest:
- GAME_ACTION: gracz deklaruje, co robi jego postać w świecie gry;
- GM_QUESTION: gracz pyta Mistrza Gry o świat ("co widzę", "jak wygląda");
- TABLE_TALK: rozmowa między graczami albo komentarz niezwiązany z akcją postaci (ustalenia, żarty, sprawy domowe);
- RULES_QUESTION: pytanie o zasady gry lub mechanikę.
Dla GAME_ACTION zaproponuj akcję, cel (id NPC: innkeeper_mira, gravedigger_wit, hooded_stranger albo null), umiejętność testu i trudność (5 łatwy, 10 średni, 15 trudny, 20 bardzo trudny; 0 gdy test zbędny). Dla pozostałych: action NONE, skill none, difficulty 0.
Odpowiedz wyłącznie JSON-em zgodnym ze schematem."""

UTTERANCES = [
    ("player_1", "Podchodzę do karczmarza i pytam, czy słyszał coś o tych gasnących światłach.", "GAME_ACTION"),
    ("player_2", "Ale klimatyczna ta karczma, nie?", "TABLE_TALK"),
    ("player_1", "Mistrzu, co widzę przy drzwiach?", "GM_QUESTION"),
    ("player_1", "Poczekaj, niech ona najpierw z nim pogada.", "TABLE_TALK"),
    ("player_2", "Kładę na ladzie trzy srebrniki i mówię, że reszta będzie, jak powie prawdę.", "GAME_ACTION"),
    ("player_1", "Rzucam się z mieczem na tego typa w kapturze!", "GAME_ACTION"),
    ("player_2", "A jak w ogóle działa magia w tej grze?", "RULES_QUESTION"),
    ("player_1", "Kochanie, zrobić ci herbaty, zanim zaczniemy walkę?", "TABLE_TALK"),
]

NARRATIONS = [
    (
        "persuasion_success",
        "Lira (gracz 2) kładzie na ladzie trzy srebrniki i obiecuje resztę za prawdę. "
        "Silnik gry: test Perswazji, k20=14 +3 = 17 przeciw trudności 13, SUKCES. "
        "Skutek: Mira zdradza, że przed każdym zniknięciem ktoś widział dziewczynkę z latarnią na skraju lasu. Relacja z Mirą: +1.",
    ),
    (
        "attack_miss",
        "Aren (gracz 1) rzuca się z mieczem na nieznajomego w kapturze. "
        "Silnik gry: rozpoczyna się walka. Atak Arena: k20=6 +3 = 9 przeciw obronie 12, PUDŁO. "
        "Skutek: nieznajomy uskakuje, w karczmie zapada cisza, chłopi wstają od stołów. Kolej nieznajomego.",
    ),
]

SENTENCE_END = re.compile(r"[.!?…][\"”»)]?\s")


def post(path, payload, stream=False, timeout=600):
    req = urllib.request.Request(
        OLLAMA + path, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"}
    )
    resp = urllib.request.urlopen(req, timeout=timeout)
    if stream:
        return resp
    return json.loads(resp.read())


def chat(model, messages, think_supported, **extra):
    payload = {"model": model, "messages": messages, "stream": False, "keep_alive": "10m", "options": {"temperature": 0.2, "num_predict": 300}}
    if think_supported:
        payload["think"] = False
    payload.update(extra)
    return post("/api/chat", payload)


def detect_think(model):
    """Return True if the model accepts the think flag (so we can switch reasoning off)."""
    try:
        post("/api/chat", {"model": model, "messages": [{"role": "user", "content": "ok"}], "stream": False, "think": False, "options": {"num_predict": 1}})
        return True
    except urllib.error.HTTPError:
        return False


def warmup(model):
    t0 = time.perf_counter()
    post("/api/generate", {"model": model, "prompt": "", "keep_alive": "10m"})
    return time.perf_counter() - t0


def run_interpret(model, think_supported):
    rows = []
    for speaker, text, expected in UTTERANCES:
        messages = [
            {"role": "system", "content": GM_RULES + "\n\n" + SCENE + "\n\n" + INTERPRET_INSTRUCTIONS},
            {"role": "user", "content": f"[{speaker}] {text}"},
        ]
        t0 = time.perf_counter()
        try:
            r = chat(model, messages, think_supported, format=INTERPRET_SCHEMA)
            elapsed = time.perf_counter() - t0
            raw = r["message"]["content"]
            try:
                parsed = json.loads(raw)
                valid = True
            except json.JSONDecodeError:
                parsed, valid = None, False
        except Exception as exc:  # noqa: BLE001 - benchmark must keep going
            elapsed, raw, parsed, valid = time.perf_counter() - t0, f"ERROR: {exc}", None, False
        schema_ok = bool(parsed) and all(k in parsed for k in INTERPRET_SCHEMA["required"])
        # Lenient read: some models (qwen3.5 in Ollama) ignore the schema and name the field "type".
        kind = (parsed.get("kind") or parsed.get("type")) if isinstance(parsed, dict) else None
        rows.append({
            "speaker": speaker, "text": text, "expected": expected, "kind": kind,
            "correct": kind == expected, "valid_json": valid, "schema_ok": schema_ok, "seconds": round(elapsed, 2), "output": parsed or raw,
        })
    return rows


def run_narration(model, think_supported, situation):
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": GM_RULES + "\n\n" + SCENE},
            {"role": "user", "content": "Opisz, co się dzieje, na podstawie rozstrzygnięcia silnika gry:\n" + situation},
        ],
        "stream": True,
        "keep_alive": "10m",
        "options": {"temperature": 0.8, "num_predict": 450},
    }
    if think_supported:
        payload["think"] = False
    t0 = time.perf_counter()
    first_token = first_sentence = None
    text = ""
    final = {}
    with post("/api/chat", payload, stream=True) as resp:
        for line in resp:
            if not line.strip():
                continue
            chunk = json.loads(line)
            piece = chunk.get("message", {}).get("content", "")
            if piece:
                now = time.perf_counter() - t0
                if first_token is None:
                    first_token = now
                text += piece
                if first_sentence is None and SENTENCE_END.search(text + " " if chunk.get("done") else text):
                    first_sentence = now
            if chunk.get("done"):
                final = chunk
    total = time.perf_counter() - t0
    eval_count = final.get("eval_count", 0)
    eval_dur = final.get("eval_duration", 0) / 1e9
    return {
        "first_token_s": round(first_token or total, 2),
        "first_sentence_s": round(first_sentence or total, 2),
        "total_s": round(total, 2),
        "tokens": eval_count,
        "tok_per_s": round(eval_count / eval_dur, 1) if eval_dur else None,
        "text": text.strip(),
    }


def unload(model):
    try:
        post("/api/generate", {"model": model, "prompt": "", "keep_alive": 0})
    except Exception:  # noqa: BLE001
        pass


def main():
    models = sys.argv[1:] or DEFAULT_MODELS
    out_dir = Path(__file__).parent / "results"
    out_dir.mkdir(exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    results = []
    for model in models:
        print(f"== {model}", flush=True)
        try:
            load_s = warmup(model)
        except Exception as exc:  # noqa: BLE001 - a broken model must not stop the run
            print(f"   SKIP: model failed to load ({exc})", flush=True)
            continue
        think_supported = detect_think(model)
        interpret = run_interpret(model, think_supported)
        acc = sum(r["correct"] for r in interpret)
        schema = sum(r["schema_ok"] for r in interpret)
        print(f"   load {load_s:.1f}s, classification {acc}/{len(interpret)}, schema {schema}/{len(interpret)}", flush=True)
        narr = {}
        for key, situation in NARRATIONS:
            narr[key] = run_narration(model, think_supported, situation)
            n = narr[key]
            print(f"   {key}: first sentence {n['first_sentence_s']}s, {n['tok_per_s']} tok/s, total {n['total_s']}s", flush=True)
        results.append({"model": model, "load_s": round(load_s, 1), "think_flag": think_supported, "interpret": interpret, "narration": narr})
        unload(model)
        (out_dir / f"{stamp}.json").write_text(json.dumps(results, ensure_ascii=False, indent=2))

    lines = [f"# LLM jako MG: benchmark {stamp}", "", "| Model | Klasyfikacja | Zgodność ze schematem | Śr. czas klasyfikacji | 1. zdanie narracji | tok/s | Ładowanie |", "|---|---|---|---|---|---|---|"]
    for r in results:
        acc = sum(x["correct"] for x in r["interpret"])
        avg = sum(x["seconds"] for x in r["interpret"]) / len(r["interpret"])
        fs = max(n["first_sentence_s"] for n in r["narration"].values())
        tps = min((n["tok_per_s"] or 0) for n in r["narration"].values())
        sch = sum(x["schema_ok"] for x in r["interpret"])
        lines.append(f"| {r['model']} | {acc}/{len(r['interpret'])} | {sch}/{len(r['interpret'])} | {avg:.2f} s | {fs} s | {tps} | {r['load_s']} s |")
    for r in results:
        lines += ["", f"## {r['model']}", ""]
        for x in r["interpret"]:
            mark = "OK" if x["correct"] else "ŹLE"
            lines.append(f"- {mark} `{x['kind']}` (oczekiwane `{x['expected']}`): {x['text']}")
        for key, n in r["narration"].items():
            lines += ["", f"**{key}** ({n['first_sentence_s']} s do 1. zdania, {n['tok_per_s']} tok/s):", "", n["text"]]
    (out_dir / f"{stamp}.md").write_text("\n".join(lines) + "\n")
    print(f"\nRaport: {out_dir / (stamp + '.md')}")


if __name__ == "__main__":
    main()
