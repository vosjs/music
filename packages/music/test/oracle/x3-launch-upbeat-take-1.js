setcpm(124/4)

const chords = "<C^7 Am7 F^7 G>"

const pad = chord(chords).voicing()
  .s("supersaw").unison(5).detune(0.18)
  .attack(0.4).release(1.2)
  .hpf(180).room(0.5).roomsize(4)
  .gain(0.3).orbit(2)

const stabs = chord(chords).struct("[~ x]*4").voicing()
  .s("supersaw").unison(5).detune(0.15)
  .attack(0.005).decay(0.18).sustain(0).release(0.12)
  .hpf(200).lpf(sine.range(1800, 4200).slow(8))
  .room(0.25).gain(0.42).orbit(2)

$: arrange(
  [4, pad.lpf(saw.range(700, 2600).slow(4))],
  [8, stack(stabs, pad.lpf(1600).gain(0.16))],
  [4, stack(stabs, pad.lpf(3200).gain(0.24))]
)

const bass = note("<c2 a1 f1 g1>").struct("x*8")
  .s("sawtooth").velocity("[0.55 1]*4")
  .attack(0.005).decay(0.14).sustain(0.3).release(0.05)
  .lpf(1000).lpq(2)
  .gain(0.7)

$: arrange(
  [4, silence],
  [12, bass]
)

const hookNotes = note("<[g5 ~ ~ e5 ~ ~ d5 c5]!3 [g5 ~ ~ a5 ~ ~ b5 ~]>")

const hook = hookNotes
  .s("sawtooth")
  .attack(0.005).decay(0.2).sustain(0.35).release(0.2)
  .hpf(300).lpf(3200)
  .delay(0.3).delaytime(0.363).delayfeedback(0.35)
  .room(0.3).gain(0.36).orbit(3)

const glock = hookNotes
  .s("gm_glockenspiel")
  .room(0.4).gain(0.35).orbit(3)

$: arrange(
  [4, silence],
  [8, hook],
  [4, stack(hook, glock)]
)

const kick = s("bd*4").bank("RolandTR909").gain(0.95)
const clap = s("~ cp ~ cp").bank("RolandTR909").gain(0.62).room(0.15)
const openhat = s("[~ oh]*4").bank("RolandTR909").hpf(3000).gain(0.38)
const ticks = s("hh*16").bank("RolandTR909").velocity("[1 0.6]*8").gain(0.3)
const tamb = s("tambourine*8").velocity("[0.6 1]*4").gain(0.22)

$: arrange(
  [2, ticks],
  [2, stack(kick, ticks)],
  [8, stack(kick, clap, openhat, ticks)],
  [4, stack(kick, clap, openhat, ticks, tamb)]
)

$: s("sd*16").bank("RolandTR909")
  .gain(saw.range(0.1, 0.55))
  .mask("<0!3 1 0!7 1 0!4>")
