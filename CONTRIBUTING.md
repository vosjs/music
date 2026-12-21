# Contributing

Read [CLEANROOM.md](CLEANROOM.md) first. It is short and it is not optional:
a contribution informed by copyleft source cannot be merged.

## Layout

```
packages/music     @vosjs/music
  src/pattern        the notation: code -> an event list (pure, no audio)
  src/voice          the audio engine: an event list -> audio, in an OfflineAudioContext
  src/master         loudness, the limiter, the WAV writer (pure)
  src/sounds         which file a sound name plays
  src/node           rendering from Node, through a headless browser
  src/checks         checks of a piece's notes, read from its events (pure, no audio)
  src/cli            the vos-music command: one function per command
  sounds/            the manifests: every sound, its source and its licence
apps/studio        the music studio (private, not published)
  src/server         the local server; a render runs in a process of its own
  src/shared         what the server and the page both read: the map from events, what changed
  src/page           the page
```

## Commands

```bash
pnpm install
pnpm test            # the notation and the pure maths: no browser, no sounds
pnpm typecheck
pnpm build
pnpm test:render     # renders: needs a browser and the sounds directory
```

A render needs the sound files, which are not in git. Download them once
with `pnpm --filter @vosjs/music sounds fetch <dir>` (about 1.1 GB, each file
held to its hash) and point `VOS_MUSIC_SOUNDS` at that folder.

The commands the package installs as `vos-music` (`render`, `check`, `sounds`,
`tempo`, `notes-check`, `arrangement-check`, `clarity-check`) run from source
here as `pnpm --filter @vosjs/music <command>`. Each is one function in
`packages/music/src/cli` that both call, so a new flag is written once, with
its line in the command's `--help`.

CI runs the fast tests and, in a job of its own, the render tests in the
Chromium that Playwright pins. A render here uses the same one once
`pnpm --filter @vosjs/music exec playwright install chromium` has been run,
and the installed Chrome until then.

## Changing how something sounds

A piece that renders today must render the same tomorrow. A change to an
existing law (an envelope, a filter, a default) must leave the goldens
identical. New behaviour arrives as a new control, a new sound name or a new
default set, never as a changed meaning for an old one.

Two renders of the same piece differ by about 150 dB below the signal (the
browser's own threads). Anything larger is a change.

## Sounds

Every sound in this repository has a row that names its source and its
licence. A sound with no licence does not enter the engine's own set. A CC BY
sound is credited and never enters a render held to CC0: the renderer stops.
What a person loads from outside with `samples()` is theirs to answer for and
is not this repository's business.

`packages/music/sounds/files.json` lists every sound file with its SHA-256,
and a render checks the files it plays against it. After adding or replacing
a file, run `pnpm --filter @vosjs/music exec tsx scripts/hash-sounds.ts`.

## A changeset

A change a user of the package will meet carries a changeset: a new control
or sound, a fixed law, a changed command or flag. Run `pnpm changeset`, pick
the bump (`patch` for a fix, `minor` for anything new or changed while the
version is below 1.0) and write one or two sentences saying what the engine
does now, as the changelog will print them. Commit the file it writes in
`.changeset/` with the change. A test, a workflow or a refactor that nobody
outside the repository meets needs none.

Merged changesets gather in a "Version Packages" pull request that the
release workflow keeps up to date. Merging it sets the version, writes
`packages/music/CHANGELOG.md` and publishes `@vosjs/music` to npm from CI.
Nobody publishes from a laptop, and there is no npm token to hold.

## A pull request

- The title says what the engine does now, in a user's words, and is the
  one line `main` keeps (pull requests are squashed).
- The description states the problem, then what changes, behaviour to know
  about, what was checked (what was run, with counts) and what is not in the
  change.
- A change is one thing. A fix found on the way is its own pull request.

Security reports go through [SECURITY.md](./SECURITY.md), never a public
issue. Everyone taking part follows the
[code of conduct](./CODE_OF_CONDUCT.md).

