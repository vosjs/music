setcpm(80 / 4)

const prog = "<Am9 Dm9 Fmaj9 Em7>"

const keys = chord(prog).voicing()
  .struct("x@6 ~ x")
  .velocity("0.85 0.5")
  .s("gm_epiano1")
  .hpf(170)
  .room(0.35).roomsize(3)
  .gain(0.75)

const kick = s("<[bd ~ ~ bd ~ ~ ~ ~]!3 [bd ~ ~ bd ~ ~ bd ~]>").bank("AkaiMPC60").gain(0.95)
const snare = s("~ ~ sd ~ ~ ~ sd ~").bank("AkaiMPC60").gain(0.7).room(0.1)
const hats = s("hh*8").bank("AkaiMPC60").velocity("0.75 0.4 0.6 0.45 0.75 0.4 0.6 0.5").gain(0.5)
const rim = s("~ ~ rim ~ ~ ~ rim ~").bank("AkaiMPC60").gain(0.55)

const drums = stack(kick, snare, hats).swingBy(1 / 6, 4)
const drumsSoft = stack(rim, hats.gain(0.4)).swingBy(1 / 6, 4)

const bass = note("<[a1@3 a1@3 e2@2] [d2@3 d2@3 a1@2] [f2@3 f2@3 c2@2] [e2@3 e2@3 b1 g1]>")
  .s("gm_electric_bass_finger")
  .lpf(1100)
  .gain(0.9)
  .swingBy(1 / 6, 4)

const bassLong = note("<a1 d2 f2 e2>")
  .s("gm_electric_bass_finger")
  .lpf(1000)
  .gain(0.85)

const hook = note("<[~ ~ e5 ~ d5 c5 ~ ~] [a4@2 ~ ~ ~ ~ ~ ~] [~ ~ e5 ~ d5 c5 ~ ~] [b4 ~ g4@2 ~ ~ ~ ~]>")
  .s("gm_vibraphone")
  .gain(0.65)
  .room(0.45).roomsize(4)
  .delay(0.25).delaytime(0.375).delayfeedback(0.35)
  .pan(0.55)
  .orbit(2)
  .swingBy(1 / 6, 4)

const dust = s("crackle").density(0.04).hpf(1200).gain(0.45)

$: arrange(
  [2, keys.lpf(1300)],
  [4, keys.lpf(sine.range(1600, 2600).slow(8))],
  [4, keys.lpf(3200)],
  [4, keys.lpf(saw.range(3000, 1200).slow(4))]
)

$: arrange([2, silence], [4, drums], [4, drums], [4, drumsSoft])

$: arrange([2, silence], [4, bass], [4, bass], [4, bassLong])

$: arrange([2, silence], [4, silence], [4, hook], [4, hook.gain(0.5)])

$: dust
