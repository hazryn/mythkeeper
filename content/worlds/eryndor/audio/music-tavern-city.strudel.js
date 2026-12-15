// Mythkeeper, Eryndor: the town inn, a busy and lively reel for a crowded taproom on a blizzard night, unlike the slow village tune of music-tavern.
// 4/4 at 104 BPM (one cycle = one bar, about 2.3 s), A dorian. Form: 16-bar tune played twice (render with -c 32): accordion leads first, a tin whistle takes the tune on the second pass while the accordion vamps the chords.
setcps(104 / 60 / 4)

const mel = "<[a4 c5 e5 a5 g5 e5 d5 c5] [b4 d5 g5 d5 b4 d5 g4 b4] [a4 c5 e5 c5 a4 e5 c5 a4] [b4@2 e5 g5 e5 d5 b4@2] [c5 e5 a5 e5 c5 e5 a5 g5] [g5 f#5 d5 b4 g4 b4 d5 f#5] [a5 f#5 d5 f#5 a5@2 f#5 d5] [e5 d5 b4 g4 e4@2 a4 b4] [c5 e5 g5 e5 c5 e5 g5 c6] [b5 a5 g5 d5 b4 d5 g5 b5] [a5 g5 e5 c5 a4 c5 e5 a5] [g5 f#5 e5 b4 g4 b4 e5 g5] [e5 g5 c6 g5 e5 c5 g4 c5] [d5 g5 b5 g5 d5 b4 g4 b4] [a4 d5 f#5 a5 f#5 d5 c5 b4] [a4@3 e5 a5@2 ~@2]>"

const chords = "<[a3,c4,e4] [g3,b3,d4] [a3,c4,e4] [g3,b3,e4] [a3,c4,e4] [g3,b3,d4] [f#3,a3,d4] [g3,b3,e4] [g3,c4,e4] [g3,b3,d4] [a3,c4,e4] [g3,b3,e4] [g3,c4,e4] [g3,b3,d4] [f#3,a3,d4] [a3,c4,e4]>"

const bass = "<[a2 ~ e2 ~ a2 ~ e2 a2] [g2 ~ d2 ~ g2 ~ d2 g2] [a2 ~ e2 ~ a2 ~ e2 a2] [e2 ~ b1 ~ e2 ~ b1 e2] [a2 ~ e2 ~ a2 ~ e2 a2] [g2 ~ d2 ~ g2 ~ d2 g2] [d2 ~ a1 ~ d2 ~ a1 d2] [e2 ~ b1 ~ e2 ~ g2 e2] [c2 ~ g2 ~ c2 ~ g2 c2] [g2 ~ d2 ~ g2 ~ d2 g2] [a2 ~ e2 ~ a2 ~ e2 a2] [e2 ~ b1 ~ e2 ~ b1 e2] [c2 ~ g2 ~ c2 ~ g2 c2] [g2 ~ d2 ~ g2 ~ d2 g2] [d2 ~ a1 ~ d2 ~ a1 d2] [a2 ~ e2 ~ a2 ~ ~ ~]>"

const first = "<1!16 0!16>"
const second = "<0!16 1!16>"

stack(
  // accordion: the tune on the first pass
  note(mel).s("gm_accordion").mask(first)
    .lpf(5000).gain(0.5).room(0.3).size(0.45),

  // tin whistle: the tune an octave up on the second pass, with a little vibrato
  note(mel).add(note(12)).s("gm_recorder").mask(second)
    .vib(5).vibmod(0.08).gain(0.5).room(0.35).size(0.5),

  // accordion vamping the chords on the off-beats of the second pass
  note(chords).struct("[~ x ~ x ~ x ~ x]").s("gm_accordion").mask(second)
    .decay(0.18).sustain(0.2).lpf(2600).gain(0.55).pan(0.35).room(0.25),

  // steel-string guitar chop on the off-beats throughout
  note(chords).struct("[~ x ~ x ~ x ~ x]").s("gm_acoustic_guitar_steel")
    .lpf(3200).gain(0.42).pan(0.62).room(0.25).size(0.4),

  // upright bass: root and fifth, walking into the next bar
  note(bass).s("gm_acoustic_bass")
    .lpf(900).gain(0.55).room(0.15),

  // bodhran: a low frame drum driving the eighths, accent on the beat
  note("[d2 ~ d2 d2 d2 ~ d2 d2]").velocity("[1 0 0.55 0.6 0.9 0 0.55 0.6]").s("gm_taiko_drum")
    .lpf(420).gain(0.3).room(0.2),

  // tambourine on two and four, a shake of the crowded room
  s("[~ tambourine ~ tambourine]").gain(4).hpf(2000).room(0.3).pan(0.7)
)
