// Mythkeeper, Eryndor: creeping dread, a dark ambient drone for horror scenes in and around Brzeziny.
// Very slow: one cycle = one bar of 6 s (4/4 at 40 BPM), 16 bars = 96 s (render with -c 16 --tail 8).
// C minor drone that slides to the flat second and the tritone, with sparse dissonant plucks and a distant bell every four bars.

setcps(1 / 6)

stack(
  // low bowed strings: long swelling chords, root and fifth with the flat second and tritone creeping in
  note("<[c2,g2] [c2,g2] [c2,ab2] [c2,g2] [db2,ab2] [c2,g2] [c2,f#2] [c2,g2]>")
    .s("gm_string_ensemble_1")
    .attack(2.5).release(3)
    .lpf(900).gain(0.45).room(0.6).size(0.9),

  // dark sub drone: filtered saw an octave below, steady under everything
  note("c1").s("sawtooth")
    .attack(2).sustain(1).release(3)
    .lpf(160).gain(0.18),

  // cello: a slow moaning line, entering every other bar
  note("<~ [eb3@3 d3] ~ [db3@2 c3@2] ~ [f#3@3 g3] ~ [ab3@2 g3@2]>")
    .s("gm_cello")
    .attack(1.2).release(2.5)
    .lpf(1400).gain(0.65).pan(0.35).room(0.6).size(0.9),

  // sparse dissonant plucks, placed rarely and far apart
  note("<[~ ~ ~ ~ ~ eb4 ~ ~] [~ ~ ~ ~ ~ ~ ~ ~] [~ ~ d5 ~ ~ ~ ~ ~] [~ ~ ~ ~ ~ ~ ~ f#4] [~ ~ ~ ~ ~ ~ ~ ~] [~ db5 ~ ~ ~ ~ ~ ~] [~ ~ ~ ~ ~ ~ g4 ~] [~ ~ ~ ~ ~ ~ ~ ~]>")
    .s("gm_pizzicato_strings")
    .lpf(2500).gain(1.2).pan(0.7)
    .delay(0.35).delaytime(1.5).delayfeedback(0.35)
    .room(0.7).size(0.9),

  // distant church bell, once every four bars
  note("<c4 ~ ~ ~ ab3 ~ ~ ~>")
    .s("gm_tubular_bells")
    .lpf(1200).gain(1.1).pan(0.25)
    .room(0.9).size(1),

  // high glassy tremolo, a thin unease that fades in and out
  note("<~ ~ [~ g5] ~ ~ ~ [~ ab5] ~>")
    .s("gm_tremolo_strings")
    .attack(2).release(2.5)
    .lpf(3000).gain(0.4).pan(0.6).room(0.7).size(0.9)
)
