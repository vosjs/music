setcpm(72 / 4)

const keys = note("<[g3,bb3,d4,f4] [g3,bb3,d4,eb4] [g3,bb3,c4,eb4] [ab3,c4,eb4,g4]>")
  .struct("x ~ ~ x ~ ~ x ~")
  .s("gm_epiano1")
  .velocity("<0.8 0.7 0.75 0.7>")
  .release(0.8)
  .hpf(170)
  .lpf(sine.range(1400, 2800).slow(16))
  .room(0.35).roomsize(3)
  .gain(0.75)

const bass = note("<[eb2@3 ~@2 eb2 ~ d2] [c2@3 ~@2 c2 ~ bb1] [ab1@3 ~@2 ab1 ~ a1] [bb1@3 ~@2 bb1 ~ d2]>")
  .s("gm_electric_bass_finger")
  .lpf(1000)
  .release(0.2)
  .gain(0.9)

const hats = s("hh*8").bank("AkaiMPC60").velocity("0.55 0.3 0.45 0.3 0.55 0.3 0.45 0.35").gain(0.45).swingBy(1/6, 4)

const lightDrums = stack(
  hats,
  s("~ rim ~ rim").bank("AkaiMPC60").gain(0.45)
)

const fullDrums = stack(
  hats,
  s("bd ~ ~ ~ ~ ~ ~ bd ~ ~ bd ~ ~ ~ ~ ~").bank("AkaiMPC60").gain(0.9).swingBy(1/6, 4),
  s("~ ~ ~ ~ sd ~ ~ ~ ~ ~ ~ ~ sd ~ ~ ~").bank("AkaiMPC60").gain(0.7).room(0.1)
)

const hook = note("<[~ g4 bb4 c5] [bb4@3 ~] [~ g4 bb4 c5] [~ g4 bb4 eb5] [c5@2 bb4 ~]>")
  .s("gm_vibraphone")
  .release(0.6)
  .hpf(250)
  .room(0.45).roomsize(4)
  .delay(0.2).delaytime(0.625).delayfeedback(0.3)
  .gain(0.6)

$: keys

$: arrange([4, silence], [8, bass])

$: arrange([4, lightDrums], [7, fullDrums], [1, lightDrums])

$: arrange([8, silence], [4, note("<[~ g4 bb4 c5] [bb4@3 ~] [~ g4 bb4 eb5] [c5@2 bb4 ~]>")
  .s("gm_vibraphone")
  .release(0.6)
  .hpf(250)
  .room(0.45).roomsize(4)
  .delay(0.2).delaytime(0.625).delayfeedback(0.3)
  .gain(0.6)])

$: s("crackle").hpf(1500).lpf(7000).gain(0.12).pan(sine.slow(8))
