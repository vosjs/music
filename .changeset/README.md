# Changesets

This folder is managed by [Changesets](https://github.com/changesets/changesets).

A change that a user of `@vosjs/music` will meet (a new control, a fixed
sound, a changed command) carries a changeset. Run:

```bash
pnpm changeset
```

Pick the semver bump and write the summary as a user would read it in the
changelog: what the engine does now. Commit the markdown file it writes with
your pull request. A change nobody outside the repository meets (a test, a
workflow, a refactor) needs none.

Merged changesets gather in a "Version Packages" pull request. Merging that
pull request versions the package, writes its changelog and publishes it to
npm.

Before 1.0 a `minor` may change an interface and a `patch` never does.
