#!/bin/bash
# Mythkeeper SFX: a missed blow, a short swish of a blade or club cutting empty air.
# Synthesised with ffmpeg only (no Strudel): 0.65 s of white noise through a band-pass whose centre sweeps from about 400 Hz up to 2.4 kHz and back down, peaking at 0.22 s, with a fast swell and a quick decay, panned from left to right as it passes.
# The core command (the band-pass is done in the frequency domain with afftfilt, pts/sr is the time in seconds, b*sr/(2*nb) the bin frequency):
#
#   ffmpeg -f lavfi -i "anoisesrc=d=0.65:c=white:r=48000:a=0.5:seed=7" -af "
#     aformat=channel_layouts=stereo,
#     afftfilt=win_size=1024:real='re*exp(-pow((b*sr/(2*nb)-(400+2000*exp(-pow((pts/sr-0.22)/0.13,2))))/(0.6*(400+2000*exp(-pow((pts/sr-0.22)/0.13,2)))),2))':imag='im*exp(-pow((b*sr/(2*nb)-(400+2000*exp(-pow((pts/sr-0.22)/0.13,2))))/(0.6*(400+2000*exp(-pow((pts/sr-0.22)/0.13,2)))),2))',
#     aeval='val(0)*if(lt(t,0.22),pow(t/0.22,2),exp(-(t-0.22)/0.09))*cos((0.25+0.5*t/0.65)*PI/2)|val(1)*if(lt(t,0.22),pow(t/0.22,2),exp(-(t-0.22)/0.09))*sin((0.25+0.5*t/0.65)*PI/2)',
#     highpass=f=150,afade=t=out:st=0.55:d=0.1" sfx-miss.raw.wav
#
# Then it is measured with loudnorm (print_format=json) and a plain volume gain brings it to -20 LUFS integrated before encoding to OGG Vorbis q5, 48 kHz stereo. Run from any directory: ./sfx-miss.sh writes sfx-miss.ogg next to this script.

set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
target=-20
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fc="(400+2000*exp(-pow((pts/sr-0.22)/0.13,2)))"
mask="exp(-pow((b*sr/(2*nb)-$fc)/(0.6*$fc),2))"
env="if(lt(t,0.22),pow(t/0.22,2),exp(-(t-0.22)/0.09))"
pan="(0.25+0.5*t/0.65)*PI/2"

ffmpeg -v error -y -f lavfi -i "anoisesrc=d=0.65:c=white:r=48000:a=0.5:seed=7" \
  -af "aformat=channel_layouts=stereo,afftfilt=win_size=1024:real='re*$mask':imag='im*$mask',aeval='val(0)*$env*cos($pan)|val(1)*$env*sin($pan)',highpass=f=150,afade=t=out:st=0.55:d=0.1" \
  "$tmp/raw.wav"

measured="$(ffmpeg -hide_banner -nostats -i "$tmp/raw.wav" -af "loudnorm=I=$target:TP=-1.5:print_format=json" -f null - 2>&1 | python3 -c "import sys, json; t = sys.stdin.read(); print(json.loads(t[t.rindex('{'):])['input_i'])")"
gain="$(python3 -c "print(round($target - ($measured), 2))")"

ffmpeg -v error -y -i "$tmp/raw.wav" -af "volume=${gain}dB" -ar 48000 -ac 2 -c:a libvorbis -q:a 5 "$here/sfx-miss.ogg"
echo "sfx-miss.ogg: measured $measured LUFS, applied ${gain} dB"
