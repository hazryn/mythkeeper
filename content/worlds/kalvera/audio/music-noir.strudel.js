// Mythkeeper, Kalvera: investigation, tense noir for questioning witnesses, reading a dead woman's logs and walking a corridor that should be empty.
// One cycle = one bar of 4/4 at 76 BPM (3.16 s), swing written as triplets, D minor, 20 bars = 63.2 s (render_music.py renders it with -c 20 --tail 5 --lufs=-20).
// Chords, a 4-bar cycle heard five times: Dm(maj7) | Bb7 | Gm6 | A7b9. A muted upright bass ostinato, soft brushes and a rim on two and four run through the whole loop.
// Form: bars 1-4 bass, brushes and muted piano stabs. Bars 5-12 a muted trumpet asks questions. Bars 13-20 a vibraphone answers them with a low saw drone underneath; the drone falls away as the loop turns back.

setcps(76 / 60 / 4)

const bass = "<[d2@2 ~ a1@2 d2 [f2 ~ e2] ~ c#2] [bb1@2 ~ f2@2 bb1 [ab2 ~ f2] ~ d2] [g1@2 ~ d2@2 g1 [bb1 ~ e2] ~ g2] [a1@2 ~ e2@2 a1 [g2 ~ bb1] ~ c#2]>"

const stabs = "<[d3,f3,a3,c#4] [bb2,d3,f3,ab3] [g2,bb2,d3,e3] [a2,c#3,g3,bb3]>"

const trumpet = "<[~@4 a4@2 f4@2] [ab4@3 f4 d4@4] [~@2 e4 g4 bb4@4] [a4@6 ~@2] [~@4 d5@2 c#5@2] [d5@2 ab4@2 f4@4] [e4@3 g4 bb4@2 a4@2] [c#5@6 ~@2]>"

const vibes = "<[~ f4 ~ a4 ~ c#5 ~ ~] [~ ~ ab4 ~ d5 ~ ~ ~] [~ e4 ~ bb4 ~ ~ g4 ~] [~ ~ c#5 ~ bb4 ~ g4 ~]>"

const drone = "<d2 bb1 g1 a1>"

const horn = "<0!4 1!8 0!8>"
const answer = "<0!12 1!8>"

stack(
  // muted upright bass, swung ostinato around the root
  note(bass).s("gm_acoustic_bass")
    .lpf(1200).gain(0.45).room(0.2).size(0.4),

  // muted piano stabs on the off-beats, short and dark
  note(stabs).struct("[~ ~ x] ~ [~ ~ x] [~ x ~]").s("piano")
    .release(0.15).lpf(1400)
    .gain(0.45).pan(0.4).room(0.35).size(0.6),

  // brushes: swung swishes of pink noise and a soft rim on two and four
  s("[pink ~ pink] [pink ~ pink] [pink ~ pink] [pink ~ pink]")
    .attack(0.02).decay(0.18).sustain(0)
    .hpf(1800).lpf(5000).gain("[0.7 ~ 0.4]*4").pan(0.55),
  s("~ rim ~ rim").bank("RolandTR808")
    .lpf(2500).gain(0.9).room(0.4).size(0.6).pan(0.45),
  s("bd ~ ~ ~ ~ ~ [~ ~ bd] ~").bank("RolandTR808")
    .lpf(220).gain(0.45),

  // muted trumpet asking questions in bars 5-12
  note(trumpet).s("gm_muted_trumpet").mask(horn)
    .gain(0.9).pan(0.6).room(0.5).size(0.8)
    .delay(0.2).delaytime(0.53).delayfeedback(0.3),

  // vibraphone answers in bars 13-20
  note(vibes).s("gm_vibraphone").mask(answer)
    .gain(0.6).pan(0.35).room(0.55).size(0.8)
    .delay(0.25).delaytime(0.53).delayfeedback(0.35),

  // low saw drone under the vibraphone, a held breath
  note(drone).s("sawtooth").mask(answer)
    .attack(1.2).release(1.5)
    .lpf(380).gain(0.16),

  // a thin high string note that never resolves, every fourth bar
  note("<~ ~ ~ [~ ~ bb5@2]>").s("gm_tremolo_strings")
    .attack(0.6).release(1.5)
    .lpf(3000).gain(0.6).pan(0.7).room(0.6).size(0.9)
)
