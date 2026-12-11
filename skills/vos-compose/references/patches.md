# Designed synth patches

A synth part in a piece is a patch: oscillators, a filter with its envelope, movement inside the note, and width.
This page gives the rules the blind tests support and nine patches to start from. Sampled sounds and their
licences are on [sounds.md](sounds.md).

## 1. What the blind tests found

- A part made of one oscillator through one filter was heard as AI-made ("too simple, too cheap").
- Redesigned patches gained one point with the listener on four of four pieces. In the synth-funk example the
  notes, drums and samples stayed as they were and the synths alone changed.
- The engine's analog defaults alone gained nothing. A render already gives every synth voice its own small errors
  in tuning, cutoff, envelope time and level, a slow drift and a free-running phase. Those are worth keeping, and
  they do not replace the design.
- Patches do not rescue a piece with no tune. They are the last point, after the hook, the form and the playing.

**What was tested and what was not.** Every patch here was measured and heard inside a whole piece, never alone.
Patches 1, 3, 4, 5 and 6 carry the values of worked examples in this skill, and those pieces went to the listener.
Patches 2, 7, 8 and 9 were written for this page from the engine's models: they render and were measured, and no
listener has heard them.

## 2. Rules of patch design

1. **Two or three oscillators per voice, at small and unequal detune.** Two equal saws 5 to 9 cents either side
   of the note beat at 3 to 5 Hz, which is the dated sound. Use one main oscillator and quieter ones a few cents
   off, with different offsets on each side (for example -3 and +8).
2. **Mix families.** A saw on one side and a pulse on the other, or a triangle an octave up, reads as an
   instrument. The same wave three times reads as a preset.
3. **A modelled filter that follows the keyboard and the velocity.** Pick `ftype` for the part, set `lpkey` so high
   notes open, and `lpenvvel` so hard notes are brighter. A fixed cutoff over a moving line is the cheap sound.
4. **Movement inside the note.** A filter envelope on short notes; on long notes a slow change of cutoff, pulse
   width or drift. A static stack of partials is an organ.
5. **No constant vibrato on a pad**: it reads as out of tune. A lead gets vibrato that starts late (`vibdelay`)
   and grows (`vibrise`).
6. **Basses: mono, phase reset, legato.** `oscphase(0)` makes every attack the same, `mono` stops notes piling
   up, and notes that touch slide over `glide`.
7. **Chorus modelled on a specific unit** (`chorustype`) on pads and soft leads. None on basses.
8. **Drive sparingly.** A driven filter adds 3 to 5 dB to a part. Level the part again after changing `drive`
   or `res`.
9. **Width from copies, not from a bigger room.** The main oscillator near the middle, quiet copies a few cents
   off panned wide, a short room behind.
10. **Keep the top closed.** A steep low-pass on sustained parts; let short events (hats, picks, stabs) carry the
    brightness. No noise layer under a pad.
11. **Check the tuning after every sound change.** Detuned layers pull the heard pitch toward the louder side.
12. **In a chord part, voice it.** The top note 3 to 6 dB above the rest, and a few chords held long rather than
    block chords at equal velocity.

## 3. The parts of a patch

| part | controls | what to know |
|---|---|---|
| oscillators | `s("sawtooth")`, `s("square")`, `s("triangle")`, `s("sine")`, `s("pulse")` | `pw` is the pulse width, `pwm` and `pwmrate` move it |
| | `subosc`, `suboct` | a sub oscillator one or two octaves under the main one; `subosc` is its level |
| | `vcodrift`, `drift`, `driftrate` | slow pitch wander in cents, per voice |
| | `s("jpsaw")`, `s("supersaw")` | seven-saw stacks: `detune`, `ssmix`, `spread`; `unison` on the second |
| filter | `ftype('ladder')` | 24 dB transistor ladder: loses bass as `res` rises, `rescomp` gives it back |
| | `ftype('ota')` | 24 dB cascade of the Juno-60 kind: clean, a round resonance |
| | `ftype('diode')` | diode ladder of the TB-303 kind: the squelch, takes high `res` |
| | `ftype('svf')` | 12 dB state-variable: more top gets through; `fmorph` moves it toward a notch and a high-pass |
| | `ftype('skf')` | 12 dB Sallen-Key: no bass loss, and its resonance clips |
| | `lpf`, `res`, `drive` | `res` runs 0 to 1.5 and 1 is where the filter starts to sing; `drive` runs 0 to 1 |
| filter envelope | `lpenv`, `lpattack`, `lpdecay`, `lpsustain` | `lpenv` is the depth in octaves above `lpf` |
| tracking | `lpkey`, `lpenvvel`, `veltone` | 0 to 1: cutoff follows pitch; envelope depth follows velocity; soft notes darker |
| movement | `vib`, `vibmod`, `vibdelay`, `vibrise` | rate in Hz, depth in semitones, seconds before it starts, seconds to full depth |
| voice | `mono`, `glide`, `oscphase` | layers that share a sound name and a bus need different `mono` numbers |
| chorus | `chorus`, `chorustype('juno1')`, `chorustype('juno2')` | the slow and the fast mode of the Juno-60 chorus |
| models | `modal:vibraphone`, `pluck:steel` and their kin | `hardness`, `strike`, `ring`, `stiff` |

## 4. The patches

Each block is a whole piece that plays a few notes of one patch. Render it alone, then move the helper into the
piece. "Start with" names the values to change before any other.

### 1. Ladder mono bass

For funk, disco and synth-pop bass lines. A saw carries the tone, a square 9 cents sharp is kept above 200 Hz so
the low end stays one clean pitch, and a sine is the sub. Values from
[synth-funk-hook.js](examples/synth-funk-hook.js).

```js
setcpm(112 / 4)
const riff = note("a1 ~ a1 a2 c2 a1 ~ g1").velocity("1 ~ 0.45 0.85 0.9 0.6 ~ 0.5")
const ladder = (p) => p.oscphase(0).attack(0.003).release(0.04).clip(0.92).ftype('ladder').lpf(700).res(0.45).rescomp(0.4)
  .drive(0.3).lpenv(2.6).lpdecay(0.11).lpsustain(0.15).lpkey(0.33).lpenvvel(0.75).veltone(0.5).orbit(2)
$: ladder(riff.s("sawtooth").mono(1)).decay(0.18).sustain(0.55).hpf(45).gain(0.24)
$: ladder(riff.s("square").mono(2).add(note(0.09))).decay(0.2).sustain(0.5).hpf(200).gain(0.06)
$: riff.s("sine").oscphase(0).mono(3).attack(0.004).decay(0.3).sustain(0.75).release(0.05).clip(0.92).lpf(180).gain(0.34).orbit(2)
mix(2, { monobass: 150 })
```

Start with: `lpf` (500 dark to 1100 bright), `lpenv` with `lpdecay` (the pluck of each note), `drive` (0.2 clean
to 0.5 growl; level again after).

### 2. Acid bass

For acid and techno lines. One saw through the diode model with high resonance; the accent is the velocity opening
the envelope, and a note whose `clip` is over 1 overlaps the next and slides. Not heard by the listener.

```js
setcpm(126 / 4)
const acid = note("a1 a1 a2 a1 c2 a1 e2 g1").velocity("1 0.5 0.8 0.5 1 0.55 0.7 0.9")
$: acid.s("sawtooth").oscphase(0).mono(1).glide(0.05).clip("0.55 0.55 1.05 0.55")
  .attack(0.002).decay(0.2).sustain(0.4).release(0.03)
  .ftype('diode').lpf(380).res(0.8).drive(0.25).lpenv(3).lpdecay(0.16).lpsustain(0.05).lpkey(0.3).lpenvvel(0.85)
  .hpf(40).gain(0.4).orbit(2)
mix(2, { monobass: 150 })
```

Start with: `res` (0.6 round to 0.95 whistling), `lpf` (250 to 900, or a slow ramp over a section), `lpdecay`
(0.1 tight to 0.3 open). `s("square")` gives the hollow version.

### 3. String-machine pad

For disco, synth-pop and house chords. Two saws at unequal offsets (-3 and +8 cents) on opposite sides, each with
its own drift rate, a chorus, and a cutoff that moves over 16 bars. Values from [nu-disco.js](examples/nu-disco.js).

```js
setcpm(118 / 4)
const chords = note("<[d3,f3,a3,c4] [g3,b3,d4,f4]>").clip(1)
const strings = (cents, pan, level, rate) => chords.add(note(cents / 100)).s("sawtooth")
  .attack(0.09).decay(0.9).sustain(0.7).release(0.6)
  .lpf(sine.range(1300, 2100).slow(16).cont()).lpenv(0.9).lpdecay(0.5).hpf(230)
  .drift(5).driftrate(rate).chorus(0.45).chorusrate(0.4).pan(pan).gain(0.27 * level)
  .room(0.6).roomsize(1.2).roomhp(450).roompre(0.02).orbit(3)
$: strings(-3, 0.1, 1, 0.21)
$: strings(8, 0.9, 0.85, 0.33)
```

Start with: the `lpf` range (the pad's place under the lead), the two offsets (keep them unequal and under 10
cents), `attack` (0.05 for stabs of strings, 0.3 for a slow bed).

A warmer pad of the Juno-60 kind is in [chillwave-one-cell.js](examples/chillwave-one-cell.js): one side a saw with
`subosc(0.9)`, the other a pulse with `pw(0.4)`, `pwm(0.25)` and `pwmrate(0.37)`, both through `ftype('ota')` at
`lpf(1300)` with a slow envelope (`lpattack(0.5)`), `chorus(1)` and `chorustype('juno1')`.

### 4. Brass and poly stab

For funk and synth-pop chord hits. A saw on the left, a pulse 7 cents sharp on the right, a triangle an octave up
in the middle, through a 12 dB filter whose envelope follows velocity. The bus chorus makes the three one
instrument. Values from [synth-funk-hook.js](examples/synth-funk-hook.js).

```js
setcpm(112 / 4)
const hits = note("[b3,c4,e4,g4] ~ ~ [b3,c4,e4,g4] ~ [a3,c4,e4,f#4] ~ ~").velocity("0.85 ~ ~ 0.6 ~ 0.8 ~ ~")
const stab = (p) => p.attack(0.004).decay(0.2).sustain(0.28).release(0.08).clip(0.8).strum(0.004)
  .ftype('svf').lpf(3100).res(0.25).drive(0.15).lpenv(1.3).lpdecay(0.12).lpsustain(0.2).lpkey(0.5).lpenvvel(0.8)
  .hpf(260).veltone(0.4).room(0.07).roomsize(1.1).roompre(0.02).roomhp(400).orbit(3)
$: stab(hits.s("sawtooth")).gain(0.34).pan(0.15)
$: stab(hits.s("pulse").pw(0.42).add(note(0.07))).gain(0.21).pan(0.86)
$: stab(hits.s("triangle").add(note(12))).lpf(3500).gain(0.16)
mix(3, { chorus: 0.35, chorusrate: 0.5, chorusdepth: 2.5, width: 1.7, hpf: 240, peak: 340, peakdb: -5, peakq: 0.9 })
```

Start with: `lpf` and `lpenv` together (1800 with 2 is a soft brass swell, 3100 with 1.3 a bright stab), `attack`
(0.03 to 0.06 makes it brass), `clip` (the length of the hit).

### 5. Mono lead

For a sung synth line. Two saws 6 cents apart at unequal level, one ladder filter each, a 35 ms glide between
touching notes, vibrato that starts after 0.22 s, and oscillator drift. Values from
[synth-funk-hook.js](examples/synth-funk-hook.js).

```js
setcpm(112 / 4)
const tune = note("~ a4 c5 e5 _ _ d5 c5 _ ~ a4 _ g4 a4 _ ~").velocity("~ 0.8 0.7 0.95 _ _ 0.7 0.8 _ ~ 0.85 _ 0.6 0.8 _ ~")
const lead = (p) => p.attack(0.004).decay(0.3).sustain(0.65).release(0.08).clip(1.02).glide(0.035)
  .ftype('ladder').lpf(1700).res(0.3).rescomp(0.5).drive(0.35).lpenv(1.6).lpdecay(0.2).lpsustain(0.35).lpkey(0.6).lpenvvel(0.7)
  .hpf(250).veltone(0.4).vcodrift(1.5).vib(5.5).vibmod(0.14).vibdelay(0.22).vibrise(0.2).orbit(4)
$: lead(tune.s("sawtooth").mono(1)).gain(0.28)
$: lead(tune.s("sawtooth").mono(2).add(note(0.06))).gain(0.165)
mix(4, { hpf: 280, peak: 400, peakdb: -3, peakq: 1 })
```

Start with: `glide` (0.02 to 0.08; with `clip` under 1 the notes no longer touch and nothing slides), `vibdelay`
(longer than the short notes, so they stay straight), `lpf` (1200 round to 2600 cutting).

### 6. Soft pulse lead

For slow, hazy tunes. A pulse whose width moves, a louder triangle for the body, a quiet sine an octave up, a slow
attack, the fast chorus mode and a filtered echo. Values from
[chillwave-one-cell.js](examples/chillwave-one-cell.js).

```js
setcpm(92 / 4)
const tune = note("~ e5 g5 e5 _ _ d5 _ ~ b4 d5 _ _ ~ ~ ~")
const soft = (p) => stack(
  p.s("pulse").pw(0.36).pwm(0.12).pwmrate(0.6).vcodrift(1.5)
    .ftype('ladder').lpf(2200).res(0.15).lpenv(0.8).lpdecay(0.3).lpsustain(0.5).lpkey(0.5).gain(0.17),
  p.s("triangle").vcodrift(1.5).gain(0.33),
  p.s("sine").add(note(12)).gain(0.05),
).attack(0.02).decay(0.4).sustain(0.8).release(0.25).clip(1.02).glide(0.05)
  .vib(5).vibmod(0.14).vibdelay(0.3).vibrise(0.3).chorus(0.6).chorustype('juno2')
  .delay(0.1).delaytime(0.489).delayfeedback(0.35).delaylp(2400).delayhp(500).pingpong(1)
  .room(0.18).roomsize(2).roomhp(500).roompre(0.03).orbit(6)
$: soft(tune)
```

Start with: the pulse-to-triangle balance (more pulse is reedier), `pwm` (0.05 still to 0.25 wide), `delaytime`
(0.489 is three sixteenths at 92 BPM; work it out again for the piece's tempo).

### 7. Supersaw stack, used sparingly

For one lift in a dance piece: a chorus or a drop, not a bed under everything. `s("jpsaw")` is a seven-saw
oscillator of the JP-8000 kind: `detune` and `ssmix` are its two knobs, 0 to 1. The cutoff opens across each bar.
Not heard by the listener.

```js
setcpm(124 / 4)
$: note("<[a3,c4,e4,g4] ~ [f3,a3,c4,e4] ~>").s("jpsaw").detune(0.3).ssmix(0.45).spread(0.7)
  .attack(0.03).decay(0.8).sustain(0.6).release(0.4).clip(1)
  .ftype('ota').lpf(saw.rangex(700, 4500).cont()).res(0.15).lpkey(0.4).hpf(200)
  .gain(0.3).room(0.25).roomsize(1.2).roompre(0.02).roomhp(400).orbit(3)
```

Start with: `detune` (0.2 tight to 0.45 wide; past that the pitch blurs), `ssmix` (how loud the six side saws
are), the top of the `lpf` range. Seven saws already fill the band: one stack per piece, high-passed, with nothing
else sustained beside it.

### 8. Designed electric piano

A CC0 stand-in for the credited `rhodes`. A sine modulated by a sine at the same pitch, with the modulation falling
away after the attack, gives the bark of a hard note that mellows; a second layer at 14 times the pitch, 60 ms
long, is the tine. The slow `autopan` on the bus is the stereo tremolo. Not heard by the listener.

```js
setcpm(90 / 4)
const comp = note("<[e3,g3,b3,d4] [a3,c4,e4,g4]>").struct("x@3 x@3 x@2").velocity("0.85 0.55 0.7")
const keys = (p) => p.attack(0.003).release(0.35).clip(1).strum(0.012).veltone(0.5).hpf(140)
  .room(0.14).roomtype('plate').roomsize(1).roompre(0.015).roomhp(400).orbit(3)
$: keys(comp.s("sine").fmi(1.4).fmh(1).fmdecay(0.5).fmsustain(0.12)).decay(1.6).sustain(0.25).gain(0.3)
$: keys(comp.s("sine").fmi(0.6).fmh(14).fmdecay(0.06)).decay(0.12).sustain(0).gain(0.08)
mix(3, { autopan: 1.2, autopandepth: 0.35, width: 1.3, peak: 300, peakdb: -3, peakq: 0.8 })
```

Start with: `fmi` on the body (0.8 mellow to 2.2 barking), the tine layer's `gain` (0.04 to 0.12), `autopandepth`
(0 for a dry stage piano). For a part that must read as a played instrument, `felt_piano` and `vibraphone` are
the tested choices: sampled players passed, and this patch has no verdict.

### 9. Pluck

For arpeggios and picked figures. `pluck:steel` is a string model: every note decays by its own pitch and
velocity. Two takes, the second 5 cents sharp and about 11 ms late on the other side. The models are `pluck:nylon`,
`pluck:steel`, `pluck:harp`, `pluck:koto` and `pluck:synth`. Not heard by the listener.

```js
setcpm(100 / 4)
const arp = note("e4 b4 g4 d5 b4 g4 e5 b4").velocity("0.9 0.6 0.7 0.8 0.55 0.65 0.85 0.6")
const pick = (p) => p.s("pluck:steel").hardness(0.6).ring(0.7).hpf(180)
  .room(0.2).roomsize(1).roompre(0.02).roomhp(450).orbit(5)
$: pick(arp).gain(2).pan(0.25)
$: pick(arp.add(note(0.05))).late(0.0046).gain(1.5).pan(0.8)
```

Start with: `hardness` (0.3 flesh of the finger to 0.8 a pick), `ring` (0.4 damped to 1.5 ringing), the model
name. The pluck models are 12 dB or more quieter than an oscillator at equal `gain`: a `gain` of 1.5 to 2.5 is
normal here.

## 5. After changing a patch

1. Render the part alone and read its loudness. A filter change moves a part by several dB.
2. Check the pitch: play the part against a sine on the same notes and listen for beating on long notes.
3. Check the part in its register. With `lpkey` at 0 the cutoff stays put and the patch dulls as the line climbs.
4. Check it in mono. Layers a few cents apart on opposite sides must not hollow out when summed.
5. Then hear it in the piece. A patch that is good alone can still crowd the tune: the lead stays 3 to 6 dB
   above the chord layer.

## 6. Limits

- No patch here has a verdict of its own. The gain of one point belongs to whole pieces whose patches were
  redesigned together.
- The synth-funk patches with every note rewritten into a busier arrangement scored 2 of 5, under the piece they
  came from. Patches add to a clear arrangement and do not carry a crowded one.
- The engine has no patch store. A patch is a helper function in the piece's own code, as in the blocks above.
- The measurements on this page catch a silent, clipped or mistuned part. They cannot say that a patch sounds good.
