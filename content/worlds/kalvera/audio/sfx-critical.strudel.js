// Mythkeeper, Kalvera SFX: natural 20, a short bright neon flourish.
// One cycle = 2 s. A fast rising F major arpeggio on a square wave and a triangle an octave up, over a low sine swell, landing on a wide supersaw chord with a glassy echo (the world's music sits in F minor, so the major chord reads as a lucky break).
// Render as a one-shot: render_music.py runs strudel-render sfx-critical.strudel.js -c 1 --tail 1.5 --no-loop, trims it to 2.4 s with a 0.7 s fade and normalises it to -18 LUFS.

setcps(0.5)

stack(
  // square arpeggio climbing two octaves in the first half second
  note("[f4 a4 c5 f5 a5 c6 f6 ~ ~ ~ ~ ~ ~ ~ ~ ~]").s("square")
    .attack(0.002).decay(0.12).sustain(0.2).release(0.1)
    .lpf(5000).gain(0.22).pan(0.35)
    .delay(0.3).delaytime(0.125).delayfeedback(0.35),

  // triangle doubling an octave up, a step behind
  note("[~ a5 c6 f6 a6 c7 f7 ~ ~ ~ ~ ~ ~ ~ ~ ~]").s("triangle")
    .attack(0.002).decay(0.1).sustain(0.1)
    .gain(0.2).pan(0.65)
    .delay(0.35).delaytime(0.19).delayfeedback(0.4),

  // the landing chord: a wide supersaw that blooms and rings
  note("[~ ~ ~ ~ ~ ~ [f3,c4,f4,a4,c5,f5]@10]").s("supersaw")
    .attack(0.02).decay(0.6).sustain(0.4).release(0.6)
    .lpf(4500).gain(0.3).room(0.6).size(0.9),

  // sub swell underneath
  note("[f2@16]").s("sine")
    .attack(0.3).decay(0.8).sustain(0)
    .gain(0.2),

  // a high glassy ping on the landing with a long echo
  note("[~ ~ ~ ~ ~ ~ c7 ~ ~ ~ ~ ~ ~ ~ ~ ~]").s("sine")
    .attack(0.001).decay(0.5).sustain(0)
    .gain(0.18).pan(0.7)
    .delay(0.5).delaytime(0.25).delayfeedback(0.5).room(0.6)
)
