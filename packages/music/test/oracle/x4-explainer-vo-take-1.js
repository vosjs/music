setcpm(100 / 4)

const prog = "<[a3,b3,d4,f#4] [a3,b3,d4,f#4] [g3,b3,d4,f#4] [g3,b3,d4,f#4] [g3,b3,d4,e4] [g3,b3,d4,e4] [f#3,a3,c4,e4] [f#3,a3,c4,e4]>"

const progOut = "<[g3,b3,d4,e4] [f#3,a3,c4,e4] [g3,b3,d4,f#4] [g3,b3,d4,e4] [g3,b3,d4,f#4,a4]>"

const keys = note(prog)
  .struct("x@6 x@2")
  .s("rhodes")
  .hpf(170)
  .velocity("0.8 0.62")
  .release(1.4)
  .room(0.35).roomsize(3)
  .gain(0.6)

const keysOut = note(progOut)
  .struct("<[x@6 x@2] [x@6 x@2] [x@6 x@2] [x@6 x@2] x>")
  .s("rhodes")
  .hpf(170)
  .velocity("0.75 0.6")
  .release(2)
  .room(0.4).roomsize(3)
  .gain(0.6)

const pad = note("<[b3,d4,f#4] [b3,d4,f#4] [g3,b3,d4] [g3,b3,d4] [g3,b3,e4] [g3,b3,e4] [f#3,a3,c4] [f#3,a3,c4]>")
  .s("strings_ensemble")
  .attack(0.8)
  .release(1.5)
  .hpf(200)
  .lpf(2200)
  .room(0.5).roomsize(4)
  .orbit(3)

const padOut = note("<[g3,b3,e4] [f#3,a3,c4] [g3,b3,d4] [g3,b3,e4] [g3,b3,d4]>")
  .s("strings_ensemble")
  .attack(0.8)
  .release(2)
  .hpf(200)
  .lpf(2000)
  .room(0.5).roomsize(4)
  .orbit(3)

const bass = note("<[g1@3 g1@3 d2@2] [g1@3 g1@3 b1@2] [e1@3 e1@3 b1@2] [e1@3 e2@3 d2@2] [c2@3 c2@3 g1@2] [c2@3 c2@3 e2@2] [d2@3 d2@3 a1@2] [d2@3 d2@3 f#2@2]>")
  .s("bass_finger")
  .lpf(1100)
  .velocity("0.9 0.7 0.8")
  .release(0.2)
  .gain(0.8)

const bassOut = note("<[c2@3 c2@3 g1@2] [d2@3 d2@3 a1@2] [e2@3 e2@3 b1@2] [c2@3 c2@3 d2@2] g1>")
  .s("bass_finger")
  .lpf(1000)
  .velocity("0.85 0.65 0.75")
  .release(0.4)
  .gain(0.78)

const hats = s("hh*8").bank("studio")
  .velocity("0.9 0.55 0.75 0.55")
  .swingBy(1/12, 4)
  .hpf(300)

const drumsA = stack(
  hats.gain(0.32),
  s("~ rim ~ rim").bank("studio").gain(0.38)
)

const drumsB = stack(
  s("bd ~ ~ ~ ~ ~ bd ~").bank("studio").lpf(3000).gain(0.6),
  s("~ rim ~ rim").bank("studio").gain(0.42),
  hats.gain(0.36),
  s("~ sh ~ sh ~ sh ~ sh").bank("studio").gain(0.22)
)

const drumsOut = stack(
  hats.gain(0.26),
  s("~ rim ~ ~").bank("studio").gain(0.3)
)

const hook = note("<[~ d5 ~ b4] [a4 ~ g4 ~] [~ d5 ~ b4] [a4 ~ g4 ~] [~ d5 ~ b4] [a4 ~ g4 ~] [~ d5 ~ e5] [d5 ~ a4 ~]>")
  .s("glock_bright")
  .hpf(400)
  .velocity("0.85 0.7")
  .room(0.45).roomsize(4)
  .delay(0.22).delaytime(0.45).delayfeedback(0.3)
  .orbit(2)
  .gain(0.3)

$: arrange(
  [4, keys.lpf(1300)],
  [8, keys.lpf(sine.range(1300, 2400).slow(8))],
  [8, keys.lpf(sine.range(1800, 3400).slow(8))],
  [5, keysOut.lpf(1500)]
)

$: arrange(
  [4, pad.gain(0.3)],
  [8, pad.gain(0.24)],
  [8, pad.gain(0.28)],
  [5, padOut.gain(0.3)]
)

$: arrange(
  [4, silence],
  [8, bass],
  [8, bass],
  [5, bassOut]
)

$: arrange(
  [4, silence],
  [8, drumsA],
  [8, drumsB],
  [4, drumsOut],
  [1, silence]
)

$: arrange(
  [12, silence],
  [8, hook],
  [5, silence]
)
