setcpm(84 / 4)

const prog = "<[f#3,a3,e4,a4] [f#3,a3,d4,b4] [f#3,b3,d4,b4] [a3,c#4,e4,a4]>"
const roots = "<d2 b1 g1 a1>"

const strings = note(prog).s("strings_ensemble").attack(0.6).release(1.5).hpf(180).room(0.5).roomsize(6)

$: arrange(
  [4, strings.gain(0.5).lpf(1800)],
  [4, strings.gain(0.6).lpf(2600)],
  [8, strings.gain(0.72).lpf(sine.range(2600, 5000).slow(8))],
  [2, note("[f#3,a3,d4,a4,d5]").slow(2).s("strings_ensemble").attack(0.3).release(2.5).hpf(180).gain(0.75).room(0.6).roomsize(7)]
)

const arp = note("<[d4 a4 e5 f#5 a5 f#5 e5 a4] [b3 f#4 d5 e5 f#5 e5 d5 f#4] [g3 d4 b4 d5 f#5 d5 b4 d4] [a3 e4 c#5 e5 a5 e5 c#5 e4]>")
  .s("grand_pedal").velocity("1 .6 .75 .6 .85 .6 .75 .6").room(0.4).roomsize(5)

$: arrange(
  [4, arp.mask("1 0 1 0 1 0 1 0").lpf(2200).gain(0.55)],
  [4, arp.lpf(3000).gain(0.6)],
  [8, arp.lpf(5000).gain(0.62)],
  [2, note("[d3,a3,f#4,d5]").slow(2).s("grand_pedal").gain(0.65).room(0.5).roomsize(6)]
)

const bass = note(roots).s("sawtooth").attack(0.05).decay(0.3).sustain(0.7).release(0.5)

$: arrange(
  [4, silence],
  [4, bass.lpf(900).gain(0.45)],
  [8, bass.ply(8).decay(0.25).sustain(0.4).release(0.2).lpf(1100).velocity("1 .7 .8 .7 .9 .7 .8 .7").gain(0.5)],
  [2, note("d2").slow(2).s("sawtooth").attack(0.02).release(2).lpf(900).gain(0.5)]
)

const timpB = stack(
  note("d2 ~ ~ ~ ~ ~ a1 ~").s("timpani").gain(0.8).mask("<1 1 1 0>"),
  note("d2*16").s("timpani").gain(saw.range(0.3, 1)).mask("<0 0 0 1>")
)

const drumsC = stack(
  s("bd ~ ~ bd ~ ~ bd ~, ~ ~ ~ ~ sd ~ ~ ~").bank("acoustic").gain(0.85),
  s("hh*8").bank("acoustic").velocity("1 .6").gain(0.4),
  s("<cr ~ ~ ~>").bank("acoustic").gain(0.55),
  s("<~ ~ ~ ~ ~ ~ ~ [~ ~ ~ ~ sd*4]>").bank("acoustic").gain(0.6),
  note("d2 ~ ~ ~ ~ ~ ~ ~").s("timpani").gain(0.75).mask("<1 1 1 1 1 1 1 0>"),
  note("d2*16").s("timpani").gain(saw.range(0.3, 1)).mask("<0 0 0 0 0 0 0 1>")
)

$: arrange(
  [4, silence],
  [4, timpB],
  [8, drumsC],
  [2, stack(s("[bd,cr] ~ ~ ~").bank("acoustic").gain(0.9), note("d2").s("timpani").gain(0.9)).slow(2)]
)

const hook = note("<[a4@3 f#4] [d5@3 c#5] [b4@3 a4] a4 [a4@3 f#4] [d5@3 c#5] [b4@3 d5] [c#5@2 e5@2]>")
  .s("gm_french_horn").attack(0.08).release(0.8).room(0.45).roomsize(6).orbit(2)

$: arrange(
  [8, silence],
  [8, hook.gain(0.7)],
  [2, note("[a4,d5]").slow(2).s("gm_french_horn").release(2).gain(0.7).room(0.5).roomsize(6).orbit(2)]
)
