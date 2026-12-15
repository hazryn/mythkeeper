// Mythkeeper, Kalvera: combat, a driving darksynth fight for shootouts in wet alleys, on capsule tower stairs and on the canals of the Muł.
// 4/4 at 125 BPM (one cycle = one bar of 1.92 s), E minor with a Phrygian flat second (F), 32 bars = 61.4 s (render_music.py renders it with -c 32 --tail 3 --lufs=-20).
// Harmony per bar, repeated four times: Em | Em | C | D | Em | Em | F | B. A distorted rolling saw bass in sixteenths and a four-on-the-floor kick run through the whole loop.
// Form: A (bars 1-8) kick, bass, offbeat supersaw stabs, a low riser into B. B (9-16) adds the clap, sixteenth hats and a square arpeggio. C (17-24) adds a distorted saw lead and open hats. D (25-32) drops the lead, a metallic pad and a tom pulse take over, the last bar breaks into A.

setcps(125 / 60 / 4)

const roots = "<e1 e1 c1 d1 e1 e1 f1 b0>"

const stabs = "<[e3,g3,b3] [e3,g3,b3] [e3,g3,c4] [d3,f#3,a3] [e3,g3,b3] [e3,g3,b3] [f3,a3,c4] [d#3,f#3,b3]>"

const arp = "<[e4 g4 b4 e5]*4 [e4 g4 b4 e5]*4 [c4 e4 g4 c5]*4 [d4 f#4 a4 d5]*4 [e4 g4 b4 e5]*4 [e4 b4 g4 e5]*4 [f4 a4 c5 f5]*4 [d#4 f#4 b4 d#5]*4>"

const lead = "<[e5@3 g5@3 f#5@2] [e5@2 d5@2 b4@4] [c5@3 e5@3 g5@2] [f#5@4 a5@2 f#5@2] [g5@3 b5@3 a5@2] [g5@2 f#5@2 e5@4] [f5@3 e5@3 c5@2] [d#5@4 f#5@2 b4@2]>"

const secB = "<0!8 1!24>"
const secC = "<0!16 1!8 0!8>"
const secCD = "<0!16 1!16>"
const secD = "<0!24 1!8>"
const lastBar = "<1!31 0>"

stack(
  // four-on-the-floor kick, the last bar of the loop breaks to a half-time pair
  s("bd*4").bank("RolandTR909").mask(lastBar)
    .gain(0.25),
  s("<~!31 [bd ~ ~ ~ bd ~ bd bd]>").bank("RolandTR909")
    .gain(0.25),

  // rolling distorted saw bass: rests on the kick, plays the three sixteenths after it
  note(roots).struct("[~ x x x]*4").s("sawtooth")
    .attack(0.003).decay(0.1).sustain(0.4).release(0.05)
    .lpf(500).lpenv(3).lpdecay(0.08).lpq(4)
    .distort(0.6).gain(0.42),

  // sub under the bass, one long note per bar
  note(roots).s("sine")
    .attack(0.01).release(0.2)
    .gain(0.32),

  // offbeat supersaw chord stabs in A and D
  note(stabs).struct("[~ x]*4").s("supersaw").mask("<1!8 0!16 1!8>")
    .attack(0.005).decay(0.12).sustain(0)
    .lpf(2600).gain(0.45).room(0.35).size(0.6),

  // clap and snare on two and four from B on
  s("~ cp ~ cp").bank("RolandTR909").mask(secB)
    .gain(0.7).room(0.4).size(0.6),
  s("~ sd ~ sd").bank("RolandTR909").mask(secB)
    .gain(0.55).room(0.3).size(0.5),

  // sixteenth hats with an accent pattern, open hats in C and D
  s("hh*16").bank("RolandTR909").mask(secB)
    .gain("[0.4 0.2 0.3 0.2]*4").pan(0.6),
  s("[~ oh]*4").bank("RolandTR909").mask(secCD)
    .gain(0.22).pan(0.4),

  // square arpeggio with a short echo in B and C
  note(arp).s("square").mask("<0!8 1!16 0!8>")
    .attack(0.002).decay(0.08).sustain(0)
    .lpf(3000).gain(0.3).pan(0.3)
    .delay(0.3).delaytime(0.36).delayfeedback(0.3),

  // distorted saw lead in C
  note(lead).s("sawtooth").mask(secC)
    .attack(0.01).release(0.2)
    .vib(6).vibmod(0.1)
    .lpf(2800).distort(0.4).gain(0.28).room(0.4).size(0.7)
    .delay(0.25).delaytime(0.36).delayfeedback(0.3),

  // metallic pad over D
  note(stabs).s("gm_pad_metallic").mask(secD)
    .attack(0.4).release(1)
    .lpf(2500).gain(0.3).room(0.5).size(0.8),

  // tom pulse in 3-3-2 under D
  s("lt ~ ~ lt ~ ~ mt ~").bank("RolandTR909").mask(secD)
    .gain(0.22).room(0.3),

  // noise riser across the last bar of each section
  s("<~!7 white>").attack(1.8).release(0.05)
    .hpf(2500).gain(0.3).pan(0.5)
)
