// Mythkeeper, Eryndor: combat, tense driving fight music for battles in the dark woods around Brzeziny. Folk horror, not heroic.
// 4/4 at 120 BPM (one cycle = one bar of 2 s), D minor with a Phrygian flat second (Eb), 32 bars = 64 s (render with -c 32 --tail 4 --lufs=-20, then encode to OGG Vorbis q5, 48 kHz stereo after an ffmpeg loudnorm measurement).
// Harmony per bar, repeated four times: Dm | Dm | Eb | Dm | Bb | Gm | A | A. A restless cello ostinato in eighths and low taiko in 3-3-2 run through the whole loop.
// Form: A (bars 1-8) cello, taiko, low strings. B (9-16) adds timpani, backbeat drum and high tremolo. C (17-24) adds a keening violin line and sparse dissonant brass hits. D (25-32) drops the brass and tremolo, a low choir creeps in, and it falls back into A.

setcps(120 / 60 / 4)

const ostinato = "<[d3 d3 a3 d3 bb3 a3 f3 d3] [d3 d3 a3 d3 bb3 a3 e3 f3] [eb3 eb3 bb3 eb3 c4 bb3 g3 eb3] [d3 d3 a3 d3 bb3 a3 f3 e3] [bb2 bb2 f3 bb2 g3 f3 d3 bb2] [g2 g2 d3 g2 eb3 d3 bb2 g2] [a2 a2 e3 a2 f3 e3 c#3 a2] [a2 a2 e3 a2 bb2 a2 c#3 e3]>"

const chords = "<[d3,a3,f4] [d3,a3,f4] [eb3,bb3,g4] [d3,a3,f4] [bb2,f3,d4] [g2,d3,bb3] [a2,e3,c#4] [a2,e3,bb3,c#4]>"

const roots = "<d2 d2 eb2 d2 bb1 g1 a1 a1>"

const secBC = "<0!8 1!16 0!8>"
const secCD = "<0!16 1!16>"
const secD = "<0!24 1!8>"

stack(
  // cello ostinato: the restless engine, short bowed eighths
  note(ostinato).s("gm_cello")
    .release(0.12)
    .lpf(2200).gain(1.25).pan(0.4).room(0.3).size(0.5),

  // low string chords swelling under each bar
  note(chords).s("gm_string_ensemble_1")
    .attack(0.4).release(1)
    .lpf(1600).gain(0.4).room(0.45).size(0.7),

  // contrabass holding the root, dark weight under the cello
  note(roots).s("gm_contrabass")
    .attack(0.1).release(0.8)
    .lpf(500).gain(0.5),

  // low taiko in 3-3-2, with a rolling fill on every eighth bar
  note("<[c2 ~ ~ c2 ~ ~ c2 ~]!7 [c2 ~ c2 c2 c2 c2 [c2 c2] c2]>").s("gm_taiko_drum")
    .lpf(900).gain(0.7).room(0.25).size(0.5),

  // higher drum on two and four from section B on, a war-march pulse
  note("[~ g2 ~ g2]").s("gm_taiko_drum").mask("<0!8 1!24>")
    .lpf(1500).gain(0.45).pan(0.6).room(0.3).size(0.5),

  // timpani on the root at each downbeat in section B and C
  note(roots).s("gm_timpani").mask(secBC)
    .lpf(800).gain(0.7).room(0.35).size(0.6),

  // high tremolo strings, a thin nervous shimmer over section B and C
  note("<[d5,a5] [d5,a5] [eb5,bb5] [d5,a5] [d5,f5] [d5,g5] [c#5,e5] [c#5,a5]>").s("gm_tremolo_strings").mask(secBC)
    .attack(0.3).release(0.8)
    .lpf(3500).gain(0.4).pan(0.65).room(0.5).size(0.7),

  // keening violin line in C and D, a folk lament bent towards the flat second
  note("<[a4@3 bb4] [a4@2 g4 f4] [g4@3 f4] [e4 f4 e4 d4] [f4@3 g4] [d4@2 eb4 d4] [c#4@4] [e4@2 c#4 a3]>").s("gm_violin").mask(secCD)
    .attack(0.08).release(0.6)
    .vib(5).vibmod(0.15)
    .lpf(4000).gain(0.8).pan(0.3).room(0.5).size(0.7),

  // dissonant brass hits, sparingly: four stabs from the end of B through C
  note("<[[d3,eb3,a3] ~ ~ ~] ~ ~ ~ [[bb2,b2,f3] ~ ~ ~] ~ [~ ~ ~ [g2,ab2,d3]] [[a2,bb2,e3] ~ ~ ~]>").s("gm_brass_section").mask("<0!15 1!9 0!8>")
    .release(0.3)
    .lpf(1800).gain(0.75).room(0.45).size(0.7),

  // low choir creeping in during D, horror under the drive
  note("<[d3,a3] [d3,a3] [eb3,bb3] [d3,a3] [d3,f3] [d3,g3] [c#3,e3] [c#3,e3]>").s("gm_choir_aahs").mask(secD)
    .attack(1).release(1.2)
    .lpf(1800).gain(0.6).pan(0.5).room(0.6).size(0.8)
)
