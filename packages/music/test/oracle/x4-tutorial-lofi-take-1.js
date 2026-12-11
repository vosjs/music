setcpm(72 / 4)

// 12 bars = 40 s at 72 BPM
// form: 2 intro (keys + vinyl, hats creep in) | 4 main (drums, bass) | 4 lift (hook, filter fully open) | 2 outro (drums thin out, resolve to Am)

// harmony: Rhodes, slow chords, smooth voice leading, filter breathes open toward the lift and closes again
$: note("<[f3,a3,c4,e4] [g3,b3,d4,e4] [e3,b3,c4,g4] [e3,a3,c4,g4] [f3,a3,c4,e4] [g3,b3,d4,e4] [e3,b3,c4,g4] [e3,a3,c4,g4] [f3,a3,c4,e4] [g3,b3,d4,e4] [e3,a3,c4,g4] [e3,b3,c4,g4]>")
  .struct("x@5 x@3")
  .s("rhodes")
  .velocity("0.85 0.6")
  .hpf(160)
  .lpf(cosine.range(3200, 1400).slow(12))
  .gain(0.75)
  .room(0.3).roomsize(3)
  .pan(0.45)

// floor: finger bass, roots with a walk up to the next bar
$: note("<~ ~ [a1@3 a1 ~ ~ e2 g2] [f1@3 f1 ~ ~ c2 e2] [d2@3 d2 ~ ~ a1 c2] [e2@3 e2 ~ ~ b1 d2] [a1@3 a1 ~ ~ e2 g2] [f1@3 f1 ~ ~ c2 e2] [d2@3 d2 ~ ~ a1 c2] [e2@3 e2 ~ ~ b1 d2] [f1@3 f1 ~ ~ c2 e2] a1>")
  .s("bass_finger")
  .lpf(1000)
  .release(0.08)
  .gain(0.9)
  .swingBy(1/6, 4)

// pulse: lazy boom-bap on the acoustic kit, swung
const kick  = s("bd ~ ~ ~ ~ ~ ~ bd ~ ~ bd ~ ~ ~ ~ ~").bank("acoustic").gain(0.9)
const snare = s("~ sd ~ sd").bank("acoustic").gain(0.7)
const hats  = s("hh*8").bank("acoustic").velocity("0.9 0.5 0.75 0.5 0.85 0.5 0.75 0.6").gain(0.5)
const rim   = s("~ rim ~ rim").bank("acoustic").gain(0.55)
const air   = s("~ ~ ~ ~ ~ ~ ~ oh").bank("acoustic").gain(0.3)
$: arrange(
  [1, silence],
  [1, hats.gain(0.35)],
  [4, stack(kick, snare, hats)],
  [4, stack(kick, snare, hats, air)],
  [2, stack(hats.gain(0.4), rim)]
).swingBy(1/6, 4)

// hook: a three-note clean-guitar motif, repeated, answered at phrase ends
$: note("<~ ~ ~ ~ ~ ~ [~ e5 g5 a5 ~ ~ g5 ~] [~ ~ e5 ~ c5 ~ ~ ~] [~ e5 g5 a5 ~ ~ g5 ~] [~ ~ e5 ~ d5 ~ b4 ~] [~ e5 g5 a5 ~ ~ g5 ~] [~ ~ e5 ~ c5@4]>")
  .s("guitar_clean")
  .hpf(250)
  .lpf(3500)
  .release(0.3)
  .gain(0.6)
  .room(0.35).roomsize(4)
  .delay(0.2).delaytime(0.625).delayfeedback(0.3)
  .pan(0.6)
  .orbit(2)
  .swingBy(1/6, 4)

// texture: vinyl bed (8 s loop = 2.4 bars at 72 BPM)
$: s("vinyl").slow(2.4).hpf(300).gain(0.35)
