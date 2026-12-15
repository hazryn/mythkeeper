#!/usr/bin/env python3
# Generates the natural recorded-sounding raw material (fire, tavern murmur, river, animal calls, creaks, dice, snuff) with Stable Audio 3 Small SFX (Stability AI Community License) in ComfyUI, sent through `ai-job`, a private GPU job queue of the author: to rerun it elsewhere, post the same prompts and seeds to your own ComfyUI.
# Usage: python3 sa3_generate.py [out_dir]  (default: a temporary folder you pass in, e.g. /tmp/.../sa3). Results are FLAC files named <job>.flac; generate_ambience.py then turns them into the final loops and SFX.
# Generation is deterministic per seed on the same model and GPU (verified bit-identical on the desktop RTX 2080 Ti), so the raw files are not committed; rerun this script to get them back.
import json, shutil, subprocess, sys, tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent

# name: (prompt, seconds, seed)
JOBS = {
    "dice1": ("Two small wooden dice thrown onto an oak tavern table, rolling and clattering briefly, then settling still, dry close-up foley.", 2, 11),
    "dice2": ("Wooden dice rolled across a thick wooden table, quick tumbling clatter of wood on wood, short, close perspective, dry room.", 2, 22),
    "dog": ("A single dog barking a few times far away across a quiet village at night, distant and muffled, outdoor, light rain.", 6, 33),
    "dog2": ("A dog barking twice in the far distance at night, muffled by rain, lonely village outskirts.", 6, 34),
    "owl": ("A tawny owl hooting in a dark forest at night, soft distant hoots, natural outdoor reverb, quiet.", 6, 44),
    "owl2": ("An owl hooting softly twice deep in a night forest, distant, calm, natural reverb.", 6, 45),
    "crow": ("A crow cawing a few times from a bare tree, mid distance, outdoor, cold wind, eerie graveyard.", 5, 55),
    "crow2": ("A single raven croaking twice from far away over an empty field, outdoor, cold and eerie.", 5, 56),
    "sign": ("An old wooden tavern sign swinging on rusty iron hinges in the wind, slow squeaky creaks, outdoor.", 8, 66),
    "sign2": ("Rusty metal hinge of a hanging wooden sign creaking slowly back and forth in gusty wind.", 8, 67),
    "treecreak": ("A tree trunk creaking and groaning slowly in the wind, deep wooden creak, dark forest at night.", 7, 77),
    "treecreak2": ("Old branches creaking softly as they sway in the night wind, wooden groan, forest.", 7, 78),
    "fire": ("Logs burning in a stone hearth, gentle steady crackling and soft popping embers, warm, close indoor perspective.", 30, 88),
    "fire2": ("Wood fire burning in a fireplace, soft continuous crackle and occasional pops, cozy room.", 30, 89),
    "fire3": ("Calm hearth fire with gentle crackling logs and a low warm roar, indoor, steady.", 30, 90),
    "murmur": ("Quiet medieval tavern room tone, distant indistinct murmur of a few people, wooden room, mugs clinking softly, muffled.", 30, 111),
    "murmur2": ("Muffled indistinct chatter from the next room of an old inn, low murmur, occasional wooden creak, calm evening.", 30, 112),
    "murmur3": ("Quiet crowd murmur in a small wooden tavern heard through a wall, indistinct, soft clinks of cups, calm.", 30, 113),
    "river": ("A small river flowing gently over stones at night, steady soft water burbling, calm, close stereo.", 30, 122),
    "river2": ("Gentle stream running over pebbles, continuous soft babbling water, quiet night, stereo.", 30, 123),
    "river3": ("Calm river current flowing past reeds and stones, steady water burble, night, no wind.", 30, 124),
    "snuff": ("A candle lantern flame blown out, a soft breathy puff and a faint airy whoosh fading into silence.", 2, 133),
}


def graph(name, prompt, secs, seed):
    text = f"{prompt} Length: {secs} seconds"
    return {
        "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "stable_audio_3_small_sfx.safetensors"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": "t5gemma_b_b_ul2.safetensors", "type": "stable_audio"}},
        "3": {"class_type": "CLIPTextEncode", "inputs": {"text": text, "clip": ["2", 0]}},
        "4": {"class_type": "CLIPTextEncode", "inputs": {"text": "", "clip": ["2", 0]}},
        "5": {"class_type": "EmptyLatentAudio", "inputs": {"seconds": float(secs), "batch_size": 1}},
        "6": {"class_type": "KSampler", "inputs": {"model": ["1", 0], "seed": seed, "steps": 8, "cfg": 1.0, "sampler_name": "lcm", "scheduler": "simple", "denoise": 1.0, "positive": ["3", 0], "negative": ["4", 0], "latent_image": ["5", 0]}},
        "7": {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["6", 0], "vae": ["1", 2]}},
        "8": {"class_type": "SaveAudio", "inputs": {"audio": ["7", 0], "filename_prefix": f"mythkeeper/{name}"}},
    }


def main():
    if len(sys.argv) < 2:
        sys.exit("usage: sa3_generate.py OUT_DIR")
    OUT = Path(sys.argv[1])
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        batch = subprocess.run(["ai-job", "batch", "mythkeeper-sa3"], capture_output=True, text=True, check=True).stdout.strip()
        for name, (prompt, secs, seed) in JOBS.items():
            g = tmp / f"{name}.json"
            g.write_text(json.dumps(graph(name, prompt, secs, seed)))
            subprocess.run(["ai-job", "submit-comfy", str(g), "--batch", batch, "--name", name, "--host", "desktop"], check=True)
        subprocess.run(["ai-job", "wait", batch, "--out", str(tmp / "raw")], check=True)
        for name in JOBS:
            src = next((tmp / "raw" / name).glob("*.flac"))
            shutil.copy(src, OUT / f"{name}.flac")
    print(f"wrote {len(JOBS)} files to {OUT}")


if __name__ == "__main__":
    main()
