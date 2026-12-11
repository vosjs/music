# House and disco: melodic deep house, minimal tech house, tropical house, nu-disco, disco-funk

Four-on-the-floor genres between 100 and 128 BPM.
A piece here reads as made by a person when it is one committed 4- or 8-bar loop of a few parts, each with its own simple figure, each played the way its instrument is played, on a recording or a designed patch.

## At a glance

Bars for 30 / 45 / 60 s name the bar whose downbeat is the final hit, with about 2 s left for it to ring.

| Genre | Tempo | Bar; bars for 30 / 45 / 60 s | Swing | Kit | Bass | Harmony | Hook |
|---|---|---|---|---|---|---|---|
| Melodic deep house | 120 to 126 | 1.94 s at 124; 15 / 23 / 30 | hats, percussion, bass and stabs, `swingBy(0.06, 8)` to `swingBy(0.16, 8)` | `.bank("RolandTR909")`, layered kick, two claps | sine sub plus a filtered saw; long roots, an off-beat octave answer | 2 to 4 chords, 1 or 2 bars each; one chord for 8 bars also works | yes: a short pluck or stab riff |
| Minimal tech house | 124 to 128 | 1.90 s at 126; 15 / 23 / 31 | straight, or up to `swingBy(0.08, 8)` on hats and percussion | `.bank("RolandTR909")` or `.bank("accordclean")`, kick in three layers | one or two pitches, short notes between the kicks | one chord, or none: a single stab on an off-beat | the bass figure or the stab is the riff; no lead |
| Tropical house | 100 to 110 | 2.31 s at 104; 13 / 19 / 26 | hats and conga, `swingBy(0.12, 8)` | `.bank("accordclean")`, snaps on 2 and 4, open hat on the off-beats | sine sub plus a saw through `ftype("ladder")`; a bounce of 3 or 4 notes a bar | 4 chords, 1 bar each, one loop for the whole cue | yes: a mallet riff written as a rhythm part; no separate lead |
| Nu-disco | 114 to 122 | 2.03 s at 118; 14 / 22 / 29 | hats, guitar, conga and bass, `swingBy(0.08, 8)` | `.bank("RolandTR909")`, two claps, conga from the `.bank("LinnDrum")` percussion | octaves: root on the beat, octave on the off-beat | 4 chords, 1 bar each, about half the changes pushed a 16th or an 8th | yes: a 4-bar synth phrase, stated twice with a new ending |
| Disco-funk | 116 to 128 | 2.00 s at 120; 15 / 22 / 30 | none; the kit is played straight | `kit_kick`, `kit_snare`, `kit_hat`, `kit_ohat`, with a `.bank("accordclean")` kick under | `bass_finger` octaves, the octave louder than the root | a one-chord vamp, with one move of 2 + 2 bars | yes: brass stabs, a 3-note pickup on beat 4 |

## Drums

- The kick plays every beat and stays on the grid. It changes only at a seam: beat 4 left empty before a new section, or out for a 2- to 4-bar break.
- Build the kick from layers that each do one job: a machine kick high-passed near 110 Hz for the click, a sine at the key's root with a fast pitch drop for the body, and if it still lacks attack a 15 to 25 ms band-passed noise burst.
- Claps sit on 2 and 4 in two layers from different banks: the main one 4 to 7 ms early, the second a few ms late, high-passed and off centre. One clap alone sounds thin.
- Hats are 16ths with three or four velocity levels, never flat. Leave the off-beat 8ths to the open hat and give both `cut(1)` so the closed hat chokes the open one.
- Choose one swing amount and put it on every part that plays the even 16ths (hats, percussion, bass, guitar, stabs), or use none. `swingBy(x, 8)` moves only those 16ths, so the kick and the backbeat do not move.
- One extra percussion voice is enough: a conga (the percussion lane of `.bank("LinnDrum")` at two speeds) or a rim. Disco-funk may add `tambourine` 16ths accented on the off-beat 8ths. Leave out the 16th shaker rattle.
- Disco-funk is a played kit: `kit_kick` with a clean machine kick under it, `kit_snare` with `realclaps` on the backbeat, a soft ghost on the "and" of 3 whose level changes from bar to bar. In the other four genres use the machines.
- A fill belongs to an 8-bar seam and each seam gets a different one: a rising run of snare 16ths on beat 4, three toms, a missing kick.

```js
setcpm(124 / 4)
const SW = 0.1                                  // one swing amount for every part with even 16ths
const kick = s("bd*4")
$: kick.bank("RolandTR909").hpf(110).gain(0.45).orbit(1)                                   // click
$: kick.s("sine").note("ab1").clip(0.3).decay(0.05).sustain(0.9).release(0.08).penv(24).pdecay(0.035).gain(0.7).orbit(1)  // body
$: s("~ cp ~ cp").bank("RolandTR909").early(0.0036).hpf(250).gain(0.5).orbit(1)            // 7 ms early
$: s("~ cp ~ cp").bank("LinnDrum").late(0.0026).hpf(1200).gain(0.22).pan(0.56).orbit(1)    // second layer, 5 ms late
$: s("[hh hh ~ hh]*4").bank("RolandTR909").velocity("[.5 .3 ~ .4 .55 .28 ~ .45]*2").cut(1).hpf(8000).gain(0.36).swingBy(SW, 8).orbit(1)
$: s("[~ oh]*4").bank("RolandTR909").velocity("<[.8 .68 .8 .66] [.78 .6 .74 .85]>").cut(1).decay(0.12).hpf(6000).gain(0.28).swingBy(SW, 8).orbit(1)
```

## Bass

- House and tropical: the bass is a sine sub with a filtered saw on the same notes. Hold the root from a kick, answer with a short octave or 5th on an off-beat, and walk into bar 1 at the end of every 4th or 8th bar. The bass leaves in the break.
- Do not start a bass note on every kick. In human reference tracks about one kick in five starts a bass note; in pieces the listener marked as machine-made it was one in three, and in the worst of them four in five.
- Disco: octaves. The root takes the beat, the octave pops on the off-beat, a muted ghost follows on the next 16th. When a chord is pushed, tie the bass over the bar line with it. Add an approach (two chromatic steps, or the 5th) into every second change, not into all of them.
- Duck the bass under the kick with a silent copy of the kick: `duckdepth(0.12)` to `duckdepth(0.45)`, recovering within 100 to 150 ms. Keep the low end mono with `master({ monobass: 120 })`.

```js
setcpm(120 / 4)
const b = note("[a1@2 a2 a2 a1@2 a2 a2 a1@2 a2 a2 a1@2 a2 ~]")           // root, octave, ghost
  .velocity("[.8@2 1 .42 .76@2 .95 .38 .78@2 1 .42 .76@2 .95 0]")
$: b.s("bass_finger").clip(1).release(0.08).lpf(800).veltone(0.5).gain(0.74).orbit(2)
$: b.s("sine").clip(0.8).decay(0.15).sustain(0.6).lpf(150).gain(0.3).orbit(2)
$: s("bd*4").bank("accordclean").gain(0.8).orbit(1)
$: s("bd*4").bank("accordclean").gain(0).duck(2).duckdepth(0.12).duckattack(0.1).orbit(9)   // silent sidechain key
master({ monobass: 120 })
```

## Harmony and the chord part

- Write one loop of 2 to 4 chords and repeat it exactly. Human reference tracks hold a chord for about 1.7 bars on average and use 3 or 4 chords in a cue; a new colour chord in every bar was heard as a beginner's writing.
- Allow one harmonic move in the cue: two borrowed chords held 2 bars each before the return (bVI then bVII into a minor vamp), or a walk down to the final chord in the last 4 bars.
- Push about half the changes: the new chord arrives a 16th or an 8th before the bar line and is held over it. Never push into or out of a break.
- Deep house stabs: one rootless minor 9th shape moved in parallel to each root, struck off the kick, with the last stab of the bar already playing the next chord. Keep thirds above C3.
- Disco guitar: three high voices, short strums on the syncopated 16ths, dead strokes on `guitar_chuck` between them, and two takes panned apart, the second about 11 ms late, 5 cents off and strummed the other way.
- Tropical house: piano chords on the "and" of each beat, short, with a soft downbeat chord.
- A pad is optional. If there is one, spread it over about two octaves above a root bass, keep it 2 to 3 dB under the drums and design it (see Sound). Tech house needs none.

```js
setcpm(118 / 4)
const V = lead(['Gm9', 'C9sus4', 'Fmaj9', 'Dm9'], { voices: 3, rootless: true, range: 'c4:f5' })
const comp = note('<' + V.join(' ') + '>').struct("~ ~ x ~ ~ ~ x x ~ ~ x ~ ~ x x ~")
const take = (pan, late, cents, dir) => comp.add(note(cents / 100)).s("guitar_jazz").strum(0.006).strumdir(dir)
  .clip(0.85).release(0.04).veltone(0.4).hpf(330).pan(pan).late(late).swingBy(0.08, 8).orbit(5)
$: take(0.18, 0, 0, "[down up]*8").gain(0.9)
$: take(0.84, 0.0054, 5, "[up down]*8").gain(0.8)                          // the second take
$: s("guitar_chuck").struct("x ~ ~ ~ x ~ ~ ~ x ~ ~ x x ~ ~ ~").n("<0 3 1 4 2 5>*8").hpf(400).gain(0.6).pan("[0.2 0.82]*8").swingBy(0.08, 8).orbit(5)
```

## Hook or riff

- Every genre here except minimal tech house wants a hook. In tech house the bass figure or one stab is the riff and nothing sits on top.
- A hook is a 1- or 2-bar cell that repeats exactly and changes only its ending, on the 4th or 8th bar. Its range stays inside an octave. Its highest note comes once in the cue.
- A riff written as a rhythm part (3 or 4 pitch classes, repeated notes, the same 16th slots every bar) may play in every bar. A lead may not: leads in human reference tracks play in under half the bars.
- Tropical house: the mallet riff is the hook. Do not add a lead over it; a flute may double it in the last section.
- Disco-funk: brass stabs on beat 4 that land on the root, the same for three bars, with a longer answer in the 4th.
- Deep house: a pluck ostinato on the 16ths the kick does not use, with a dotted-8th echo. A second melody belongs to the break alone.

```js
setcpm(120 / 4)
const PICK = [[12, 1, 'e4', 0.8], [13, 1, 'g4', 0.85], [14, 2, 'a4', 1]]             // pickup on beat 4, lands on the root
const ANSWER = [[6, 2, 'c5', 0.85], [9, 1, 'b4', 0.7], [10, 2, 'a4', 0.8], [12, 2, 'g4', 0.85], [14, 2, 'f#4', 0.9]]
const bar = (b, ev) => ev.map(([s, l, n, v]) => [b, s, l, n, v])
$: line([...bar(1, PICK), ...bar(2, PICK), ...bar(3, PICK), ...bar(4, ANSWER)], { bars: 4 })
  .s("brass_stab").clip(0.85).release(0.1).veltone(0.3).hpf(180).gain(0.64).pan(0.56).room(0.16).roomtype("plate").orbit(4)
$: s("bd*4").bank("accordclean").orbit(1)
```

## Sound: patches that worked

- Pad: one soft `jpsaw` per note through `ftype("ota")` with `lpkey(0.5)` and `chorustype("juno1")`, the cutoff moving slowly inside the held notes with `.cont()`. For disco, a string-machine bed: two `sawtooth` copies at unequal detune (3 cents down, 8 cents up), one quieter, each with `drift` and `chorus`, plus `strings_ensemble` on the top two voices from the move on.
- Bass: a sine with `oscphase(0)` so every note has the same punch, and a saw through `ftype("ladder")` with a short envelope scaled by velocity (`lpenvvel`) and a cutoff that follows the keys (`lpkey`), so the octave pops are not duller than the roots.
- Mallets and flute: `modal:marimba` with `hardness(0.2)`, or the `marimba` recordings. For flute use `flute_nv` on notes of one or two 16ths and `flute` on longer ones. A marimba or a flute built from oscillators was heard as fake.
- Keys: `rhodes` needs a credit. Without one use `grand_pedal` on the inner voices, `felt_piano`, or `vibraphone`.
- Space: one short plate or hall (0.6 to 1.2 s) shared by the chord part and the hook, with `roompre(0.02)` and `roomhp(450)`. Drums and bass stay close to dry. Use a delay throw on a phrase's last note in place of constant delay.

```js
setcpm(104 / 4)
const ch = note("<[b3,d4,e4,g4] [a3,b3,e4,f#4] [a3,b3,d4,f#4] [b3,d4,f#4,g4]>")
$: ch.s("jpsaw").detune(0.28).ssmix(0.4).spread(0.8).attack(0.25).decay(1.5).sustain(0.75).release(1.3)
  .ftype("ota").lpf(sine.rangex(900, 2000).slow(8).cont()).res(0.12).lpkey(0.5).hpf(450)
  .chorus(0.6).chorustype("juno1").gain(0.19).orbit(3)                     // pad
const b = note("<c2 d2 b1 e2>").struct("x ~ ~ x ~ ~ x ~ ~ ~ x ~ ~ ~ ~ ~")
$: b.s("sine").oscphase(0).analog(0.3).decay(0.35).sustain(0.7).release(0.06).gain(0.48).orbit(2)
$: b.s("sawtooth").oscphase(0).decay(0.18).sustain(0.35).release(0.05).ftype("ladder").lpf(650).res(0.15)
  .lpenv(2.2).lpdecay(0.09).lpkey(0.6).lpenvvel(0.7).gain(0.28).orbit(2)   // bass mid layer
$: note("~ ~ b4 d5 ~ ~ e5 ~ ~ ~ d5 ~ b4 ~ ~ ~").s("modal:marimba").hardness(0.2).gain(1.1).orbit(5)   // riff
```

## Form for a 30 to 60 s cue

The groove is audible in bar 1. Parts change at 8-bar seams, mostly by entering or leaving whole. The cue ends on a hit, never a fade. A 48 s cue at 120 BPM:

```text
bars  1-4   kick, bass and one chord-part hit a bar; the music buses open a low-pass over these 4 bars
      5-12  the full loop: chord part, hook, second clap layer; a fill on beat 4 of bar 8
     13-16  the one move: kick out (or snare on every beat), strings or pad up, the hook's head alone;
            bar 16 stops on beat 4
     17-23  the loop again with one layer saved for here (strings, an octave-up line, the conga); crash on 17
     24     everything on beat 1, then nothing; the hit rings about 2 s
```

- 30 s: 2 bars of intro, 8 of the loop, 4 of the return with the saved layer, the hit. Drop the move.
- 60 s: play bars 5 to 12 twice, with one part entering at the repeat, before the move.
- The two big moves are the break and the return. Mark each seam with a different device, used once: a fill, an empty beat 4, a `swell` into the downbeat, a crash.
- `arrange` loops after its last section: end it with silent bars.

```js
setcpm(120 / 4)
const groove = stack(s("bd*4").gain(0.8), s("~ cp ~ cp").gain(0.5), s("[~ oh]*4").gain(0.25)).bank("RolandTR909")
const stop = s("bd bd bd ~").bank("RolandTR909")                           // beat 4 empty before the seam
const hit = s("bd ~ ~ ~").bank("RolandTR909")
const bass = note("a1 [~ a2] a1 [~ a2]").s("sawtooth").lpf(500).gain(0.5)
$: arrange([7, groove], [1, stop], [4, silence], [7, groove], [1, hit], [2, silence]).orbit(1)
$: arrange([8, bass], [4, silence], [7, bass], [1, note("a1 ~ ~ ~").s("sawtooth").lpf(500)], [2, silence]).orbit(2)
mix(2, { lpf: arrange([4, saw.rangex(320, 9000).slow(4)], [18, pure(20000)]) })   // the intro opens over 4 bars
```

## What the blind tests said

One listener judged each piece without knowing its origin; "passed" means it was not marked as machine-made.

- Deep house: rated usable (5 of 5) and still marked machine-made. The listener pointed at the pad and choir layer, which used `gm_pad_warm` and `gm_choir_aahs`. A shaker rattle was disliked. An acoustic kit was heard as wrong for the genre even where it sounded more real.
- Minimal tech house: passed. It was led by synths on designed patches, had the three-layer kick and few parts.
- Tropical house: with a marimba and a flute built from oscillators it was rated 3 of 5 and marked machine-made. Recorded and modelled mallets and flute with designed patches raised it. Written again on the structure of a human track, with the riff as a rhythm part and no lead, it was picked over a human track.
- Nu-disco: passed. It had the chicken-scratch guitar with dead strokes in two takes, a 909 with two clap layers, a string-machine pad, strings, the octave bass, and 54 % swing (`swingBy(0.08, 8)`) on hats, guitar, conga and bass.
- Disco-funk: passed. It had the played kit over a clean machine kick, finger bass in octaves, the two-take guitar comp, brass stabs as the hook, and strings.

## Typical mistakes

Read these as limits, not as a list of things to add: a model told what good music contains put all of it everywhere and was heard as less human than before.

- A General MIDI pad or choir under the track. Fix: a designed pad, or no pad.
- An acoustic kit in house, tech house or tropical house. Fix: the machines; the played kit is for disco-funk.
- A 16th shaker or maraca rattle. Fix: accented hats and one conga or rim voice.
- A new chord in every bar, or a new progression in every section. Fix: one loop of 2 to 4 chords and one move.
- Every chord on beat 1 with the kick and the bass. Fix: stabs off the kick, half the changes pushed.
- A bass note on every kick. Fix: off-beat answers or octaves, and a duck under the kick.
- Swing on the hats alone. Fix: one amount on every part with even 16ths, or none.
- Flat hat velocities and a single clap. Fix: an accent map and two clap layers.
- A guitar played like a keyboard, in held block chords. Fix: short strums, dead strokes, two takes.
- A lead in every bar, or a lead over the riff. Fix: the riff carries the cue; a lead rests in at least half the bars.
- A different detail in every bar. Fix: 8 bars of literal repeats, then a whole part enters or leaves.
- The same crash and reverse cymbal at every seam. Fix: a different device at each seam, each used once.
- Off-beat chops, answering stabs and percussion filling every 16th. Fix: fewer parts, each a simple repeating figure.
- Reverb on every part, saturation on every bus, a noise bed. Fix: one short shared reverb; drums and bass dry.
- A fade in or a fade out. Fix: the groove in bar 1 and a hit at the end.
