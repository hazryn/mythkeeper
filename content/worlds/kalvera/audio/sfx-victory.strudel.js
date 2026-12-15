// Mythkeeper, Kalvera SFX: a fight won, a short bittersweet synth resolution rather than a fanfare.
// One cycle = 3 s. Supersaw chords move Db, Eb, then settle on a long F major (the bright end of the F minor title theme), with a square lead rising to the major third, a triangle arpeggio rolling into the last chord and a soft sub.
// Render as a one-shot: render_music.py runs strudel-render sfx-victory.strudel.js -c 1 --tail 1.5 --no-loop, trims it to 3.8 s with a 1.2 s fade and normalises it to -18 LUFS.

setcps(1 / 3)

stack(
  // supersaw chords: Db, Eb, then a long F major
  note("[[db3,f3,ab3,db4] [eb3,g3,bb3,eb4] [f3,a3,c4,f4]@4]").s("supersaw")
    .attack(0.05).release(1)
    .lpf(2600).gain(0.22).room(0.6).size(0.9),

  // square lead: f, g, then the major third held
  note("[f5 g5 a5@4]").s("square")
    .attack(0.01).release(0.8)
    .vib(5).vibmod(0.1)
    .lpf(3000).gain(0.14).pan(0.6).room(0.6).size(0.9)
    .delay(0.3).delaytime(0.25).delayfeedback(0.35),

  // triangle arpeggio rolling into the final chord
  note("[~ ~ ~ ~ [f4 a4 c5 f5 a5 c6 ~ ~]@8]").s("triangle")
    .attack(0.002).decay(0.25).sustain(0)
    .gain(0.22).pan(0.35)
    .delay(0.3).delaytime(0.375).delayfeedback(0.35),

  // soft sub on the roots
  note("[db2 eb2 f2@4]").s("sine")
    .attack(0.05).release(0.8)
    .gain(0.35)
)
