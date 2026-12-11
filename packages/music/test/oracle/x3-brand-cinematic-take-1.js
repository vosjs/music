setcpm(96 / 4)

// Form (20 bars = 50 s at 96 BPM):
// 1-4 intro: strings + piano | 5-8 bass enters | 9-12 horn hook + taiko
// 13-18 lift: strings double the hook, driving bass and drums
// 19-20 the logo: arrival on D, everything holds and breathes out

const prog = "<D A Bm7 Gmaj7 D A Bm7 Gmaj7 D A Bm7 Gmaj7 D A Bm7 Gmaj7 Em7 A D D>"

const bassNotes = note("<d2 c#2 b1 g1 d2 c#2 b1 g1 d2 c#2 b1 g1 d2 c#2 b1 g1 e2 a1 d2 d2>")

const hookA     = "<[d4@2 c#4 a3] a3 [b3@2 a3 f#3] [g3@3 a3]>"
const hookAHi   = "<[d5@2 c#5 a4] a4 [b4@2 a4 f#4] [g4@3 a4]>"
const hookEnd   = "<[b3@2 a3 g3] [e3@2 a3 c#4] d4 ~>"
const hookEndHi = "<[b4@2 a4 g4] [e4@2 a4 c#5] d5 ~>"

const horn = n => note(n).s("gm_french_horn").attack(0.08).release(0.8).hpf(120).gain(0.85).room(0.5).roomsize(5)
const strHook = n => note(n).s("gm_string_ensemble_1").attack(0.1).release(0.8).hpf(200).gain(0.55).room(0.5).roomsize(5)

// harmony: held, open string chords, slowly opening over the whole piece
$: chord(prog).voicing().s("gm_string_ensemble_1")
  .attack(0.8).release(2)
  .hpf(170).lpf(saw.range(1400, 5000).slow(20))
  .gain("<0.45 0.5 0.55 0.6 0.65!4 0.7!4 0.8!4 0.8 0.85 0.9 0.8>")
  .room(0.6).roomsize(6).orbit(1)

// pulse: piano arpeggio through the same chords
$: n("0 1 2 3 1 2 3 2").chord(prog).voicing().s("piano")
  .velocity("0.85 0.55 0.65 0.6 0.75 0.55 0.65 0.55")
  .gain("<0.6!12 0.7!6 0.5 0.4>")
  .release(0.8).hpf(200)
  .room(0.45).roomsize(4).orbit(2)

// floor: held bass, then a driving eighth-note ostinato in the lift
$: stack(
  bassNotes.s("sawtooth").attack(0.3).sustain(1).release(0.6)
    .lpf(900).gain(0.55).mask("<0!4 1!8 0!6 1!2>"),
  bassNotes.struct("x*8").s("sawtooth").decay(0.25).sustain(0.35).release(0.1)
    .lpf(1100).lpenv(1.5).lpdecay(0.15)
    .velocity("0.95 0.6 0.7 0.6 0.85 0.6 0.7 0.6")
    .gain(0.55).mask("<0!12 1!6 0!2>")
)

// hook: horn alone, then doubled by strings an octave up, then the cadence home to D
$: arrange(
  [8, silence],
  [4, horn(hookA)],
  [4, stack(horn(hookA), strHook(hookAHi))],
  [4, stack(horn(hookEnd), strHook(hookEndHi))]
).orbit(3)

// drive: taiko builds, rolls into the logo hit
$: arrange(
  [8, silence],
  [4, note("d2 ~ ~ ~ d2 ~ ~ ~").s("gm_taiko_drum").gain(0.6)],
  [5, stack(
    note("d2 ~ ~ d2 ~ ~ d2 ~").s("gm_taiko_drum").velocity("1 0.7 0.85").gain(0.85),
    note("~ ~ ~ ~ ~ ~ ~ [a2 a2]").s("gm_taiko_drum").gain(0.45),
    s("<cr ~ ~ ~ ~>").bank("RolandTR909").gain(0.45)
  )],
  [1, note("d2*16").s("gm_taiko_drum").velocity(saw.range(0.3, 1)).gain(0.85)],
  [1, stack(
    note("d2").s("gm_taiko_drum").gain(0.95),
    s("cr").bank("RolandTR909").gain(0.5)
  )],
  [1, silence]
).room(0.2).orbit(4)
