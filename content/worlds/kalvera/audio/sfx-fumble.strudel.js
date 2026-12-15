// Mythkeeper, Kalvera SFX: natural 1, a system error that is half a joke.
// One cycle = 1.6 s. Two short low error buzzes, a sample-rate-crushed noise hiccup, then a detuned saw that powers down, its pitch sagging two octaves like a dying implant, over a dull 808 thump.
// Render as a one-shot: render_music.py runs strudel-render sfx-fumble.strudel.js -c 1 --tail 1 --no-loop, trims it to 1.9 s with a 0.4 s fade and normalises it to -18 LUFS.

setcps(1 / 1.6)

stack(
  // two error buzzes, a flat second apart
  note("[b2 ~ c3 ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~]").s("square")
    .attack(0.002).decay(0.09).sustain(0.6).release(0.03)
    .lpf(1800).gain(0.25),

  // a short glitch of crushed noise between the buzzes and the fall
  s("[~ ~ ~ white ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~]")
    .attack(0.001).decay(0.08).sustain(0)
    .coarse(12).lpf(5000).gain(0.25).pan(0.6),

  // the power-down: a detuned saw whose pitch sags two octaves
  note("[~ ~ ~ ~ [c4,c#4]@12]").s("sawtooth")
    .attack(0.01).decay(1.1).sustain(0)
    .penv(-24).pattack(0.01).pdecay(0.9)
    .lpf(2400).lpenv(-2).lpdecay(0.8)
    .gain(0.3).room(0.3).size(0.5),

  // a dull low thump under the fall
  s("[~ ~ ~ ~ bd ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~]").bank("RolandTR808")
    .lpf(300).gain(0.7)
)
