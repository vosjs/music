setcpm(115 / 4)

// ---- F dorian funk, 12 bars at 115 BPM = 25 s ----
// form: 2 bars intro (hats, rim, clav opening) | 4 bars groove (+drums, bass)
//       4 bars lift (+hook, claps) | 2 bars tag (kick drops out, hook stays)

const prog = "<Fm9 Fm9 Bb9 Bb9>"

// pulse
const kick  = s("bd ~ ~ ~ ~ ~ bd ~ ~ bd ~ ~ ~ ~ ~ ~").bank("LinnDrum").gain(0.95)
const snare = s("~ sd ~ sd").bank("LinnDrum").gain(0.85)
const ghost = s("~ ~ ~ ~ ~ ~ ~ sd ~ ~ ~ ~ ~ sd ~ ~").bank("LinnDrum").gain(0.25)
const hats  = s("hh!14 ~ hh").bank("LinnDrum").velocity("[1 0.45 0.7 0.45]*4").gain(0.5)
const open  = s("~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ oh ~").bank("LinnDrum").gain(0.4)
const rim   = s("~ rim ~ rim").bank("LinnDrum").gain(0.5)
const claps = s("~ cp ~ cp").bank("LinnDrum").gain(0.45)

// floor
const bass = note(`<
  [f1 ~ ~ f2 ~ ~ f1 ~ ~ ab1 ~ bb1 ~ c2 ~ ~]
  [f1 ~ ~ f2 ~ ~ f1 ~ ~ ab1 ~ bb1 c2 ~ a1 ~]
  [bb1 ~ ~ bb2 ~ ~ bb1 ~ ~ d2 ~ f2 ~ ab2 ~ ~]
  [bb1 ~ ~ bb2 ~ ~ bb1 ~ ~ d2 ~ f2 ab1 ~ g1 e1]
>`)
  .s("gm_electric_bass_finger")
  .velocity("[1 0.7 0.8 0.9]*4")
  .attack(0.005).release(0.08)
  .lpf(1100)
  .gain(0.9)

// harmony
const clav = chord(prog).voicing()
  .struct("~ ~ x ~ ~ x ~ ~ ~ ~ x ~ ~ x ~ x")
  .s("gm_clavinet")
  .velocity("[0.8 1]*8")
  .decay(0.18).sustain(0.25).release(0.05)
  .hpf(200)
  .pan(sine.range(0.4, 0.6).slow(8))
  .room(0.15)
  .gain(0.6)

// hook: c-eb-f call, answered at the end of each phrase
const hook = note(`<
  [~ ~ c5 ~ eb5 ~ f5 ~ ~ ~ eb5 ~ c5 ~ ~ ~]
  [~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ab4 ~ bb4 ~]
  [~ ~ c5 ~ eb5 ~ f5 ~ ~ ~ eb5 ~ c5 ~ ~ ~]
  [~ ~ c5 ~ eb5 ~ f5 ~ ~ ~ ab5 ~ g5 ~ f5 ~]
>`)
  .s("square")
  .attack(0.005).decay(0.15).sustain(0.35).release(0.1)
  .lpf(2200).lpenv(2).lpdecay(0.12)
  .hpf(250)
  .room(0.3).roomsize(3)
  .delay(0.2).delaytime(0.39).delayfeedback(0.3)
  .orbit(2)
  .gain(0.42)

$: arrange(
  [2, stack(hats.gain(0.35), rim)],
  [4, stack(kick, snare, ghost, hats, open)],
  [4, stack(kick, snare, ghost, hats, open, claps)],
  [2, stack(snare, ghost, hats, rim)]
).swingBy(1/4, 8)

$: arrange(
  [2, silence],
  [10, bass]
).swingBy(1/4, 8)

$: arrange(
  [2, clav.lpf(saw.range(700, 3000).slow(2))],
  [10, clav.lpf(sine.range(1800, 3500).slow(8))]
).swingBy(1/4, 8)

$: arrange(
  [6, silence],
  [6, hook]
).swingBy(1/4, 8)
