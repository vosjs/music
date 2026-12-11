# Security Policy

## Reporting a vulnerability

Please do not open a public issue for a security vulnerability. Report it privately through [GitHub Security Advisories](https://github.com/vosjs/music/security/advisories/new). You will get an acknowledgement within a few days and updates until a fix ships.

## A piece is a program

A piece is JavaScript. Evaluating one (`evaluate`, `renderPiece`, and every command that takes a piece: `render`, `check`, `notes-check`, `arrangement-check`, `clarity-check`) runs its code in your Node process, with everything that process can reach. The engine does not sandbox a piece. Run only pieces you would run as any other script, and never evaluate one from a stranger on a machine or a server that holds something worth taking.

A piece can also name sounds from outside the engine with `samples()`: an address, a GitHub repository or a folder. A render then fetches or reads what the piece named.

## Scope

In scope:

- `sounds fetch` writing outside the folder it was given, or keeping a file whose bytes do not match `sounds/files.json`
- a render or a pack load reading a file the piece did not name, outside the sounds folder and the pack's own folder
- a render passing off other bytes under a listed sound's name without its provenance saying so
- a render held to a sound set (`cc0`, `cc-by`) that plays a sound outside it
- a published sound file at `sounds.vos.so` that does not match the list in this repository

Out of scope: what a piece you chose to evaluate does, and the content or licence of a pack a piece loads from outside. Issues in the hosted platform at vos.so go to security@vos.so, as https://vos.so/.well-known/security.txt says.

## Supported versions

Pre-1.0: only the latest version receives security fixes.
