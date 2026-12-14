// Mythkeeper SFX: a landed blow, a short heavy impact.
// One cycle = 0.6 s. A low taiko and a deep tom strike together with a dull brown noise thud for the body of the blow and a muted low pizzicato for a woody crack, almost dry.
// Render as a one-shot: strudel-render sfx-hit.strudel.js -c 1 --tail 0.5 --no-loop -o sfx-hit.wav, then trim to 0.8 s with a 0.3 s fade and normalise with ffmpeg to -18 LUFS behind a light peak limiter that keeps true peak under -1.5 dBTP (Vorbis q5, 48 kHz stereo).

setcps(1 / 0.6)

stack(
  // the impact: low taiko and a deep melodic tom
  note("[c2 ~ ~ ~]").s("gm_taiko_drum")
    .lpf(1200).gain(1.3).room(0.15).size(0.4),
  note("[g1 ~ ~ ~]").s("gm_melodic_tom")
    .lpf(900).gain(0.6).room(0.15).size(0.4),

  // the thud: a very short low noise burst
  s("[brown ~ ~ ~]")
    .attack(0.001).decay(0.12).sustain(0)
    .lpf(700).gain(3),

  // a woody crack on top: muted low pizzicato cluster
  note("[[d2,eb2,a2] ~ ~ ~]").s("gm_pizzicato_strings")
    .lpf(2500).gain(0.4).room(0.15).size(0.4)
)
