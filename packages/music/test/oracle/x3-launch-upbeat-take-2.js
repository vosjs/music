setcpm(120 / 4)

const kick = s("bd*4").bank("RolandTR909").gain(0.95)
const clap = s("~ cp ~ cp").bank("RolandTR909").gain(0.6).room(0.15)
const hats = s("[~ hh]*4").bank("RolandTR909").gain(0.45).velocity("0.8 1")
const hats16 = s("hh*16").bank("RolandTR909").gain("0.3 0.2 0.42 0.2")
const oh = s("[~ oh]*4").bank("RolandTR909").gain(0.3)
const riser = s("white").attack(1.8).sustain(1).release(0.1).hpf(4000).gain(0.15)

$: arrange(
  [4, hats.gain(0.3)],
  [3, stack(kick, clap, hats)],
  [1, stack(kick, clap, hats, riser)],
  [4, stack(kick, clap, hats16, oh)],
  [4, stack(s("bd ~ bd ~").bank("RolandTR909").gain(0.9), clap, hats)]
)

const bass = note("<[e2 e2 e3 e2 e2 e2 e3 e2] [c#2 c#2 c#3 c#2 c#2 c#2 c#3 c#2] [a1 a1 a2 a1 a1 a1 a2 a1] [b1 b1 b2 b1 b1 b1 b2 d#2]>")
  .s("sawtooth").lpf(1000).lpenv(2).lpdecay(0.15)
  .decay(0.18).sustain(0.4).release(0.05)
  .velocity("0.85 1").gain(0.55)

$: arrange([4, silence], [12, bass])

const pad = note("<[e3,g#3,b3,f#4] [e3,g#3,b3,d#4] [e3,g#3,b3,c#4] [f#3,a3,b3,d#4]>")
  .s("supersaw").unison(5).detune(0.25)
  .attack(0.2).release(0.8).hpf(180)
  .room(0.4).roomsize(4).gain(0.3)

$: arrange(
  [4, pad.lpf(saw.range(700, 2000).slow(4))],
  [4, pad.lpf(2000)],
  [4, pad.lpf(sine.range(2400, 3400).slow(4)).gain(0.34)],
  [4, pad.lpf(2200)]
)

const arp = note("<[e4 b4 g#4 b4]*2 [e4 b4 g#4 b4]*2 [e4 b4 g#4 b4]*2 [d#4 b4 f#4 b4]*2>")
  .s("square").hpf(250).lpf(sine.range(1500, 3800).slow(8))
  .decay(0.12).sustain(0).velocity("1 0.7 0.85 0.7")
  .delay(0.3).delaytime(0.375).delayfeedback(0.35)
  .pan(sine.range(0.35, 0.65).slow(4)).gain(0.3)

$: arrange([4, arp.gain(0.25)], [12, arp])

const hook = note("<[~ b4 e5 f#5 g#5 ~ f#5 e5] e5 [~ b4 e5 f#5 g#5 ~ b5 ~] [a5 ~ f#5 ~ d#5 ~ ~ ~]>")
  .s("sawtooth").lpf(3000).hpf(300)
  .attack(0.01).decay(0.3).sustain(0.4).release(0.2)
  .room(0.35).delay(0.2).delaytime(0.375).delayfeedback(0.3)
  .orbit(2).gain(0.4)

$: arrange([8, silence], [4, hook], [4, hook.lpf(2400).gain(0.36)])
