// Mythkeeper, Kalvera SFX: a fight begins, a short darksynth hit.
// One cycle = 2 s. A 909 kick and a big roomy clap on the downbeat, a distorted saw cluster on E, F and B (the flat second and the tritone of the combat music) whose filter snaps shut, a low saw growl ringing out underneath, a sub that drops an octave, and a crushed noise tail.
// Render as a one-shot: render_music.py runs strudel-render sfx-combat.strudel.js -c 1 --tail 1.5 --no-loop, trims it to 2.4 s with a 0.6 s fade and normalises it to -18 LUFS.

setcps(0.5)

stack(
  // the hit: kick doubled by a roomy clap, with a smaller kick a beat later
  s("[bd ~ ~ ~ ~ ~ ~ ~]").bank("RolandTR909")
    .gain(0.9),
  s("[cp ~ ~ ~ ~ ~ ~ ~]").bank("RolandTR909")
    .gain(0.6).room(0.7).size(0.85),
  s("[~ ~ bd ~ ~ ~ ~ ~]").bank("RolandTR909")
    .lpf(600).gain(0.4),

  // distorted saw cluster with a filter snapping shut
  note("[[e2,f2,b2,e3] ~ ~ ~]").s("sawtooth")
    .attack(0.002).decay(0.6).sustain(0.2).release(0.4)
    .lpf(300).lpenv(5).lpdecay(0.25).lpq(6)
    .distort(0.7).gain(0.3).room(0.4).size(0.7),

  // a low distorted saw growl ringing out under the hit
  note("[e1@4]").s("sawtooth")
    .attack(0.005).decay(1.6).sustain(0)
    .lpf(500).distort(0.5).gain(0.22).room(0.3).size(0.6),

  // sub dropping an octave
  note("[e2 ~ ~ ~]").s("sine")
    .attack(0.002).decay(0.9).sustain(0)
    .penv(-12).pdecay(0.6)
    .gain(0.45),

  // crushed noise tail drifting off to the right
  s("[white ~ ~ ~]")
    .attack(0.005).decay(0.7).sustain(0)
    .coarse(8).hpf(1500).lpf(7000).gain(0.3).pan(0.7).room(0.6)
)
