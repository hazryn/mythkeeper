// Mythkeeper, Kalvera: title and lobby theme "Deszcz nad Kalverą", melancholic synthwave for a drowned neon city.
// One cycle = one bar of 4/4 at 88 BPM (2.73 s); the 8-bar theme is heard three times, 24 bars = 65.5 s (render_music.py renders it with -c 24 --tail 5 --lufs=-20).
// Motif: a falling minor third (c, ab) that climbs back to the flat seventh, then sinks; the last bar turns to C major so the loop leans back into F minor.
// Chords: Fm7 | Dbmaj7 | Ab/Eb | Eb | Fm7 | Dbmaj7 | Bbm | C7.
// Form: pass 1 electric piano motif over pad, octave bass and a filtered arpeggio, only a soft kick. Pass 2 full drums, a saw lead with vibrato and echo. Pass 3 the lead an octave up with a counter line on a square wave, open hats; the next bar drops back to pass 1.

setcps(88 / 60 / 4)

const theme = "<[c5@3 ab4 c5@2 eb5@2] [f5@4 eb5@2 c5@2] [eb5@3 c5 ab4@4] [bb4@6 ~@2] [c5@3 ab4 c5@2 f5@2] [ab5@4 g5@2 f5@2] [f5@3 db5 bb4@2 c5@2] [e5@6 ~@2]>"

const counter = "<[~@4 ab5@4] [~@4 ab5@2 c6@2] [~@4 eb6@4] [~@4 d6@2 bb5@2] [~@4 ab5@4] [~@4 c6@2 db6@2] [~@4 bb5@2 db6@2] [~@4 c6@2 bb5@2]>"

const chords = "<[f3,ab3,c4,eb4] [db3,f3,ab3,c4] [eb3,ab3,c4] [eb3,g3,bb3,d4] [f3,ab3,c4,eb4] [db3,f3,ab3,c4] [db3,f3,bb3] [c3,e3,g3,bb3]>"

const arp = "<[f4 ab4 c5 eb5 f5 eb5 c5 ab4] [db4 f4 ab4 c5 db5 c5 ab4 f4] [eb4 ab4 c5 eb5 ab5 eb5 c5 ab4] [eb4 g4 bb4 d5 eb5 d5 bb4 g4] [f4 ab4 c5 eb5 f5 eb5 c5 ab4] [db4 f4 ab4 c5 db5 c5 ab4 f4] [db4 f4 bb4 db5 f5 db5 bb4 f4] [c4 e4 g4 bb4 c5 bb4 g4 e4]>"

const roots = "<f1 db1 ab1 eb1 f1 db1 bb0 c1>"

const pass1 = "<1!8 0!16>"
const pass2 = "<0!8 1!8 0!8>"
const pass3 = "<0!16 1!8>"
const drums = "<0!8 1!16>"

stack(
  // electric piano states the motif on the first pass
  note(theme).s("gm_epiano1").mask(pass1)
    .gain(0.75).room(0.5).size(0.8)
    .delay(0.3).delaytime(0.51).delayfeedback(0.3),

  // saw lead with a slow vibrato and a dotted-eighth echo on the second pass
  note(theme).s("sawtooth").mask(pass2)
    .attack(0.02).release(0.3)
    .vib(5).vibmod(0.12)
    .lpf(2400).gain(0.32).room(0.45).size(0.8)
    .delay(0.35).delaytime(0.51).delayfeedback(0.35),

  // supersaw lead an octave up on the third pass
  note(theme).add(note(12)).s("supersaw").mask(pass3)
    .attack(0.02).release(0.4)
    .lpf(3200).gain(0.3).pan(0.45).room(0.5).size(0.85)
    .delay(0.35).delaytime(0.51).delayfeedback(0.35),

  // square counter line answering the lead on the third pass
  note(counter).s("square").mask(pass3)
    .attack(0.01).release(0.3)
    .lpf(2200).gain(0.13).pan(0.7).room(0.5).size(0.8)
    .delay(0.4).delaytime(0.34).delayfeedback(0.4),

  // wide supersaw pad holding the chords throughout
  note(chords).s("supersaw")
    .attack(0.6).release(1.5)
    .lpf(1300).gain(0.1).room(0.6).size(0.9),

  // octave bass in eighths, the synthwave pulse
  note(roots).struct("x*8").add(note("[0 12]*4")).s("sawtooth")
    .attack(0.005).decay(0.18).sustain(0.3).release(0.1)
    .lpf(700).lpenv(2).lpdecay(0.12)
    .gain(0.42),

  // filtered triangle arpeggio, muffled in pass 1 and opening up later
  note(arp).s("triangle")
    .attack(0.005).decay(0.2).sustain(0.1)
    .lpf("<1600!8 3500!16>").gain(0.34).pan(0.35)
    .delay(0.4).delaytime(0.51).delayfeedback(0.4).room(0.4),

  // soft kick alone in pass 1, then the full beat
  s("bd ~ ~ ~ bd ~ ~ ~").bank("LinnDrum").mask(pass1)
    .lpf(1500).gain(0.35),
  s("bd ~ ~ bd bd ~ ~ ~").bank("LinnDrum").mask(drums)
    .gain(0.4),

  // big roomy snare on two and four
  s("~ sd ~ sd").bank("LinnDrum").mask(drums)
    .gain(0.42).room(0.7).size(0.85),

  // eighth hats, open hats on the offbeat in pass 3
  s("hh*8").bank("LinnDrum").mask(drums)
    .gain("[0.24 0.15]*4").pan(0.6),
  s("~ oh ~ oh").bank("LinnDrum").mask(pass3)
    .gain(0.16).pan(0.4)
)
