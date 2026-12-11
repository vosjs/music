setcpm(96 / 4)

const padLoop = note("<[f3,d4,a4] [g3,d4,bb4] [eb3,bb3,g4] [f3,c4,a4]>")
const padEnd = note("<[f3,d4,a4] [g3,d4,bb4] [eb3,bb3,g4] [f3,d4,a4]>")

const keysLoop = note("<[a3,c4,d4,f4] [bb3,d4,f4,a4] [bb3,d4,f4,g4] [[bb3,c4,eb4,g4] [a3,c4,eb4,g4]]>")
const keysEnd = note("<[a3,c4,d4,f4] [bb3,d4,f4,a4] [bb3,d4,f4,g4] [a3,c4,d4,f4]>")

const bassLoop = note("<[bb1@6 bb1 a1] [g1@6 g1 f1] [eb2@6 eb2 e2] [f2@6 c2 a1]>")
const bassEnd = note("<[bb1@6 bb1 a1] [g1@6 g1 f1] [eb2@6 d2 c2] bb1>")

$: arrange([20, padLoop], [4, padEnd]).s("gm_pad_warm")
  .attack(0.6).release(1.5)
  .hpf(140).lpf(sine.range(1200, 2600).slow(16))
  .gain("<0.45!12 0.55!8 0.45!4>")
  .room(0.5).roomsize(4).orbit(2)

$: arrange([20, keysLoop], [4, keysEnd]).struct("x@3 x@3 x@2").s("gm_epiano1")
  .velocity("0.75 0.55 0.65")
  .hpf(180).lpf("<1800!12 3000!8 1800!4>")
  .gain(0.6).pan(sine.range(0.4, 0.6).slow(8))
  .room(0.25).orbit(1)

$: arrange([20, bassLoop], [4, bassEnd]).s("gm_electric_bass_finger")
  .lpf(1100).gain(0.8)
  .mask("<0!4 1!20>")
  .orbit(5)

$: stack(
    s("bd ~ ~ ~ ~ ~ bd ~").gain(0.75),
    s("~ rim ~ rim").gain(0.45),
    s("hh*8").velocity("0.9 0.5 0.7 0.5").gain("<0.35!12 0.45!8 0.35!4>")
  ).bank("RolandTR808")
  .swingBy(1/12, 4)
  .room(0.1).orbit(4)
  .mask("<0!4 1!16 0!4>")

$: note("<[~ d5 c5 bb4] [f4@3 ~] [~ d5 c5 bb4] [c5@3 ~]>").s("gm_vibraphone")
  .gain(0.5).pan(0.6)
  .room(0.45).delay(0.2).delaytime(0.469).delayfeedback(0.3)
  .orbit(3)
  .mask("<0!12 1!8 0!4>")
