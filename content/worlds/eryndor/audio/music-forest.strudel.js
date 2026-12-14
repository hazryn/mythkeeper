// Mythkeeper, Eryndor: the haunted forest at night, mysterious, eerie but beautiful, sparse.
// One cycle = one bar of 5 s (4/4 at 48 BPM), 16 bars = 80 s (render with -c 16 --tail 8).
// Harmony drifts in E minor with a raised fourth for a fairy-tale shimmer: Em(add9) | Cmaj7(#11) | Am9 | Bsus4 to B.

setcps(1 / 5)

stack(
  // soft warm pad holding each chord with slow swells
  note("<[e3,b3,f#4,g4] [c3,g3,b3,f#4] [a2,e3,g3,b3,c4] [b2,f#3,e4,a3] [e3,b3,f#4,g4] [c3,g3,b3,e4] [a2,e3,g3,c4] [b2,f#3,d#4,a3]>")
    .s("gm_pad_warm")
    .attack(1.5).release(3)
    .lpf(1600).gain(0.32).room(0.6).size(0.9),

  // halo pad an octave up, very quiet, for air
  note("<[b4,e5] [b4,f#5] [c5,e5] [b4,e5] [b4,g5] [b4,e5] [c5,e5] [a4,d#5]>")
    .s("gm_pad_halo")
    .attack(2.5).release(3)
    .lpf(3500).gain(0.16).pan(0.6).room(0.7).size(0.9),

  // glassy celesta notes, few per bar, echoing into the trees
  note("<[~ b5 ~ ~ ~ ~ f#5 ~] [~ ~ ~ a#5 ~ ~ ~ ~] [~ e6 ~ ~ ~ c6 ~ ~] [~ ~ ~ ~ ~ ~ ~ ~] [~ g5 ~ ~ b5 ~ ~ ~] [~ ~ ~ ~ ~ f#6 ~ ~] [~ ~ e5 ~ ~ ~ ~ ~] [~ ~ ~ ~ d#6 ~ ~ ~]>")
    .s("gm_celesta")
    .lpf(5000).gain(0.6).pan(0.35)
    .delay(0.4).delaytime(0.9375).delayfeedback(0.4)
    .room(0.7).size(0.9),

  // crystal shimmer, rarely, every other bar
  note("<~ [~ ~ e6 ~] ~ ~ ~ [~ b5 ~ ~] ~ ~>")
    .s("gm_fx_crystal")
    .lpf(5500).gain(1).pan(0.75).room(0.8).size(1),

  // low soft bass note under each chord
  note("<e2 c2 a1 b1 e2 c2 a1 b1>")
    .s("gm_contrabass")
    .attack(0.8).release(3)
    .lpf(500).gain(0.35).room(0.4)
)
