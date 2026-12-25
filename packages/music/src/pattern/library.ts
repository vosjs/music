// Everything a piece can call by name.

import { controlFunctions } from './controls.ts'
import { mini } from './mini.ts'
import { ramp } from './automation.ts'
import {
  Pattern, arrange, cat, choose, cosine, cosine2, euclidPattern, fastcat, irand, isaw, isaw2, perlin, pure,
  rand, rand2, reify, run, saw, saw2, seq, sequence, signal, silence, sine, sine2, slowcat, square, square2,
  stack, timecat, tri, tri2,
} from './pattern.ts'
import { chooseCycles, randcat, squeeze, wchoose, wchooseCycles, wrandcat } from './variation.ts'
import { approachNotes, cast, lead, line, parseChord } from './compose.ts'

/** Function forms of pattern methods: fast(2, pat) == pat.fast(2), with the pattern last. */
const methodFns: Record<string, (...args: any[]) => Pattern> = {}
for (const name of [
  'fast', 'slow', 'early', 'late', 'ply', 'segment', 'chop', 'loopAt', 'struct', 'mask', 'superimpose', 'jux',
  'juxBy', 'off', 'every', 'firstOf', 'lastOf', 'degradeBy', 'sometimesBy', 'add', 'sub', 'mul', 'div', 'range',
  'rev', 'inside', 'outside', 'swingBy', 'swing', 'voicing', 'scale', 'iter', 'palindrome', 'layer', 'hurry',
  'rangex', 'cont', 'slice',
  // variation.ts
  'arp', 'arpWith', 'chunk', 'chunkBack', 'fastChunk', 'when', 'someCyclesBy', 'someCycles', 'linger', 'zoom',
  'ribbon', 'rib', 'brak', 'pick', 'pickmod', 'pickOut', 'pickmodOut', 'inhabit', 'inhabitmod',
  // compose.ts (this engine's own)
  'approach',
]) {
  methodFns[name] = (...args: any[]) => {
    const pat = reify(args[args.length - 1])
    return (pat as any)[name](...args.slice(0, -1))
  }
}

// visual helpers of strudel.cc do nothing here
for (const name of ['pianoroll', '_pianoroll', 'punchcard', '_punchcard', 'scope', '_scope', 'spectrum', '_spectrum', 'spiral', '_spiral', 'analyze', 'markcss']) {
  const proto = Pattern.prototype as any
  if (!(name in proto)) proto[name] = function (this: Pattern) {
    return this
  }
}

/** register('name', (a, b, pat) => ...) adds pat.name(a, b) and a function form name(a, b, pat). */
function register(name: string, fn: (...args: any[]) => any) {
  ;(Pattern.prototype as any)[name] = function (this: Pattern, ...args: any[]) {
    return reify(fn(...args, this))
  }
  const f = (...args: any[]) => reify(fn(...args.slice(0, -1), reify(args[args.length - 1])))
  library[name] = f
  return f
}

export const library: Record<string, any> = {
  register,
  ...methodFns,
  ...controlFunctions,
  Pattern,
  mini,
  m: mini,
  pure,
  reify,
  silence,
  stack,
  cat,
  slowcat,
  fastcat,
  seq,
  sequence,
  timecat,
  timeCat: timecat,
  arrange,
  run,
  signal,
  saw, saw2, isaw, isaw2, sine, sine2, cosine, cosine2, tri, tri2, square, square2,
  rand, rand2, perlin, irand, choose,
  wchoose, chooseCycles, randcat, wchooseCycles, wrandcat, squeeze,
  // composition helpers (compose.ts)
  lead, line, cast, approachNotes, parseChord,
  ramp,
  euclid: (k: any, n: any, pat: any) => reify(pat).struct(euclidPattern(k, n, 0)),
}
