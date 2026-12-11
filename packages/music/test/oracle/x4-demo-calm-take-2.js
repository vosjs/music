setcpm(96 / 4)

const prog = "<[g3,bb3,d4,f4] [g3,bb3,d4,eb4] [g3,c4,eb4,bb4] [f3,ab3,c4,eb4]>"

const keys = note(prog)
  .s("rhodes")
  .struct("x@3 x@3 x@2")
  .velocity("0.8 0.6 0.65")
  .hpf(160)
  .gain(0.75)
  .room(0.35).roomsize(3)
  .orbit(1)

const keysEnd = note("[g3,bb3,d4,f4]")
  .s("rhodes")
  .velocity(0.7)
  .hpf(160)
  .lpf(2200)
  .release(2)
  .gain(0.75)
  .room(0.45).roomsize(4)
  .orbit(1)

const bass = note("<[eb2@3 bb1] [c2@3 g1] [ab1@3 eb2] [bb1@3 f2]>")
  .s("bass_finger")
  .lpf(1000)
  .velocity("0.85 0.65")
  .release(0.2)
  .gain(0.85)

const bassEnd = note("eb2")
  .s("bass_finger")
  .lpf(1000)
  .release(1.5)
  .gain(0.8)

const kick = s("bd ~ ~ ~ ~ ~ bd ~, ~ ~ rim ~")
  .bank("studio")
  .velocity("0.9 0.7")
  .gain(0.7)

const hats = s("hh*8")
  .bank("studio")
  .velocity("0.55 0.3 0.7 0.3 0.55 0.3 0.7 0.35")
  .swingBy(1/12, 4)
  .pan(sine.range(0.4, 0.6).slow(8))
  .gain(0.45)

const hook = note("<[~ g5 bb5 c6 bb5@4] [~ g5 bb5 c6 bb5@4] [~ g5 bb5 c6 bb5@4] [~ g5 bb5 c6 eb6@4]>")
  .s("glock_bright")
  .velocity(0.55)
  .lpf(5000)
  .gain(0.5)
  .room(0.4).roomsize(4)
  .delay(0.25).delaytime(0.375).delayfeedback(0.35)
  .orbit(2)

const strings = note(prog)
  .s("strings_ensemble")
  .attack(0.8).release(1.5)
  .hpf(200)
  .lpf(sine.range(1500, 3500).slow(8))
  .gain(0.5)
  .room(0.5).roomsize(5)
  .orbit(3)

const stringsEnd = note("[g3,bb3,d4,f4]")
  .s("strings_ensemble")
  .attack(0.6).release(2)
  .hpf(200)
  .lpf(2200)
  .gain(0.45)
  .room(0.5).roomsize(5)
  .orbit(3)

// form: intro 4 | A 4 | B (lift) 4 | A' calmer 4 | outro 2  = 18 bars = 45 s

$: arrange([4, keys.lpf(1400)], [4, keys.lpf(2400)], [4, keys.lpf(sine.range(2400, 4000).slow(4))], [4, keys.lpf(2400)], [2, keysEnd])

$: arrange([4, silence], [12, bass], [2, bassEnd])

$: arrange([4, silence], [8, kick], [6, silence])

$: arrange([2, silence], [2, hats.gain(0.3)], [12, hats], [2, silence])

$: arrange([4, silence], [12, hook], [2, silence])

$: arrange([8, silence], [4, strings], [4, strings.gain(0.4)], [2, stringsEnd])
