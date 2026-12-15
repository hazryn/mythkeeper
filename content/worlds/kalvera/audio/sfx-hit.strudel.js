// Mythkeeper, Kalvera SFX: a landed blow or a round that finds its mark, a short punchy impact.
// One cycle = 0.6 s. A 909 kick and snare together with a dull brown noise thud for the body and a short distorted saw blip for an electric edge, almost dry.
// Render as a one-shot: render_music.py runs strudel-render sfx-hit.strudel.js -c 1 --tail 0.5 --no-loop, trims it to 0.8 s with a 0.3 s fade and normalises it to -18 LUFS.

setcps(1 / 0.6)

stack(
  // the impact: kick and snare at once
  s("[bd ~ ~ ~]").bank("RolandTR909")
    .gain(1),
  s("[sd ~ ~ ~]").bank("RolandTR909")
    .lpf(5000).gain(0.5).room(0.15).size(0.3),

  // the thud: a very short low noise burst
  s("[brown ~ ~ ~]")
    .attack(0.001).decay(0.12).sustain(0)
    .lpf(700).gain(1.5),

  // an electric edge: a distorted saw blip that drops in pitch
  note("[e2 ~ ~ ~]").s("sawtooth")
    .attack(0.001).decay(0.1).sustain(0)
    .penv(-12).pdecay(0.08)
    .lpf(1800).distort(0.6).gain(0.25)
)
