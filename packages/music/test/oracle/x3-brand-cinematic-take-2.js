setcpm(86 / 4)

const prog = "<[f3,c4,a4,c5] [f3,c4,a4,d5] [f3,d4,a4,c5] [[f3,c4,g4,c5] [e3,c4,g4,c5]]>"
const roots = "<f2 d2 bb1 c2>"
const hook = "<[a4 c5 f5@2] [e5@3 d5] [d5@3 c5] c5 [a4 c5 f5@2] [e5@3 d5] [d5@3 c5] [c5 e5 g5@2]>"

const arp = note("<[f3 c4 a4 c5 f5 c5 a4 c4] [d3 a3 f4 c5 d5 c5 a4 f4] [bb2 f3 d4 a4 c5 a4 f4 d4] [c3 g3 c4 f4 g4 e4 c4 g3]>")
  .s("piano")
  .velocity("0.9 0.6 0.7 0.6 0.8 0.6 0.7 0.6")
  .release(1.2)
  .hpf(140)
  .room(0.4).roomsize(5)

const strings = note(prog)
  .s("gm_string_ensemble_1")
  .attack(0.7).release(1.6)
  .hpf(170)
  .room(0.5).roomsize(6)
  .orbit(2)

const horn = note(hook)
  .s("gm_french_horn")
  .attack(0.08).release(0.9)
  .room(0.5).roomsize(6)
  .orbit(3)

const hookStrings = note(hook)
  .s("gm_string_ensemble_2")
  .attack(0.12).release(1)
  .hpf(220)
  .room(0.5).roomsize(6)
  .orbit(3)

const bassHeld = note(roots)
  .s("gm_contrabass")
  .attack(0.2).release(1)
  .lpf(1200)

const bassPulse = note(roots).struct("x*8")
  .s("sawtooth")
  .lpf(1000).lpenv(1.5).lpdecay(0.15)
  .decay(0.25).sustain(0.2).release(0.1)
  .velocity("1 0.6 0.75 0.6 0.9 0.6 0.75 0.6")

const taiko = note("c3").s("gm_taiko_drum")

$: arrange(
  [4, arp.gain(0.5).lpf(2600)],
  [4, arp.gain(0.55)],
  [8, arp.gain(0.5)],
  [2, note("[f2,c3,f3,a3,c4,f4]").s("piano").release(3).room(0.5).roomsize(6).gain(0.65).slow(2)]
)

$: arrange(
  [4, strings.lpf(1200).gain(0.45)],
  [4, strings.lpf(2400).gain(0.5)],
  [8, strings.lpf(sine.range(1800, 4500).slow(8)).gain(0.55)],
  [2, note("[f3,c4,a4,c5,f5]").s("gm_string_ensemble_1").attack(0.05).release(2).hpf(170).lpf(4500).room(0.5).roomsize(6).orbit(2).gain(0.6).slow(2)]
)

$: arrange(
  [4, silence],
  [4, bassHeld.gain(0.75)],
  [8, stack(bassHeld.gain(0.7), bassPulse.gain(0.42))],
  [2, stack(
    note("f2").s("gm_contrabass").attack(0.05).release(2).lpf(1200).gain(0.8),
    note("f2").s("sawtooth").lpf(800).attack(0.02).sustain(1).release(1.5).gain(0.35)
  ).slow(2)]
)

$: arrange(
  [4, silence],
  [4, horn.add(note(-12)).gain(0.6)],
  [8, stack(horn.gain(0.72), hookStrings.gain(0.45))],
  [2, stack(
    note("f5").s("gm_french_horn").attack(0.05).release(2).room(0.5).roomsize(6).orbit(3).gain(0.72),
    note("f5").s("gm_string_ensemble_2").attack(0.05).release(2).hpf(220).room(0.5).roomsize(6).orbit(3).gain(0.45)
  ).slow(2)]
)

$: arrange(
  [4, silence],
  [3, taiko.struct("x ~ ~ ~ ~ ~ x ~").velocity("1 0.6").gain(0.5)],
  [1, taiko.struct("x ~ x ~ x x x x").velocity("0.4 0.5 0.6 0.7 0.8 0.9").gain(0.6)],
  [4, stack(
    taiko.struct("x ~ ~ x ~ ~ x ~").velocity("1 0.7 0.85").gain(0.8),
    s("timpani").note(roots).struct("x ~ ~ ~ ~ ~ ~ ~").gain(0.55)
  )],
  [3, stack(
    taiko.struct("x ~ ~ x ~ ~ x ~").velocity("1 0.7 0.85").gain(0.8),
    s("timpani").note(roots).struct("x ~ ~ ~ ~ ~ ~ ~").gain(0.55),
    s("hh*8").bank("RolandTR909").velocity("0.6 1").hpf(6000).gain(0.18)
  )],
  [1, stack(
    s("timpani").note("c2*16").velocity(saw.range(0.3, 1)).gain(0.7),
    taiko.struct("x x x x").velocity("0.6 0.75 0.9 1").gain(0.8)
  )],
  [2, stack(
    taiko.gain(1),
    s("timpani").note("f2").gain(0.8),
    s("gong").gain(0.45).room(0.4)
  ).slow(2)]
)
