// Mythkeeper, Kalvera: creeping dread, a dark electronic drone for the cold room, a dead woman's voice in the intercoms and machines that wake up on their own.
// Very slow: one cycle = one bar of 5.5 s, 12 bars = 66 s (render_music.py renders it with -c 12 --tail 8 --lufs=-20).
// C minor drone that slides to the flat second and the tritone, a slowly opening filtered saw, sparse sample-rate-crushed glitches like a dying signal, a low pulse that is almost a heartbeat and a thin whine that comes and goes.

setcps(1 / 5.5)

stack(
  // sub drone, steady under everything
  note("c1").s("sine")
    .attack(2).release(3)
    .gain(0.22),

  // detuned supersaw cluster, its filter opening slowly over each bar
  note("<[c2,g2] [c2,g2] [c2,db3] [c2,g2] [c2,gb2] [c2,g2] [db2,ab2] [c2,gb2] [c2,g2] [c2,db3] [c2,gb2] [c2,g2]>").s("supersaw")
    .attack(2.5).release(3)
    .lpf(260).lpenv(2.5).lpattack(4).lpsustain(0.5)
    .gain(0.3).room(0.6).size(0.9),

  // metallic pad, a cold shimmer every other bar
  note("<~ [eb4,a4] ~ [db4,g4] ~ [d4,ab4]>").s("gm_pad_metallic")
    .attack(2).release(3)
    .lpf(2200).gain(0.35).pan(0.65).room(0.7).size(0.95),

  // low pulse, almost a heartbeat, through a wall
  s("<[bd ~ ~ ~ ~ ~ ~ ~] [bd ~ bd ~ ~ ~ ~ ~] [~ ~ ~ ~ bd ~ ~ ~] [bd ~ bd ~ ~ ~ ~ ~]>").bank("RolandTR808")
    .lpf(160).gain(0.7).room(0.4).size(0.7),

  // glitches: short sample-rate-crushed square chirps scattered far apart
  note("<[~ ~ ~ ~ ~ c6 ~ ~ ~ ~ ~ ~ ~ ~ ~ ~] [~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ [gb6 c6] ~ ~ ~] [~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~] [~ ~ db7 ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~] [~ ~ ~ ~ ~ ~ ~ ~ ~ [c6 c6 c6] ~ ~ ~ ~ ~ ~] [~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~]>").s("square")
    .attack(0.001).decay(0.06).sustain(0)
    .coarse(4).lpf(5000)
    .gain(0.5).pan("<0.2 0.8 0.5 0.3 0.7 0.5>")
    .delay(0.3).delaytime(0.41).delayfeedback(0.4).room(0.5),

  // noise bursts, a signal tearing for a moment
  s("<[~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ white ~ ~ ~ ~] ~ [~ ~ ~ white ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~] ~ ~ [~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ white ~ ~]>")
    .attack(0.002).decay(0.12).sustain(0)
    .coarse(6).hpf(1200).lpf(6000)
    .gain(0.8).pan("<0.75 0.25 0.6>").room(0.6).size(0.9),

  // thin detuned whine that swells now and then
  note("<~ ~ [~ g6] ~ ~ [~ ab6] ~ ~ [~ gb6] ~ ~ ~>").s("sine")
    .attack(2).release(2.5)
    .vib(0.3).vibmod(0.2)
    .gain(0.16).pan(0.4).room(0.7).size(0.95),

  // slow low cello moan, entering every third bar
  note("<~ [eb2@3 d2] ~ ~ [db2@2 c2@2] ~ ~ [gb2@3 g2] ~ ~ [ab2@2 g2@2] ~>").s("gm_cello")
    .attack(1.2).release(2.5)
    .lpf(900).gain(0.5).pan(0.35).room(0.6).size(0.9)
)
