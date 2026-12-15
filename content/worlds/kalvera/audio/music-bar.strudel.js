// Mythkeeper, Kalvera: a cheap bar at night (Pod Rurą and its kind), lo-fi noir jazz from a tired speaker behind the counter.
// One cycle = one bar of 4/4 at 84 BPM (2.86 s), swing written as triplets, C minor, 24 bars = 68.6 s (render_music.py renders it with -c 24 --tail 5 --lufs=-20).
// Chords, an 8-bar cycle heard three times: Dm7b5 | G7b9 | Cm9 | Cm9 | Fm9 | Bb13 | Ebmaj7 | Abmaj7 G7. Walking upright bass, dusty electric piano comping, lazy brushed drums and a soft vinyl crackle all the way through; everything is low-passed like an old speaker.
// Form: pass 1 the electric piano alone plays the tune, pass 2 a breathy tenor sax takes it, pass 3 a vibraphone plays a lighter variation.

setcps(84 / 60 / 4)

const chords = "<[d3,ab3,c4,f4] [g2,f3,b3,ab4] [c3,eb3,bb3,d4] [c3,g3,bb3,d4] [f2,eb3,ab3,c4] [bb2,ab3,d4,g4] [eb3,g3,bb3,d4] [[ab2,g3,c4,eb4] [g2,f3,b3,ab4]]>"

const walk = "<[d2 f2 ab2 c3] [g2 b2 d3 f2] [c2 eb2 g2 bb2] [c3 bb2 g2 a2] [f2 ab2 c3 eb3] [bb1 d2 f2 ab2] [eb2 g2 bb2 d3] [ab2 c3 g2 b1]>"

const tune = "<[~@2 c5@2 eb5@3 f5] [ab4@3 g4 f4@4] [eb4@2 g4@2 bb4@3 d5] [c5@6 ~@2] [~@2 eb5@2 ab5@3 g5] [f5@3 d5 ab4@4] [g4@2 bb4@2 d5@3 eb5] [c5@3 b4 g4@2 ~@2]>"

const vibes = "<[~ c4 eb4 f4 ~ g4 ~ ~] [~ ab4 ~ g4 f4 ~ ~ ~] [~ ~ eb4 g4 bb4 ~ d5 ~] [c5 ~ ~ ~ g4 ~ ~ ~] [~ ab4 c5 ~ eb5 ~ ~ ~] [d5 ~ ab4 ~ f4 ~ ~ ~] [~ g4 bb4 ~ d5 ~ eb5 ~] [~ c5 ~ b4 ~ g4 ~ ~]>"

const pass1 = "<1!8 0!16>"
const pass2 = "<0!8 1!8 0!8>"
const pass3 = "<0!16 1!8>"

stack(
  // walking upright bass in quarters
  note(walk).s("gm_acoustic_bass")
    .lpf(1100).gain(0.45).room(0.2).size(0.4),

  // electric piano comping, swung and dusty
  note(chords).struct("[x ~ ~] [~ ~ x] ~ [~ ~ x]").s("gm_epiano1")
    .release(0.3).lpf(2000)
    .gain(0.45).pan(0.4).room(0.4).size(0.6),

  // pass 1: the electric piano plays the tune
  note(tune).s("gm_epiano1").mask(pass1)
    .lpf(2600).gain(0.7).pan(0.55).room(0.45).size(0.7),

  // pass 2: a breathy tenor sax takes it
  note(tune).sub(note(12)).s("gm_tenor_sax").mask(pass2)
    .attack(0.03).release(0.4)
    .lpf(2400).gain(0.75).pan(0.6).room(0.5).size(0.75),

  // pass 3: a vibraphone variation
  note(vibes).s("gm_vibraphone").mask(pass3)
    .lpf(3500).gain(0.6).pan(0.6).room(0.5).size(0.7)
    .delay(0.15).delaytime(0.36).delayfeedback(0.25),

  // lazy brushed drums: swung swish, rim on two and four, a muffled kick
  s("[pink ~ pink] [pink ~ pink] [pink ~ pink] [pink ~ pink]")
    .attack(0.02).decay(0.16).sustain(0)
    .hpf(1500).lpf(4500).gain("[0.65 ~ 0.35]*4").pan(0.55),
  s("~ rim ~ rim").bank("RolandTR808")
    .lpf(2200).gain(0.8).room(0.3).size(0.5).pan(0.45),
  s("bd ~ [~ ~ bd] ~").bank("RolandTR808")
    .lpf(200).gain(0.5),

  // vinyl crackle: sparse tiny clicks of white noise
  s("white*32").degradeBy(0.82)
    .attack(0.0005).decay(0.004).sustain(0)
    .hpf(2500).lpf(7000).gain(0.8).pan("[0.3 0.7]*16"),

  // faint record hiss
  s("pink").attack(0.5).release(0.5)
    .hpf(3000).lpf(7000).gain(0.09)
)
