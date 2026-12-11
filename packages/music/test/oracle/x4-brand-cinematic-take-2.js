setcpm(96 / 4)

const prog = "<[f3,c4,a4,c5] [e3,c4,g4,c5] [d3,a3,f4,c5] [d3,bb3,f4,c5]>"
const progEnd = "[d3,bb3,f4,d5] [e3,c4,g4,e5] [f3,c4,a4,f5]@2"

const arp = "<[f3 c4 a4 c5 g4 c5 a4 c4] [e3 c4 g4 c5 g4 c5 g4 c4] [d3 a3 f4 c5 a4 c5 f4 a3] [bb2 f3 d4 c5 bb4 c5 f4 d4]>"
const arpEnd = "<[bb2 f3 d4 c5 bb4 d5 f4 d4] [c3 g3 e4 c5 g4 e5 c5 g4] [f2,c3,f3,a3,c4,f4] ~>"

const hook = "<[a4 c5 f5@2] [e5@3 c5] [d5 c5 a4@2] [d5 c5@3]>"
const hookEnd = "d5 c5 f5@2 e5@3 g5 f5@8"

const strings = (p) => p.s("strings_ensemble").attack(0.8).release(2).hpf(170).room(0.5).roomsize(5).orbit(2)
const piano = (p) => p.s("grand_pedal").velocity("0.9 0.6 0.75 0.6 0.85 0.6 0.75 0.6").room(0.4).roomsize(4)
const bass = (p) => p.s("sawtooth").lpf(1000).attack(0.02).release(0.4)
const horn = (p) => p.s("gm_french_horn").attack(0.08).release(0.9).hpf(180).room(0.5).roomsize(5).orbit(3)

$: arrange(
  [4, strings(note(prog)).lpf(900).gain(0.4)],
  [8, strings(note(prog)).lpf(saw.range(1000, 3200).slow(8)).gain(0.55)],
  [4, strings(note(prog)).lpf(4500).gain(0.65)],
  [4, strings(note(progEnd).slow(4)).lpf(4500).gain(0.65)]
)

$: arrange(
  [4, piano(note(arp)).gain(0.55)],
  [8, piano(note(arp)).gain(0.6)],
  [4, piano(note(arp)).gain(0.65)],
  [4, piano(note(arpEnd)).gain(0.65)]
)

$: arrange(
  [4, silence],
  [4, bass(note("<f2 e2 d2 bb1>")).sustain(1).gain(0.4)],
  [4, bass(note("<[f2*8] [e2*8] [d2*8] [bb1*8]>")).decay(0.2).sustain(0.4).gain(0.45)],
  [4, bass(note("<[f2*8] [e2*8] [d2*8] [bb1*8]>")).decay(0.2).sustain(0.45).gain(0.5)],
  [4, bass(note("[bb1*8] [c2*8] f1@2").slow(4)).decay(0.3).sustain(0.6).release(2).gain(0.5)]
)

$: arrange(
  [4, silence],
  [4, s("bd ~ ~ ~").bank("acoustic").gain(0.7)],
  [4, stack(
    s("bd ~ ~ bd ~ ~ bd ~").bank("acoustic").gain(0.75),
    s("sh*8").bank("acoustic").velocity("0.5 0.3 0.4 0.3").gain(0.4),
    s("<~ ~ ~ [~ ~ ~ ~ lt lt lt lt]>").bank("acoustic").gain(0.6)
  )],
  [4, stack(
    s("<[bd,cr] bd bd bd> ~ ~ bd ~ ~ bd ~").bank("acoustic").gain(0.8),
    s("~ ~ sd ~ ~ ~ sd ~").bank("acoustic").gain(0.6).room(0.3),
    s("hh*8").bank("acoustic").velocity("0.6 0.35 0.5 0.35").gain(0.45)
  )],
  [4, s("<[bd ~ ~ ~ bd ~ ~ ~] [bd ~ lt ~ [lt lt] [lt lt] [lt lt lt lt] [lt lt lt lt]] [bd,cr] ~>").bank("acoustic").gain(0.8).room(0.2)]
)

$: arrange(
  [8, silence],
  [4, horn(note(hook)).lpf(2200).gain(0.5)],
  [4, stack(
    horn(note(hook)).gain(0.7),
    horn(note(hook).add(note(-12))).gain(0.45)
  )],
  [4, stack(
    horn(note(hookEnd).slow(4)).gain(0.7),
    horn(note(hookEnd).slow(4).add(note(-12))).gain(0.45)
  )]
)
