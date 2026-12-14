// Mythkeeper SFX: natural 20, a short bright magical shimmer.
// One cycle = 2 s. A quick rising A major arpeggio on celesta and glockenspiel over a harp sweep, landing on a held shimmering chord.
// Render as a one-shot: strudel-render sfx-critical.strudel.js -c 1 --tail 1.5 --no-loop --lufs=-18, generate_ambience.py does this and trims to 2.3 s with a fade.

setcps(0.5)

stack(
  // celesta arpeggio climbing two octaves in the first half second
  note("[a5 c#6 e6 a6 c#7 e7 ~ ~ ~ ~ ~ ~ ~ ~ ~ ~]").s("gm_celesta")
    .gain(0.7).room(0.5).size(0.8),

  // glockenspiel sparkles a step behind the celesta
  note("[~ e6 a6 c#7 e7 a7 ~ ~ ~ ~ ~ ~ ~ ~ ~ ~]").s("gm_glockenspiel")
    .gain(1.4).pan(0.7).room(0.6).size(0.8),

  // harp sweep underneath
  note("[a3 c#4 e4 a4 c#5 e5 a5 c#6 ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~]").s("gm_orchestral_harp")
    .gain(0.65).pan(0.3).room(0.5).size(0.8),

  // held halo chord that blooms as the arpeggio lands
  note("[~ ~ ~ [a4,c#5,e5,a5]@13]").s("gm_pad_halo")
    .attack(0.15).release(0.8)
    .gain(0.25).room(0.6).size(0.9),

  // crystal shimmer on the arrival
  note("[~ ~ ~ ~ ~ a6@11]").s("gm_fx_crystal")
    .gain(1.5).pan(0.6).room(0.7).size(0.9)
)
