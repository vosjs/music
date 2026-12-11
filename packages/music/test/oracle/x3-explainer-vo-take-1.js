setcpm(96 / 4)

const chords = "<[b3,d4,f#4,a4] [b3,d4,f#4,g4] [b3,d4,e4,g4] [a3,c4,e4,f#4]>"

const pad = note(chords)
  .s("gm_pad_warm")
  .attack(0.6).release(1.5)
  .hpf(200)
  .lpf(sine.range(1200, 2600).slow(16))
  .room(0.4).roomsize(4)
  .gain(0.42)
  .orbit(5)

const keys = note(chords)
  .struct("x@3 x@5")
  .s("gm_epiano1")
  .velocity("0.8 0.62")
  .hpf(170)
  .lpf("<1500!4 2200!8 3000!8 1900!4>")
  .release(0.8)
  .room(0.3).roomsize(3)
  .gain(0.7)

const bass = note("<[g2 ~ ~ g2 ~ ~ d3 ~] [e2 ~ ~ e2 ~ ~ b2 ~] [c2 ~ ~ c2 ~ ~ g2 ~] [d2 ~ ~ d2 ~ ~ a2 ~]>")
  .s("gm_electric_bass_finger")
  .lpf(1000)
  .velocity("0.9 0.7 0.75")
  .release(0.1)
  .gain(0.8)
  .orbit(2)

const hook = note("<[~ b4 d5 ~ a4@2 ~ ~] [~ ~ g4@2 e4@4] [~ b4 d5 ~ a4@2 ~ ~] [~ ~ a4@2 f#4@4] [~ b4 d5 ~ a4@2 ~ ~] [~ ~ g4@2 e4@4] [~ b4 d5 ~ a4@2 ~ ~] [~ e5 d5 ~ b4 a4@3]>")
  .s("gm_vibraphone")
  .velocity("0.7 0.85 0.75")
  .hpf(250)
  .room(0.45).roomsize(4)
  .delay(0.2).delaytime(0.375).delayfeedback(0.3)
  .gain(0.5)
  .orbit(3)

const kick = s("bd ~ ~ bd ~ ~ ~ ~").bank("RolandTR808").gain(0.75).orbit(4)
const rim = s("~ rim ~ rim").bank("RolandTR808").gain(0.4).room(0.15).orbit(4)
const hats = s("hh*8").bank("RolandTR808")
  .velocity("0.55 0.3 0.7 0.3 0.55 0.3 0.7 0.35")
  .swingBy(1/12, 4)
  .hpf(4000)
  .gain(0.38)
  .orbit(4)

$: pad

$: keys

$: bass.mask("<0!4 1!20>")

$: hook.mask("<0!12 1!12>")

$: kick.mask("<0!4 1!16 0!4>")

$: rim.mask("<0!12 1!8 0!4>")

$: hats.mask("<0!4 1!20>").gain("<0.38!20 0.28!4>")
