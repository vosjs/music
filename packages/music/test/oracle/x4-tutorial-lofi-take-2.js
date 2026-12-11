setcpm(80 / 4)

const chords = note("<[eb3,g3,bb3,c4] [d3,f3,a3,bb3] [eb3,g3,ab3,c4] [d3,g3,ab3,c4]>")

const keys = chords
  .struct("x@5 x@3")
  .velocity("0.8 0.6")
  .s("rhodes")
  .attack(0.01).release(0.8)
  .hpf(170)
  .room(0.35).roomsize(3)
  .gain(0.8)

const keysEnd = note("[eb3,bb3,d4,f4,g4]")
  .s("rhodes")
  .release(2)
  .hpf(170)
  .lpf(1800)
  .room(0.45).roomsize(4)
  .gain(0.8)
  .slow(2)

const bassline = note("<[ab1 ~ ~ ab1 ~ ~ eb2 ~] [g1 ~ ~ g1 ~ ~ d2 ~] [f1 ~ ~ f1 ~ ~ c2 ~] [bb1 ~ ~ bb1 ~ f1 ab1 a1]>")
  .s("bass_finger")
  .swingBy(1/6, 4)
  .velocity("0.9 0.7 0.8 0.75")
  .release(0.2)
  .lpf(1000)
  .gain(0.9)

const bassEnd = note("eb2").s("bass_finger").release(1).lpf(1000).gain(0.85).slow(2)

const hats = s("hh*8").bank("acoustic")
  .swingBy(1/6, 4)
  .velocity("0.75 0.45 0.6 0.45")
  .pan(sine.range(0.4, 0.6).slow(4))
  .lpf(7000)
  .gain(0.5)

const groove = stack(
  s("bd ~ ~ ~ ~ ~ bd ~ ~ ~ bd ~ ~ ~ ~ ~, ~ sd ~ sd").bank("acoustic").lpf(6000).gain(0.85),
  hats
)

const introDrums = stack(
  s("~ rim ~ rim").bank("acoustic").gain(0.55),
  hats.gain(0.35)
)

const liftDrums = stack(
  groove,
  s("sh*8").bank("acoustic").swingBy(1/6, 4).velocity("0.6 0.35").gain(0.35).pan(0.65),
  s("~ ~ ~ ~ ~ ~ ~ oh").bank("acoustic").gain(0.3)
)

const hook = note("<[~ ~ bb4 c5 eb5@3 ~] [~ ~ bb4 c5 d5@3 ~] [~ ~ bb4 c5 eb5@3 ~] [~ ~ ab4 g4 f4@3 ~]>")
  .s("guitar_clean")
  .release(0.6)
  .hpf(300)
  .room(0.3).roomsize(3)
  .delay(0.25).delaytime(0.5625).delayfeedback(0.35)
  .orbit(2)
  .gain(0.7)

const hookLift = stack(
  hook.gain(0.8),
  hook.add(note(12)).s("glock_bright").gain(0.22).room(0.4)
)

const hookEnd = note("<[~ ~ bb4 c5 g4@4] ~>")
  .s("guitar_clean")
  .release(1.2)
  .hpf(300)
  .room(0.4).roomsize(4)
  .delay(0.25).delaytime(0.5625).delayfeedback(0.35)
  .orbit(2)
  .gain(0.7)

$: arrange(
  [4, keys.lpf(1300)],
  [4, keys.lpf(sine.range(1500, 2600).slow(8))],
  [4, keys.lpf(sine.range(2400, 3400).slow(8))],
  [2, keysEnd]
)

$: arrange(
  [2, silence],
  [2, bassline.early(2)],
  [8, bassline],
  [2, bassEnd]
)

$: arrange(
  [2, silence],
  [2, introDrums],
  [4, groove],
  [4, liftDrums],
  [2, silence]
)

$: arrange(
  [4, silence],
  [4, hook.lpf(2200)],
  [4, hookLift],
  [2, hookEnd]
)

$: s("vinyl").slow(8 / 3).hpf(200).gain(0.3)
