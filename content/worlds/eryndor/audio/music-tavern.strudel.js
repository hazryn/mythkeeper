// Mythkeeper, Eryndor: the village inn, a warm and slightly melancholic tavern tune for the village of Brzeziny.
// 6/8, dotted quarter about 50 BPM (one cycle = one bar of six eighths, 2.4 s), D minor with a hurdy-gurdy style drone on D.
// Form: 16-bar tune played twice (render with -c 32). On the second pass the fiddle rests for eight bars and a dulcimer carries the tune.
// The fiddle is doubled a fraction of a semitone sharp for a little out-of-tune village charm.
setcps(1 / 2.4)

const mel = "<[a4@2 d5 f5@2 e5] [d5@4 c5 d5] [e5@2 c5 g4@2 c5] [e5@3 d5 c5 e5] [d5@2 bb4 f4@2 bb4] [c5@2 a4 f4@3] [bb4@2 a4 g4@2 bb4] [a4@5 ~] [f5@2 e5 d5@2 f5] [a5@3 g5 f5 e5] [g5@2 e5 c5@2 e5] [f5@3 e5 d5 c5] [d5@2 f5 bb4@2 d5] [g4@2 bb4 d5@2 c5] [c#5@2 e5 a4@2 c#5] [d5@5 ~]>"

const arp = "<[d3 a3 d4 f4 a3 d4] [d3 a3 d4 f4 a3 d4] [c3 g3 c4 e4 g3 c4] [c3 g3 c4 e4 g3 c4] [bb2 f3 bb3 d4 f3 bb3] [f2 c3 f3 a3 c3 f3] [g2 d3 g3 bb3 d3 g3] [a2 e3 a3 c#4 e3 a3] [d3 a3 d4 f4 a3 d4] [d3 a3 d4 f4 a3 d4] [c3 g3 c4 e4 g3 c4] [f2 c3 f3 a3 c3 f3] [bb2 f3 bb3 d4 f3 bb3] [g2 d3 g3 bb3 d3 g3] [a2 e3 a3 c#4 e3 a3] [d3 a3 d4 f4 a3 d4]>"

const fiddleOn = "<1!16 0!8 1!8>"
const dulcimerOn = "<0!16 1!8 0!8>"

stack(
  // fiddle: the tune, with a slow vibrato
  note(mel).s("gm_fiddle").mask(fiddleOn)
    .vib(4.5).vibmod(0.12)
    .lpf(4200).gain(0.55).room(0.35).size(0.5),

  // second fiddle a hair sharp and quieter, the "out of tune" charm
  note(mel).add(note(0.18)).s("gm_fiddle").mask(fiddleOn)
    .lpf(3000).gain(0.22).pan(0.65).room(0.4).size(0.5),

  // dulcimer takes the tune on the second pass
  note(mel).s("gm_dulcimer").mask(dulcimerOn)
    .gain(0.8).room(0.35).size(0.5),

  // lute-like nylon guitar: rolling 6/8 arpeggios
  note(arp).s("gm_acoustic_guitar_nylon")
    .lpf(2800).gain(0.5).pan(0.4).room(0.3).size(0.4),

  // hurdy-gurdy drone: soft filtered saw on D, bowed once per bar
  note("[d2,d3]").s("sawtooth")
    .attack(0.4).decay(0.2).sustain(0.9).release(1.2)
    .lpf(520).gain(0.11).room(0.3),

  // frame drum, very soft, on the two dotted-quarter pulses with a light pickup
  note("[d2 ~ ~ d2 ~ d2]").s("gm_taiko_drum")
    .lpf(380).gain(0.16).room(0.25)
)
