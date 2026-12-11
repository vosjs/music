setcpm(96 / 4)

const prog = "<[d3,a3,c4,f4] [d3,a3,bb3,f4] [d3,g3,bb3,f4] [eb3,g3,c4,f4]>"
const progEnd = "<[d3,a3,c4,f4] [d3,g3,bb3,f4] [eb3,g3,c4,f4] [d3,a3,c4,f4]>"

const keys = (p) => note(p)
  .struct("x@3 x@5")
  .velocity("0.85@3 0.65@5")
  .s("rhodes")
  .hpf(160)
  .release(0.6)
  .pan(sine.range(0.42, 0.58).slow(8))
  .room(0.25)
  .gain(0.75)
  .orbit(1)

$: arrange(
  [4, keys(prog).lpf(saw.range(1200, 2800).slow(4))],
  [16, keys(prog).lpf(sine.range(2000, 4000).slow(8))],
  [4, keys(progEnd).lpf(2200)]
)

const bassWhole = note("<bb1 g1 eb2 f1>").s("bass_finger").lpf(1000).release(0.3).gain(0.8)
const bassGroove = note("<[bb1@3 ~ bb1@2 ~ f1] [g1@3 ~ g1@2 ~ d2] [eb2@3 ~ eb2@2 ~ bb1] [f1@3 ~ f1@2 ~ c2]>")
  .s("bass_finger").lpf(1100).release(0.15).velocity("0.95@3 0.7@5").gain(0.85)
const bassEnd = note("<bb1 eb2 f1 bb1>").s("bass_finger").lpf(1000).release(0.4).gain(0.8)

$: arrange([4, bassWhole], [16, bassGroove], [4, bassEnd])

const kick = s("bd ~ ~ ~ ~ bd ~ ~").bank("acoustic").gain(0.75)
const kick2 = s("bd ~ ~ bd ~ bd ~ ~").bank("acoustic").gain(0.75)
const rim = s("~ rim ~ rim").bank("acoustic").gain(0.45)
const shaker = s("sh*8").bank("acoustic").velocity("0.5 0.8").gain(0.55)
const hats = s("~ hh ~ hh ~ hh ~ hh").bank("acoustic").gain(0.35)

$: arrange(
  [2, silence],
  [2, shaker],
  [8, stack(kick, rim, shaker)],
  [8, stack(kick2, rim, shaker, hats)],
  [4, shaker.mask("<1 1 1 0>")]
).swingBy(1/12, 4)

const hook = note("<[~ d5 f5 c5 ~ ~ ~ ~] [~ d5 f5 c5 ~ ~ ~ ~] [~ d5 f5 bb4 ~ ~ ~ ~] [~ d5 f5 g5 ~ f5 ~ ~]>")
const hookEnd = note("<[~ d5 f5 c5 ~ ~ ~ ~] ~ [~ d5 f5 bb4 ~ ~ ~ ~] ~>")

const vibes = (p) => p
  .s("gm_vibraphone")
  .release(1)
  .room(0.45)
  .delay(0.25).delaytime(0.469).delayfeedback(0.3)
  .orbit(2)

$: arrange(
  [4, silence],
  [8, vibes(hook).gain(0.6)],
  [8, vibes(hook).gain(0.7)],
  [4, vibes(hookEnd).gain(0.55)]
)

const strings = (p) => note(p)
  .add(note(12))
  .s("strings_ensemble")
  .attack(0.9)
  .release(1.5)
  .hpf(200)
  .lpf(3000)
  .room(0.5)
  .orbit(3)

$: arrange(
  [12, silence],
  [8, strings(prog).gain(sine.range(0.35, 0.5).slow(8))],
  [4, strings(progEnd).gain(0.4)]
)
