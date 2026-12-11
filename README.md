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

Status: early. The engine is being brought over from the research it was
built in. Nothing is published to npm yet and the interfaces will move.

## What is here

| Folder | What |
| --- | --- |
| `packages/music/src/pattern` | the notation: code to events, pure |
| `packages/music/src/voice` | the audio engine: events to audio, in any `OfflineAudioContext` |
| `packages/music/src/master` | loudness, limiter, WAV |
| `packages/music/src/sounds` | which file a sound name plays |
| `packages/music/src/node` | rendering from Node through a headless browser |
| `packages/music/src/checks` | checks of a piece's notes and of its arrangement, read from its events |
| `packages/music/sounds` | the sound manifests, with a source and a licence per sound |

## Render a piece

```bash
pnpm install
VOS_MUSIC_SOUNDS=/path/to/sounds pnpm --filter @vosjs/music render piece.js 48 out.wav
```

### Stems and clarity

`--stems groups` also writes the piece as stems, to `out.wav.stems/`: drums,
bass and other (or `parts`: one per `$:` statement, `orbits`: one per bus). A
stem is the whole piece played with only its own events heard, taken before
the limiter, so the stems add up to the mix as it stood there; a stem still
ducks and compresses as it does in the mix. `stems.json` beside them says
what each holds and which sound files are heard in it.

```bash
VOS_MUSIC_SOUNDS=/path/to/sounds pnpm --filter @vosjs/music render piece.js 48 out.wav --stems groups
VOS_MUSIC_SOUNDS=/path/to/sounds pnpm --filter @vosjs/music clarity-check piece.js 48 --genre upbeat
```

`clarity-check` renders the piece with its stems and measures how clear the
mix is (how wet, how thick in the low mids, how crisp the drums, how clean
between the hits, how wide), then its loudness and true peak. It is advice:
it never stops a render.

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

- `--set cc0`: only CC0 sounds, so the result can be released as CC0.
- `--set cc-by`: adds the engine's sounds that need a credit, and lists them.

A held render stops, naming the sound, at anything outside the set, a pack
from outside included.

The sound files are not in git. Hosting them is on the way.

A piece's code is JavaScript and `evaluate` runs it. Render only code you
would run yourself.

## Clean room

This engine was written without reading the source of any copyleft music
program, and contributions are held to the same rule. See
[CLEANROOM.md](CLEANROOM.md).

It is not affiliated with Strudel or TidalCycles. The notation follows the
Tidal tradition, created by Alex McLean and the TidalCycles community.

## Licence

The code is MIT. Each sound has its own licence, named in the manifests.
