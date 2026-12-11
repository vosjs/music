# Expected events

Each `<name>.js` is a piece or a probe of ours. Each `<name>.events.json.gz`
is the event list a reference implementation of the notation produced for
that code over 40 seconds, exported once by a separate process and stored as
data. No program's code is here; these are outputs for inputs we wrote (see
`CLEANROOM.md`).

`oracle.test.ts` holds our events to them: same time and length within a
microsecond, same values. An event that depends on randomness must match too.

The probes cover functions the pieces do not use. A new function gets a probe
and its expectation is OUR output, reviewed by hand, since nothing in this
repository can refresh the reference.
