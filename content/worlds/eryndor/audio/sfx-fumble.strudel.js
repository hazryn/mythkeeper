// Mythkeeper SFX: natural 1, a comic but ominous stinger.
// One cycle = 1.5 s. A dull low wooden bonk, then a dark "sad trombone" fall in C minor: three short sighs and a long wobbling last note, doubled by tuba an octave down.
// Render as a one-shot: strudel-render sfx-fumble.strudel.js -c 1 --tail 1 --no-loop --lufs=-18, generate_ambience.py does this and trims to 1.8 s with a fade.

setcps(1 / 1.5)

stack(
  // the bonk: low taiko with a hollow woodblock on top
  note("[c2 ~ ~ ~ ~ ~ ~ ~]").s("gm_taiko_drum")
    .lpf(900).gain(0.9),
  note("[g3 ~ ~ ~ ~ ~ ~ ~]").s("gm_woodblock")
    .lpf(2500).gain(0.5),

  // trombone: eb, d, db, then a long c with a slow wobble
  note("[~ eb3 d3 db3 c3@4]").s("gm_trombone")
    .vib(5).vibmod(0.35)
    .lpf(1500).gain(0.6).room(0.35).size(0.6),

  // tuba doubling an octave below for weight and darkness
  note("[~ eb2 d2 db2 c2@4]").s("gm_tuba")
    .lpf(800).gain(0.5).room(0.3).size(0.6)
)
