---
'@vosjs/music': minor
---

The reference cards and their commands are gone. The `cards` command and the `reference` command (which downloaded a card's track, into the folder its environment variable named) no longer exist, the package no longer ships `reference/cards/`, and the `@vosjs/music/reference` and `@vosjs/music/reference/cards/*` exports are removed. `check` no longer lays a piece beside a card (its card flag and `--all` are gone), nor does `arrangement-check` (its card flag and `--exact-card` are gone). `@vosjs/music/checks` no longer exports `compareToReference`, `summarizeMeasures` or the `ReferenceCard`, `CompareOptions` and `MeasureSummary` types.

Nothing replaces them. `check` and `arrangement-check` still lay a piece beside the same targets and ranges as before, with the same rows and numbers: those were never read from the cards.
