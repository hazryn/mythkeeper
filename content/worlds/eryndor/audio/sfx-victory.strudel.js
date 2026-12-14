// Mythkeeper SFX: a fight won, a short bittersweet resolution rather than a fanfare.
// One cycle = 3 s. Strings move from Bb over D through A suspended to A, then settle on a quiet D major chord (a Picardy third after the minor fight music), with a cello sighing down to the root, a low harp roll and a soft distant bell.
// Render as a one-shot: strudel-render sfx-victory.strudel.js -c 1 --tail 1.5 --no-loop -o sfx-victory.wav, then trim to 3.8 s with a 1.2 s fade and normalise with ffmpeg to -18 LUFS (Vorbis q5, 48 kHz stereo).

setcps(1 / 3)

stack(
  // string chords: Bb/D, Asus4 to A, then a long D major
  note("[[d3,bb3,d4,f4] [d3,a3,d4,e4] [c#3,a3,c#4,e4] [d3,a3,d4,f#4]@3]").s("gm_string_ensemble_1")
    .attack(0.15).release(1.2)
    .lpf(2400).gain(0.4).room(0.6).size(0.85),

  // cello sigh: from F down through E to D
  note("[f3 e3@2 d3@3]").s("gm_cello")
    .attack(0.1).release(1)
    .lpf(1800).gain(0.75).pan(0.4).room(0.6).size(0.85),

  // violin top line resolving up to the major third, the bittersweet turn
  note("[f5 e5 e5 f#5@3]").s("gm_violin")
    .attack(0.12).release(1.2)
    .vib(5).vibmod(0.12)
    .lpf(4000).gain(0.6).pan(0.6).room(0.65).size(0.9),

  // low harp roll into the final chord
  note("[~ ~ ~ [d2 a2 d3 f#3 a3 ~]@3]").s("gm_orchestral_harp")
    .gain(0.6).pan(0.3).room(0.55).size(0.8),

  // distant bell on the arrival, quiet
  note("[~ ~ ~ d4@3]").s("gm_tubular_bells")
    .lpf(1500).gain(2).pan(0.7).room(0.85).size(1)
)
