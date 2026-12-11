setcpm(96 / 4)

const order = ['A', 'C', 'F', 'D', 'A', 'C', 'F', 'D', 'A', 'C', 'F', 'D', 'F', 'D', 'A', 'C', 'D', 'A']
const seq = m => '<' + order.map(k => m[k]).join(' ') + '>'

const pads = {
  A: '[e3,a3,c#4,g#4,b4]',
  C: '[e3,g#3,c#4,g#4,b4]',
  F: '[e3,a3,c#4,f#4,g#4]',
  D: '[f#3,a3,c#4,e4,a4]'
}
const arps = {
  A: '[a3 c#4 e4 g#4 b4 g#4 e4 c#4]',
  C: '[g#3 c#4 e4 g#4 b4 g#4 e4 c#4]',
  F: '[a3 c#4 e4 f#4 g#4 f#4 e4 c#4]',
  D: '[a3 d4 e4 f#4 a4 f#4 e4 d4]'
}
const roots = {A: 'a1', C: 'c#2', F: 'f#1', D: 'd2'}

$: note(seq(pads))
  .s("gm_pad_warm")
  .attack(0.8).release(1.5)
  .hpf(170)
  .lpf("<1200!4 2200!8 3400!4 1600!2>")
  .gain(0.6)
  .room(0.5).roomsize(5)
  .orbit(2)

$: note(seq(arps))
  .s("gm_epiano1")
  .velocity("0.9 0.6 0.7 0.6 0.85 0.6 0.7 0.55")
  .hpf(200)
  .lpf(sine.range(1400, 3200).slow(16))
  .pan(sine.range(0.35, 0.65).slow(8))
  .gain("<0.45!4 0.5!12 0.42 0.38>")
  .room(0.35)
  .orbit(2)

$: note(seq(roots)).struct("x ~ ~ x ~ ~ x ~")
  .s("gm_electric_bass_finger")
  .lpf(1100)
  .gain(0.85)
  .mask("<0!4 1!14>")
  .orbit(1)

$: note("<[~ c#5 e5 b4] ~ [~ c#5 e5 f#5] [e5@3 ~]>")
  .s("gm_vibraphone")
  .velocity("0.8 0.9 1 0.8")
  .gain(0.65)
  .room(0.4)
  .delay("<0.15!12 0.3!4 0.15!2>").delaytime(0.469).delayfeedback(0.35)
  .mask("<0!4 1!12 0!2>")
  .orbit(2)

$: s("bd ~ ~ ~ ~ ~ bd ~").bank("RolandTR808")
  .gain(0.85)
  .mask("<0!4 1!7 0 1!4 0!2>")
  .orbit(1)

$: s("~ rim ~ rim").bank("RolandTR808")
  .gain(0.45)
  .mask("<0!4 1!7 0 1!4 0!2>")
  .orbit(1)

$: s("hh*8").bank("RolandTR808")
  .velocity("1 0.55 0.8 0.55")
  .gain("<0.3!12 0.38!4 0.3!2>")
  .hpf(6000)
  .mask("<0!6 1!5 0 1!4 0!2>")
  .orbit(1)
