setcpm(92 / 4)

const keys = note("<[e3,g#3,b3,c#4] [e3,a3,b3,c#4] [f#3,a3,c#4,e4] [f#3,a3,b3,e4]>")
  .struct("x@5 x@3")
  .s("rhodes")
  .velocity("0.8 0.6")
  .attack(0.01).release(0.8)
  .hpf(170)
  .lpf(sine.range(1800, 4200).slow(16))
  .pan(sine.range(0.42, 0.58).slow(8))
  .room(0.35).roomsize(3)
  .gain(0.75)

const bass = note("<[a1@3 a1@3 e2@2] [f#1@3 f#1@3 c#2@2] [d2@3 d2@3 a1@2] [e2@3 e2@3 b1@2]>")
  .s("bass_finger")
  .lpf(1100)
  .velocity("0.85 0.7 0.75")
  .release(0.15)
  .room(0.05)
  .gain(0.85)

const hatsSoft = s("~ hh ~ hh ~ hh ~ hh").bank("studio")
  .velocity("0.6 0.45")
  .hpf(6000)
  .gain(0.3)

const hats = s("hh*8").bank("studio")
  .velocity("0.75 0.35 0.55 0.35 0.75 0.35 0.55 0.45")
  .hpf(5000)
  .pan(0.58)
  .gain(0.35)

const groove = s("bd ~ ~ ~ ~ ~ bd ~, ~ rim ~ rim").bank("studio")
  .velocity("0.9 0.7")
  .gain(0.6)

const grooveLift = s("bd ~ ~ bd ~ ~ bd ~, ~ rim ~ rim, ~ sh ~ sh ~ sh ~ sh").bank("studio")
  .velocity("0.9 0.65 0.8 0.65")
  .gain(0.6)

const hook = note("<[~ e5 ~ c#5 b4@2 ~ ~]!3 [~ e5 ~ f#5 e5@2 ~ ~]>")
  .s("glock_bright")
  .velocity("0.7 0.55 0.6")
  .delay(0.3).delaytime(0.49).delayfeedback(0.35)
  .room(0.45).roomsize(4)
  .pan(0.4)
  .gain(0.4)

const hookEnd = note("<[~ e5 ~ c#5 b4@2 ~ ~] [a4@6 ~ ~]>")
  .s("glock_bright")
  .velocity(0.6)
  .delay(0.3).delaytime(0.49).delayfeedback(0.35)
  .room(0.5).roomsize(4)
  .pan(0.4)
  .gain(0.4)

const strings = note("<[c#4,e4,a4] [c#4,f#4,a4] [d4,f#4,a4] [b3,e4,g#4]>")
  .s("strings_ensemble")
  .attack(1.2).release(1.8)
  .hpf(200)
  .lpf(sine.range(1500, 3200).slow(8))
  .room(0.5).roomsize(5)
  .pan(0.6)
  .gain(0.45)

$: keys

$: arrange([4, silence], [14, bass])

$: arrange([4, hatsSoft], [12, hats], [2, hatsSoft.gain(0.2)])

$: arrange([4, silence], [8, groove], [4, grooveLift], [2, silence])

$: arrange([8, silence], [8, hook], [2, hookEnd])

$: arrange([12, silence], [6, strings])
