// Mythkeeper, Kalvera: the calm city at night, slow pads under rain and neon, for walks through the Pierścień, maglev platforms and rooftops between scenes.
// Very slow: one cycle = one bar of 4/4 at 64 BPM (3.75 s), D minor with Dorian colour, 16 bars = 60 s (render_music.py renders it with -c 16 --tail 8 --lufs=-20).
// Chords, a 4-bar cycle heard four times: Dm9 | Bbmaj7 | Gm9 | A7sus4. A sine sub on the roots, a soft supersaw pad and a warm pad hold everything.
// Form: bars 1-4 pads and sub alone with a faint rain hiss. Bars 5-12 an electric piano phrase with a long echo and a half-time rim tick. Bars 9-16 glassy vibraphone droplets answer it. The last four bars thin out into the start.

setcps(64 / 60 / 4)

const chords = "<[d3,f3,a3,c4,e4] [bb2,d3,f3,a3] [g2,bb2,d3,f3,a3] [a2,d3,e3,g3]>"

const warm = "<[d3,a3,e4] [bb2,f3,a3] [g2,d3,a3] [a2,e3,g3]>"

const roots = "<d1 bb0 g0 a0>"

const phrase = "<[~@2 a4@2 c5@3 d5] [f5@4 e5@2 c5@2] [d5@6 ~@2] [~@2 e5@2 d5@2 a4@2] [~@2 a4@2 c5@3 e5] [f5@4 a5@2 g5@2] [e5@3 d5@3 c5@2] [d5@6 ~@2]>"

const drops = "<[~ ~ a4 ~ ~ ~ e5 ~] [~ ~ ~ f5 ~ ~ ~ ~] [~ d5 ~ ~ ~ a4 ~ ~] [~ ~ ~ ~ g4 ~ e5 ~]>"

const keys = "<0!4 1!8 0!4>"
const glass = "<0!8 1!8>"

stack(
  // soft supersaw pad, slow swell on every chord
  note(chords).s("supersaw")
    .attack(1.5).release(2.5)
    .lpf(1100).gain(0.14).room(0.7).size(0.95),

  // warm pad underneath, a little wider
  note(warm).s("gm_pad_warm")
    .attack(1).release(2.5)
    .lpf(1800).gain(0.45).pan(0.45).room(0.6).size(0.9),

  // sine sub on the roots
  note(roots).s("sine")
    .attack(0.4).release(1.5)
    .gain(0.2),

  // electric piano phrase with a long dotted echo
  note(phrase).s("gm_epiano1").mask(keys)
    .gain(0.7).room(0.6).size(0.9)
    .delay(0.45).delaytime(0.7).delayfeedback(0.45),

  // vibraphone droplets in the second half
  note(drops).s("gm_vibraphone").mask(glass)
    .gain(0.45).pan("<0.3 0.7>")
    .delay(0.5).delaytime(0.47).delayfeedback(0.5).room(0.7).size(0.9),

  // half-time rim tick and a muffled kick, like a far bass line through a wall
  s("~ ~ rim ~").bank("RolandTR808").mask(keys)
    .gain(1.5).room(0.5).size(0.8).pan(0.6),
  s("bd ~ ~ [~ bd]").bank("RolandTR808").mask("<0!4 1!8 0!4>")
    .lpf(300).gain(0.55),

  // faint rain hiss that breathes with each bar
  s("pink").attack(1.5).release(2)
    .hpf(3500).lpf(9000).gain(0.3).pan(0.5)
)
