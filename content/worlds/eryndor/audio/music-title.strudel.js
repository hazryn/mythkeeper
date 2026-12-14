// Mythkeeper, Eryndor: title and lobby theme, melancholic and inviting, A minor, slow.
// One cycle = one bar of 4/4 at 66 BPM (3.64 s); the 8-bar theme is heard three times, 24 bars = 87 s (render with -c 24 --tail 6).
// Motif: a rising A minor triad (a c e) that falls back home. Pass 1 soft piano, pass 2 cello, pass 3 flute over harp.
// Chords: Am | F | C | G | Am | F | Dm | E.

setcps(66 / 60 / 4)

const theme = "<[a4 c5 e5@2] [f5@2 e5 c5] [e5@2 d5 c5] [d5@3 b4] [a4 c5 e5@2] [a5@2 g5 f5] [e5 d5 c5 d5] [b4@2 g#4@2]>"

const arp = "<[a2 e3 a3 c4 e4 c4 a3 e3] [f2 c3 f3 a3 c4 a3 f3 c3] [c3 g3 c4 e4 g4 e4 c4 g3] [g2 d3 g3 b3 d4 b3 g3 d3] [a2 e3 a3 c4 e4 c4 a3 e3] [f2 c3 f3 a3 c4 a3 f3 c3] [d3 a3 d4 f4 a4 f4 d4 a3] [e2 b2 e3 g#3 b3 g#3 e3 b2]>"

const pass1 = "<1!8 0!16>"
const pass2 = "<0!8 1!8 0!8>"
const pass3 = "<0!16 1!8>"

stack(
  // piano: the motif, first pass alone
  note(theme).s("piano").mask(pass1)
    .gain(0.85).room(0.5).size(0.8),

  // piano accompaniment: gentle eighth-note arpeggios, from the second pass on
  note(arp).s("piano").mask("<0!8 1!16>")
    .lpf(2500).gain(0.3).room(0.5).size(0.8),

  // cello sings the motif an octave down on the second pass
  note(theme).sub(note(12)).s("gm_cello").mask(pass2)
    .attack(0.08).release(0.8)
    .gain(0.7).pan(0.4).room(0.5).size(0.8),

  // flute carries the motif on the third pass
  note(theme).s("gm_flute").mask(pass3)
    .vib(4).vibmod(0.1)
    .gain(0.45).pan(0.6).room(0.55).size(0.8),

  // harp doubles the arpeggio on the third pass, softly
  note(arp).add(note(12)).s("gm_orchestral_harp").mask(pass3)
    .lpf(3500).gain(0.25).pan(0.7).room(0.5).size(0.8),

  // string pad holding the chords throughout
  note("<[a2,e3,a3,c4] [f2,c3,f3,a3] [c3,g3,c4,e4] [g2,d3,g3,b3] [a2,e3,a3,c4] [f2,c3,f3,a3] [d3,a3,d4,f4] [e2,b2,e3,g#3]>")
    .s("gm_string_ensemble_2")
    .attack(1).release(2)
    .lpf(1800).gain(0.17).room(0.6).size(0.9)
)
