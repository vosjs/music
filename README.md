# vos music

Music written as code, for [vos](https://github.com/vosjs/vos).

A piece is a small JavaScript file in a Tidal-style notation. `@vosjs/music`
evaluates it to a list of events and plays that list offline through Web
Audio into a finished master. It is written for a coding agent to write and a
person to direct: the piece is text, so a change is a diff.

```js
setcpm(120 / 4)

$: s("bd*4").bank("RolandTR909").gain(0.9)
$: note("<c2 c2 eb2 f2>").s("sawtooth").lpf(600).release(0.2)
$: chord("<Cm7 Fm7>").voicing().s("triangle").room(0.3)
```

```bash
npm i @vosjs/music playwright
npx vos-music sounds fetch ~/vos-music-sounds    # once, about 2.6 GB
export VOS_MUSIC_SOUNDS=~/vos-music-sounds
npx vos-music render piece.js 48 out.wav         # 48 seconds, as a mastered WAV
```

Status: early. The package is on npm from 0.1.0, and its interfaces will
still move: before 1.0 a minor release may change one, and the
[release notes](https://github.com/vosjs/music/releases) say which.

## What is here

| Folder | What |
| --- | --- |
| `packages/music/src/pattern` | the notation: code to events, pure |
| `packages/music/src/voice` | the audio engine: events to audio, in any `OfflineAudioContext` |
| `packages/music/src/master` | loudness, limiter, WAV |
| `packages/music/src/sounds` | which file a sound name plays |
| `packages/music/src/node` | rendering from Node through a headless browser |
| `packages/music/src/checks` | checks of a piece's notes and of its arrangement, read from its events |
| `packages/music/src/cli` | the `vos-music` command |
| `packages/music/sounds` | the sound manifests, with a source and a licence per sound |
| `apps/studio` | the music studio: a local page that renders a folder of pieces and shows, plays and compares the takes |

## Render a piece

Install the package beside [Playwright](https://playwright.dev), which drives
the browser a render runs in:

```bash
npm i @vosjs/music playwright
npx playwright install chromium
```

The sound files are in neither git nor the package. Download them once (about
2.6 GB), then point `VOS_MUSIC_SOUNDS` at the folder:

```bash
npx vos-music sounds fetch ~/vos-music-sounds
export VOS_MUSIC_SOUNDS=~/vos-music-sounds
npx vos-music render piece.js 48 out.wav
```

`render` takes the piece, a length in seconds and where to write the WAV. It
renders in the Chromium build that `npx playwright install chromium`
downloads, which is the same on every machine, and in the installed Google
Chrome where that build is missing. `--pinned` (or
`VOS_MUSIC_BROWSER=chromium`) holds it to that build, and
`VOS_MUSIC_BROWSER=chrome` asks for Chrome.

| Command | What |
| --- | --- |
| `vos-music render <piece.js> <seconds> <out.wav>` | the piece as a mastered 24-bit WAV, with what made it and what it is written beside it |
| `vos-music check <piece.js> <seconds>` | everything that can be measured about a piece without ears, in one report |
| `vos-music levels <out.wav>` | the level of a render over time as rows of text: the mix and each of its stems |
| `vos-music sounds fetch <dir>`, `sounds verify` | download the sound files, or check an address that serves them |
| `vos-music tempo <cues> --bpm <low>-<high>` | the tempos at which moments in seconds fall on bar lines |
| `vos-music notes-check <piece.js> <seconds>` | the notes of a piece, checked from its events |
| `vos-music arrangement-check <piece.js> <seconds>` | the arrangement of a piece beside its targets |
| `vos-music clarity-check <piece.js> <seconds>` | how clear the mix is, measured from a render with its stems |
| `vos-music match <recording> <out.js> --notes "<notes>"` | the nearest patch the engine can play to a recorded sound, as code |

`npx vos-music --help` lists them, and `npx vos-music <command> --help` says
what one takes.

### From code

```js
import { readFileSync, writeFileSync } from 'node:fs'
import { encodeWav24 } from '@vosjs/music'
import { renderPiece } from '@vosjs/music/node'

const piece = readFileSync('piece.js', 'utf8')
const { audio, sampleRate, master } = await renderPiece(piece, { seconds: 48 })
writeFileSync('out.wav', encodeWav24(audio, sampleRate))
console.log(`${master.lufs.toFixed(1)} LUFS, peak ${master.truePeak.toFixed(1)} dBTP`)
```

`@vosjs/music` is the notation (`evaluate`), the tempo fit (`fitTempo`) and
the end of the master chain, with no browser; `@vosjs/music/node` renders
through Playwright; `@vosjs/music/checks` reads a piece (`pieceFacts`, and the
checks behind `vos-music check`); `@vosjs/music/cli` is the command line, for
another one to host; `@vosjs/music/live` is a piece in a page (below), and
`@vosjs/music/view` the rows and lanes it is drawn from.

#### Instruments by name

A synth sound that holds up in a mix is several layers, an effect chain and a room. Eight are ready to play:

```js
setcpm(116 / 4)
const chords = note("<[c4,e4,b4] [a3,c4,g4]>")
$: instrument('glass-keys', chords, { orbit: 5 })
$: instrument('round-bass', note("a1 ~ a1 e2"), { orbit: 2 })
mix(5, { gain: 0.7, hshelfdb: 0 })                // any setting of its bus can be changed
```

`round-bass`, `warm-strings`, `glass-keys`, `chord-stab`, `brass-stab`, `wide-pad`, `pluck` and `lead` each play at about -21 LUFS alone, on a bus of
their own (`orbit`), and share one plate and one hall; `space` (1 as made, 0 dry) is how much of the reverb and echo they
use. All their recordings are CC0. Each was picked in a blind test over the patch the composing guide had for the same job.

### In a page

`@vosjs/music/live` reads, plays and builds a piece in a browser, with no
server and no Playwright. The sound files are fetched from the published set
as they are needed.

```js
import { planLive, playLive } from '@vosjs/music/live'

const plan = planLive(code) // its length, its rows, a lane of notes or hits a row
plan.view.layout // the sections the piece names with sections('intro 16 | drop 32'), where it names any
const player = await playLive(plan) // from a press: a browser starts sound only then

player.hear([0]) // one row alone; null gives the whole piece back
player.setLevels({ 0: 0.5 }) // a level a row, heard as it is set; null gives every row its own back
await player.swap(planLive(changed)) // a changed piece, taken over on the next stretch
await player.swap(planLive(changed), { cut: [0] }) // and row 0 heard changed there, not at its next note
await player.swap(planLive(code, { recast: [{ seat: 'bass', bar: 6, who: ['turn'] }] })) // one bar of a cast() seat given to another member, the code unchanged
await player.pause()
```

`playLive` runs the engine's own pass in a running `AudioContext`, building
its voices a stretch ahead of the clock, so a piece sounds a moment after it
is planned. `play(from, loop)` moves it or sends a stretch round, and
`{ paused: true }` fetches the sounds and waits. The supersaw's notes are
played by a compiled voice there (WebAssembly, in an audio worklet), which is
what lets a full piece keep up; `compiled: false` plays every note the way a
render does.

`buildLive(plan, { onChunk })` renders the piece in the page instead: the
whole mix and every row alone from one pass, handed over stretch by stretch.
The mix is the audio `vos-music render` gives before the end of the master
chain.
`{ rows: false }` builds the mix alone, about twice as quick on a piece of many
rows: its stretches come once the render is done, and `onProgress` says how
far it has got meanwhile.

A live player holds the sound under the piece's ceiling with the limiter a
file gets, 3 ms late, so a loud piece does not clip. It cannot give the piece
the loudness of its file, which is found from the whole of it: a player plays
at the level the piece is written at. Where the piece has been built once,
`player.setTrim(db)` (or `{ trim: db }`) with the `trimDb` that
`finishMaster` answers (`@vosjs/music/master`) plays it at that file's level. `{ limit: false }` leaves the limiter out. `planLive` runs the piece's code, as a render
does: plan only code you would run yourself, or plan it in a worker or a
sandboxed frame.

### In this repository

A checkout runs the same commands from source, as
`pnpm --filter @vosjs/music <command>`:

```bash
pnpm install
pnpm --filter @vosjs/music sounds fetch ~/vos-music-sounds
export VOS_MUSIC_SOUNDS=~/vos-music-sounds
pnpm --filter @vosjs/music render piece.js 48 out.wav
```

### The sounds

Every sound file the engine names is listed in
`packages/music/sounds/files.json` with its SHA-256 and size, and published at
`https://sounds.vos.so/sounds/<set version>/<path>`. A published file never
changes: a changed sound is a new set version at its own address.

- `sounds fetch <dir>` downloads the set and keeps a file only when it matches
  its hash. A run that stops resumes.
- A request the host refuses (429), fails (5xx) or drops is asked again after
  a wait that grows from 2 seconds. After six tries the file is named and the
  run exits 1; run it again and it goes on from there.
- `sounds verify` downloads every file and compares it with the list, keeping
  nothing. `--base <address>` checks a mirror the same way.
- `--only <prefix>` narrows either to a folder (`drums/`).

The sounds are CC0, the Unlicense (one steel pan) or CC BY. `LICENSES.md` and `CREDITS.md`, fetched with them
and kept in `packages/music/sounds/` (they come with the package too), say
where each came from and which need a credit; the manifests carry the same
licence per sound, and a render writes down what it played.

### What a render writes

Beside `out.wav` a render writes three files. `out.wav.provenance.json` is
what made it: the engine and browser build, a hash of the code, and every
sound file heard with its licence. `out.wav.facts.json` is what the piece is,
read from its own events and so exact: its tempo, the length of a bar and a
beat in seconds (bar lines are whole multiples of the bar, from zero), the
bars that sound, the bar lines at which a part comes in or goes out, and how
it ends. `out.wav.events.json` is every note and hit as data, for drawing the
piece: its layers from the drums to the lead, and each event as `[start,
length, layer, pitch, level]`, the times in seconds and the pitch a MIDI
number (null on drums and effects).

A render comes out the same to the bit every time it is made from the same
code, sounds and browser build. `--determinism` makes sure of it: the piece
is rendered a second time in a browser of its own, and when the two differ
by more than -120 dBFS anywhere nothing is written and the command exits 3.

A render also says when something plays, but probably not as it was meant,
on a line that starts `advice:`. A reverse swell is measured as it is made,
and one that does not rise is named by where it lands. A bus clipper driven
by `clipdb` with no `clipceil` is named too, since its ceiling is then full
scale and a quieter bus is only made louder. Advice never changes the audio
or the exit code.

### Music for a film

A piece keeps one tempo and starts at zero, so its tempo decides where every
bar line falls. When the music has moments to meet (a cut, the second the
product appears), `tempo` answers the tempos that put them on bar lines:

```bash
npx vos-music tempo 31:payoff!,12.5:cut --bpm 100-124
```

```
123.87 bpm (setcpm(123.87 / 4); a bar is 1.938 s), fit 0.67
  payoff (main) at 31.00 s: a bar line, after a whole number of 8-bar blocks (the downbeat of bar 17, +0 ms)
  cut at 12.50 s: no line (nearest beat: bar 7, beat 3, -94 ms)
```

A cue is seconds from the start, with a name after a colon; the one that ends
in `!` matters most. Every tempo offered puts at least one cue exactly on a
bar line. A line after 8, 16 or 24 bars is worth most (an arrangement turns
there), then 4, then 2, then any bar line, then a beat. From code it is
`fitTempo`.

### Stems and clarity

`--stems groups` also writes the piece as stems, to `out.wav.stems/`: drums,
bass and other (or `parts`: one per `$:` statement, `orbits`: one per bus). A
stem is the whole piece played with only its own events heard, taken before
the limiter, so the stems add up to the mix as it stood there; a stem still
ducks and compresses as it does in the mix. `stems.json` beside them says
what each holds and which sound files are heard in it.

A stem is one more render of the whole piece, and the renders run side by
side: as many at once as the machine has cores for (its cores less two, at
least 4 and at most 16). `--jobs <n>` sets the number. It changes how long
the stems take and nothing in them.

```bash
npx vos-music render piece.js 48 out.wav --stems groups
npx vos-music clarity-check piece.js 48 --genre upbeat
```

`clarity-check` renders the piece with its stems and measures how clear the
mix is (how wet, how thick in the low mids, how crisp the drums, how clean
between the hits, how wide), then its loudness and true peak. It is advice:
it never stops a render.

### Level over time

`levels` reads a render that is already on disk, with its stems when it has
them, and prints the level of each over time: one row a track, one character
a stretch of time, every row on one scale. It renders nothing and answers at
once.

```bash
npx vos-music render piece.js 29 out.wav --stems orbits
npx vos-music levels out.wav --from 9 --to 12.5 --marks 11.2
```

```text
        bar                                             |5
      drums                                             ██▅▄▄▂▁
       bass                                             ▆▆▆▆▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇▇
        pad ▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▅▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▅▅▅▅▅▅▄▄▅▅▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆▆
         fx                 ▁▂▃▃▃▃▃▄▄▄▄▅▅▅▅▅▅▆▆▆▆▇▇▇▇▇▇▇▆
```

It is a picture for a reader that cannot hear, such as a coding agent: when
each part sounds, how loud it is beside the others, and the shape of a moment
(here, a swell that rises into bar 5). The ruler numbers the bars from the
render's facts, `--marks` puts a `|` at a moment in seconds, a shorter stretch
is drawn finer, and `--json` gives every column in dBFS. It shows level and
nothing else: not pitch, not tone, and not whether the piece sounds good.

### A patch from a recording

```bash
npx vos-music match pad.wav pad.js --notes "c3 eb3 g3" --check pad-higher.wav --check-notes "f3 ab3 c4" --compare both.wav
```

`match` takes a recording of one sound and the notes in it, renders patches by the hundred, and writes the one
that measures nearest as a piece that plays the same notes: a synth voice, FM, or a wavetable read out of the
recording. It says how far off the patch is, on `--check` notes the search never heard where you hand it some,
and exits 1 when it finds nothing near. A search that ends on nothing close starts again by itself, up to three searches in all;
after that `--effort thorough` looks longer and another `--seed` starts elsewhere. It suits pads, stabs, keys and plucks. It does not suit a mix, a
drum, a voice, or a sound whose overtones are not multiples of its note. It measures and does not hear, so listen
to `--compare` (the recording, then the match, at one level) before you keep a patch. A match takes from two to ten
minutes, longer for a run of chords or a sound it has to start again on (`--effort quick`, about one), and needs no sound files. `matchSound` from `@vosjs/music/match` does the
same from code.

Match sounds you may copy: the patch is code the engine wrote, and what the recording is stays its maker's.

### Sounds and their licences

The engine plays whatever a piece names. Its own sounds each carry a licence
(most are CC0; an electric piano, a grand piano and the voices need a credit),
and a piece can load sounds from anywhere else:

```js
samples('github:user/repo')                       // a repository that publishes a strudel.json
samples('./my-pack')                              // a directory beside the piece
samples({ thud: 'thud.wav' }, 'https://example.com/sounds/')
```

What a sound from outside may be used for is yours to know: buy it, license
it, record it. The engine does not ask. It keeps its own names (a pack adds
names, it does not replace a sound), and it writes down what it played:
beside the audio, `out.wav.provenance.json` holds the engine version, the
browser build, the hash of the code, and every sound file played with its
hash, its licence and its credit or the pack it came from.

When you need a guarantee, hold the render to a sound set with `--set`:

- `--set cc0`: only sounds dedicated to the public domain (CC0, or the Unlicense,
  which asks for as little), so the result can be released as CC0.
- `--set cc-by`: adds the engine's sounds that need a credit, and lists them.

A held render stops, naming the sound, at anything outside the set, a pack
from outside included.

A piece's code is JavaScript and `evaluate` runs it. Render only code you
would run yourself.

## The studio

The music studio is a room for directing what an agent writes. It opens a
folder on your machine, renders every save of a piece into a take, and shows
each take as a map of its parts and bars beside its code, with the checks
and the sounds it played. Solo a part, loop some bars, compare two takes at
the same place, blind if you like.

```bash
pnpm --filter @vosjs/music-studio studio <folder>
```

It is local: no account, no server but the one on your loopback address, and
nothing made anywhere else. See [apps/studio](apps/studio/README.md).

## Clean room

This engine was written without reading the source of any copyleft music
program, and contributions are held to the same rule. See
[CLEANROOM.md](CLEANROOM.md).

It is not affiliated with Strudel or TidalCycles. The notation follows the
Tidal tradition, created by Alex McLean and the TidalCycles community.

## Licence

The code is MIT. Each sound has its own licence, named in the manifests.
