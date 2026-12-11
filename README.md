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
| `packages/music/sounds` | the sound manifests, with a source and a licence per sound |

## Render a piece

```bash
pnpm install
VOS_MUSIC_SOUNDS=/path/to/sounds pnpm --filter @vosjs/music render piece.js 48 out.wav --set cc0
```

`--set` says which sounds may play, and it is always stated:

- `cc0`: only CC0 sounds. What it renders can be released as CC0. A piece
  that names a sound needing a credit is refused, by name, and nothing is
  rendered.
- `cc-by`: adds the sounds that need a credit (an electric piano, a grand
  piano, the voices). The render lists the credits it owes.

Beside the audio the render writes `out.wav.provenance.json`: the engine
version, the browser build, the sound set and its version, the hash of the
code, and every sound file played with its hash, licence and credit.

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
