#!/usr/bin/env python3
# Generates the one-shot sound cues the table plays when the narrator mentions them (a bell over the inn door, a knock, thunder, a wolf howl...) with Stable Audio 3 Small SFX in ComfyUI, sent through `ai-job` like sa3_generate.py, then trims, fades and normalises them to sfx-<cue>.ogg here.
# Usage: python3 sa3_cues.py [cue ...]  (default: all cues). Needs ffmpeg. Generation is deterministic per seed on the same model and GPU, so rerunning gives the same files.
import json, subprocess, sys, tempfile
from pathlib import Path

from sa3_generate import graph

HERE = Path(__file__).resolve().parent

# cue: (prompt, seconds, seed); the file is sfx-<cue>.ogg
CUES = {
    "bell": ("A small brass bell hanging above a tavern door rings as the door opens, bright short tinkling jingle, indoor wooden room, close.", 3, 201),
    "door": ("A heavy old wooden door creaking open slowly on rusty iron hinges, then a soft wooden thud, indoor, close.", 4, 202),
    "knock": ("Three firm knocks of a fist on a thick wooden door, dry, indoor, close perspective.", 3, 203),
    "thunder": ("A single deep thunder clap rolling and rumbling away across a stormy sky, outdoor, distant.", 7, 204),
    "howl": ("A lone wolf howling far away in a snowy forest at night, one long mournful howl, outdoor reverb.", 6, 205),
    "mugs": ("Two heavy clay tankards clinking together in a toast, a short dull knock of pottery, tavern room.", 2, 206),
    "sword": ("A steel sword drawn quickly from a leather scabbard, sharp metallic scrape and ring, close.", 2, 207),
    "horse": ("A horse neighing and snorting nervously, a few hoof stamps on frozen ground, outdoor, close.", 4, 208),
    "gust": ("A sudden strong gust of icy wind howling past wooden shutters and rattling them, blizzard, outdoor.", 5, 209),
}


def finish(src: Path, dst: Path) -> None:
    # Leading silence off, a short fade at the end, loudness like the other SFX (about -18 LUFS), OGG Vorbis 48 kHz stereo q5.
    flt = "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,afade=t=in:d=0.15,areverse,loudnorm=I=-18:TP=-1.5:LRA=11"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-af", flt, "-ar", "48000", "-ac", "2", "-c:a", "libvorbis", "-q:a", "5", str(dst)], check=True)


def main():
    names = sys.argv[1:] or list(CUES)
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        batch = subprocess.run(["ai-job", "batch", "mythkeeper-cues"], capture_output=True, text=True, check=True).stdout.strip()
        for name in names:
            prompt, secs, seed = CUES[name]
            g = tmp / f"{name}.json"
            g.write_text(json.dumps(graph(f"cue-{name}", prompt, secs, seed)))
            subprocess.run(["ai-job", "submit-comfy", str(g), "--batch", batch, "--name", name, "--host", "desktop"], check=True)
        subprocess.run(["ai-job", "wait", batch, "--out", str(tmp / "raw")], check=True)
        for name in names:
            src = next((tmp / "raw" / name).glob("*.flac"))
            finish(src, HERE / f"sfx-{name}.ogg")
    print(f"wrote {len(names)} cues to {HERE}")


if __name__ == "__main__":
    main()
