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
| `apps/studio` | the music studio: a local page that renders a folder of pieces and shows, plays and compares the takes |

## Render a piece

The sound files are not in git. Download them once (about 1.1 GB), then point
`VOS_MUSIC_SOUNDS` at the folder:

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
- `sounds verify` downloads every file and compares it with the list, keeping
  nothing. `--base <address>` checks a mirror the same way.
- `--only <prefix>` narrows either to a folder (`drums/`).

The sounds are CC0 or CC BY. `LICENSES.md` and `CREDITS.md`, fetched with them
and kept in `packages/music/sounds/`, say where each came from and which need a credit; the manifests carry the
same licence per sound, and a render writes down what it played.

### Stems and clarity

`--stems groups` also writes the piece as stems, to `out.wav.stems/`: drums,
bass and other (or `parts`: one per `$:` statement, `orbits`: one per bus). A
stem is the whole piece played with only its own events heard, taken before
the limiter, so the stems add up to the mix as it stood there; a stem still
ducks and compresses as it does in the mix. `stems.json` beside them says
what each holds and which sound files are heard in it.

```bash
pnpm --filter @vosjs/music render piece.js 48 out.wav --stems groups
pnpm --filter @vosjs/music clarity-check piece.js 48 --genre upbeat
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
