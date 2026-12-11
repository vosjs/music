setcpm(115 / 4)

const chords = "<Dm9 G13>"

const kick = s("bd ~ ~ bd ~ ~ bd [~ bd]").bank("LinnDrum").gain(0.95)
const snare = s("~ sd ~ sd").bank("LinnDrum").gain(0.85)
const claps = s("~ cp ~ cp").bank("LinnDrum").gain(0.45)
const rim = s("~ rim ~ [rim ~ ~ rim]").bank("LinnDrum").gain(0.6)
const hats = s("hh*8").bank("LinnDrum").velocity("1 0.55 0.8 0.55").gain(0.6)
const ohat = s("~ ~ ~ ~ ~ ~ ~ oh").bank("LinnDrum").gain(0.45)

$: arrange(
  [2, stack(hats, rim)],
  [4, stack(kick, snare, hats)],
  [4, stack(kick, snare, claps, hats, ohat)],
  [2, stack(kick, hats)]
).swingBy(1/6, 4)

const bass = note("<[d2 ~ d3 d2 ~ c3 ~ a2] [g1 ~ g2 g1 ~ f2 ~ [b1 c2]]>")
  .s("gm_electric_bass_finger")
  .velocity("1 0.7 0.9 0.75 0.7 0.85 0.7 0.8")
  .lpf(1100)
  .gain(0.9)

$: bass.swingBy(1/6, 4)

const clav = chord(chords).voicing()
  .struct("~ x ~ x ~ [~ x] ~ x")
  .s("gm_clavinet")
  .decay(0.14).sustain(0.15).release(0.05)
  .hpf(200)
  .velocity("0.8 1 0.75 0.9")
  .pan(0.4)
  .gain(0.6)

$: arrange(
  [2, clav.lpf(1800)],
  [4, clav.lpf(sine.range(2000, 3200).slow(4))],
  [4, clav.lpf(4500)],
  [2, clav.lpf(2200)]
).swingBy(1/6, 4)

const hook = note("<[~ a4 c5 d5 ~ d5 ~ ~] [f5 ~ e5 d5 ~ c5 a4 ~]>")
  .s("gm_muted_trumpet")
  .velocity("0.9 1 0.85 1")
  .room(0.25)
  .delay(0.15).delaytime(0.39).delayfeedback(0.3)
  .pan(0.6)
  .gain(0.7)

$: arrange(
  [2, silence],
  [4, hook],
  [4, stack(hook, hook.add(note(12)).s("gm_glockenspiel").gain(0.3).room(0.35))],
  [2, hook]
).swingBy(1/6, 4)
