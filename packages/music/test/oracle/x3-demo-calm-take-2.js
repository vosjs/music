setcpm(96 / 4)

// Form (18 bars at 96 BPM = 45 s): 4 intro | 8 main | 4 lift | 2 resolve on Eb
// Harmony, two bars each: Ebmaj9 | Abmaj9 | Cm9 | Bbsus  (bars 17-18 land back on Ebmaj9)

const kit = "RolandTR808"

// HARMONY: warm open pad, high-passed so the bass owns the floor
$: note("<[g3,bb3,d4,f4] [g3,bb3,c4,eb4] [g3,bb3,d4,eb4] [f3,bb3,c4,eb4]>").slow(2)
  .s("supersaw").unison(5).detune(0.15)
  .attack(0.8).decay(0.5).sustain(0.9).release(1.5)
  .hpf(180).lpf(sine.range(1300, 2600).slow(16)).lpq(1)
  .gain("<0.22 0.24 0.26 0.28 0.3!8 0.34!4 0.3 0.26>")
  .pan(sine.range(0.4, 0.6).slow(12))
  .room(0.5).roomsize(5).orbit(2)

// TEXTURE / PULSE: soft piano arpeggio in eighths, the gentle motor of the piece
$: note("<[eb4 bb4 d5 bb4 g4 bb4 d5 bb4]!2 [eb4 c5 eb5 c5 g4 c5 eb5 c5]!2 [eb4 g4 d5 g4 bb4 g4 d5 g4]!2 [f4 bb4 c5 bb4 eb4 bb4 c5 bb4]!2>")
  .s("piano")
  .velocity("0.85 0.55 0.65 0.5 0.75 0.55 0.65 0.5")
  .hpf(200).lpf("<1800 2000 2200 2400 2800!8 3200!4 2600 2200>")
  .gain("<0.4 0.42 0.45 0.48 0.5!8 0.55!4 0.48 0.42>")
  .pan(0.42)
  .room(0.3).orbit(1)

// FLOOR: round, simple bass from bar 5
$: note("<[eb2@3 eb2] [eb2 ~ bb1 eb2] [ab1@3 ab1] [ab1 ~ eb2 ab1] [c2@3 c2] [c2 ~ g1 c2] [bb1@3 bb1] [bb1 ~ f1 bb1]>")
  .s("sawtooth")
  .attack(0.01).decay(0.4).sustain(0.5).release(0.25)
  .lpf(1000).lpq(1)
  .gain(0.42)
  .mask("<0!4 1!14>")

// PULSE: light, crisp kit that builds by phrase and steps back for the ending
$: arrange(
  [4, silence],
  [4, stack(
    s("bd ~ ~ ~").gain(0.7),
    s("hh*8").velocity("0.5 0.8 0.6 0.85 0.5 0.8 0.6 0.9").gain(0.35)
  ).bank(kit)],
  [4, stack(
    s("bd ~ ~ ~").gain(0.7),
    s("~ rim ~ rim").gain(0.45),
    s("hh*8").velocity("0.5 0.8 0.6 0.85 0.5 0.8 0.6 0.9").gain(0.38)
  ).bank(kit)],
  [4, stack(
    s("bd ~ [~ bd] ~").gain(0.72),
    s("~ rim ~ rim").gain(0.5),
    s("hh*8").velocity("0.55 0.85 0.65 0.9 0.55 0.85 0.65 0.95").gain(0.42),
    s("~ ~ ~ oh").gain(0.25)
  ).bank(kit)],
  [2, stack(
    s("~ rim ~ ~").gain(0.35),
    s("hh*4").velocity("0.6 0.8 0.6 0.7").gain(0.3)
  ).bank(kit)]
)

// HOOK: four singable notes on vibraphone, repeated exactly, opening up at each phrase end
$: arrange(
  [4, silence],
  [8, note("<[~ bb5 g5 f5] [eb5@3 ~] [~ bb5 g5 f5] [eb5@3 ~] [~ bb5 g5 f5] [eb5@3 ~] [~ bb5 g5 bb5] [c6@3 ~]>")],
  [4, note("<[~ bb5 g5 f5] [eb5@3 ~] [~ bb5 g5 bb5] [c6@3 ~]>")],
  [2, note("<[~ bb5 g5 f5] [eb5@4]>")]
)
  .s("gm_vibraphone")
  .velocity(0.85)
  .gain(0.7)
  .hpf(250)
  .pan(0.58)
  .room(0.45).roomsize(4)
  .delay(0.22).delaytime(0.469).delayfeedback(0.3)
  .orbit(3)
