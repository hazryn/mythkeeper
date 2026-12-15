#!/usr/bin/env python3
# Stable Audio 3 is not installed on the laptop yet; until it is, the shipped Kalvera cues are the procedural ones from generate_sfx.py (ring, door, gunshot, siren, drone, elevator, reload, glitch) and the generic thunder and knock copied from Eryndor. Run this later, once the laptop has the model, to replace them.
# Generates the one-shot sound cues the table plays when the narrator mentions them (an intercom ringing, a pneumatic door, a pistol shot, a siren passing...) with Stable Audio 3 Small SFX in ComfyUI, sent through `ai-job` to the laptop like Eryndor's sa3_cues.py, then trims, fades and normalises them to sfx-<cue>.ogg here.
# Usage: python3 sa3_cues.py [cue ...]  (default: all cues). Needs ffmpeg. Generation is deterministic per seed on the same model and GPU, so rerunning gives the same files.
import json, subprocess, sys, tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True  # do not leave __pycache__ next to the assets
sys.path.insert(0, str(HERE.parent.parent / "eryndor" / "audio"))
from sa3_generate import graph  # noqa: E402  (the same ComfyUI graph as Eryndor's)

# cue: (prompt, seconds, seed); the file is sfx-<cue>.ogg
CUES = {
    "ring": ("An apartment intercom buzzing three times, a cheap electronic two-tone trill from a small plastic wall speaker, narrow concrete corridor, close.", 4, 301),
    "door": ("A pneumatic sliding metal door opening with a sharp hiss of compressed air and a smooth mechanical slide, ending with a soft thump, sci-fi corridor, close.", 3, 302),
    "gunshot": ("A single pistol shot fired in a narrow city street at night, sharp loud crack with echoes bouncing off tall concrete buildings, rain, outdoor.", 4, 303),
    "siren": ("A police car siren wailing as it drives past quickly on a wet city street, doppler effect, approaching and fading away, outdoor, night.", 6, 304),
    "drone": ("A small quadcopter drone flying past overhead, high-pitched buzzing propellers getting louder and then fading away, outdoor city street.", 5, 305),
    "elevator": ("An old elevator arriving, electric motor hum slowing down, a heavy mechanical clunk, a two-note ding chime, then the doors rumbling open, indoor.", 6, 306),
    "reload": ("A semi-automatic pistol being reloaded: magazine inserted with a click, slide racked back and released with a sharp metallic snap, close foley, dry.", 2, 307),
    "glitch": ("Electronic interference crackling in a small loudspeaker, digital glitches, static bursts and buzzing, a broken radio signal, close.", 3, 308),
    "thunder": ("A single deep thunder clap rolling over a rainy city at night, rumbling between tall buildings, heavy rain, outdoor, distant.", 7, 309),
    "knock": ("Three firm knocks of a fist on a thin metal apartment door, hollow metallic thuds, concrete corridor, close perspective.", 3, 310),
}


def finish(src: Path, dst: Path) -> None:
    # Leading silence off, a short fade at the end, loudness like the other SFX (about -18 LUFS), OGG Vorbis 48 kHz stereo q5.
    flt = "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,afade=t=in:d=0.15,areverse,loudnorm=I=-18:TP=-1.5:LRA=11"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-af", flt, "-ar", "48000", "-ac", "2", "-c:a", "libvorbis", "-q:a", "5", str(dst)], check=True)


def main():
    names = sys.argv[1:] or list(CUES)
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        batch = subprocess.run(["ai-job", "batch", "kalvera-cues"], capture_output=True, text=True, check=True).stdout.strip()
        for name in names:
            prompt, secs, seed = CUES[name]
            g = tmp / f"{name}.json"
            g.write_text(json.dumps(graph(f"kalvera-cue-{name}", prompt, secs, seed)))
            subprocess.run(["ai-job", "submit-comfy", str(g), "--batch", batch, "--name", name, "--host", "laptop"], check=True)
        subprocess.run(["ai-job", "wait", batch, "--out", str(tmp / "raw")], check=True)
        for name in names:
            src = next((tmp / "raw" / name).glob("*.flac"))
            finish(src, HERE / f"sfx-{name}.ogg")
    print(f"wrote {len(names)} cues to {HERE}")


if __name__ == "__main__":
    main()
