// Mythkeeper SFX: a fight begins, a short dark stinger.
// One cycle = 2 s. A deep taiko and timpani hit together with a dissonant D minor string stab (D, Eb, A cluster), a scraping tremolo above it and a low brass growl underneath, then a quick decay.
// Render as a one-shot: strudel-render sfx-combat.strudel.js -c 1 --tail 1.5 --no-loop -o sfx-combat.wav, then trim to 2.4 s with a 0.6 s fade and normalise with ffmpeg to -18 LUFS behind a light peak limiter that keeps true peak under -1.5 dBTP (Vorbis q5, 48 kHz stereo).

setcps(0.5)

stack(
  // the drum hit: low taiko doubled by a timpani on D, with a smaller taiko echo a beat later
  note("[c2 ~ ~ ~ ~ ~ ~ ~]").s("gm_taiko_drum")
    .lpf(1000).gain(1.6).room(0.4).size(0.7),
  note("[d2 ~ ~ ~ ~ ~ ~ ~]").s("gm_timpani")
    .lpf(900).gain(1.2).room(0.4).size(0.7),
  note("[~ ~ c2 ~ ~ ~ ~ ~]").s("gm_taiko_drum")
    .lpf(700).gain(0.35).room(0.5).size(0.8),

  // the string stab: a short cluster on D, Eb and A across three octaves
  note("[[d3,a3,d4,eb4,a4,eb5] ~ ~ ~]").s("gm_string_ensemble_1")
    .attack(0.005).release(0.5)
    .lpf(3500).gain(0.4).room(0.5).size(0.8),

  // tremolo scrape on the minor second, ringing on after the stab
  note("[[d5,eb5]@3 ~]").s("gm_tremolo_strings")
    .attack(0.02).release(0.6)
    .lpf(4000).gain(0.4).pan(0.65).room(0.6).size(0.8),

  // low brass growl on the tritone under the drum
  note("[[d2,ab2] ~ ~ ~]").s("gm_brass_section")
    .release(0.4)
    .lpf(1200).gain(0.45).room(0.4).size(0.7)
)
