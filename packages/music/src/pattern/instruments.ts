// Finished instruments a piece plays by name: instrument('glass-keys', notes, { orbit: 5 }).
//
// Each is what a sound in a mix is made of: a few layers of the same notes, the bus they share, and how much of it
// goes to a reverb and an echo. The layers come back as a pattern; the bus is set underneath whatever the piece says
// about it in mix(), so every value can be changed there. Each was heard blind beside the patch the composing guide
// had for the same job, on one phrase, and picked over it. They play at one level: about -21 LUFS alone.
//
// A sound here is what a listener picked. Changing one is a new listening test, or a new name.

import { controlFunctions } from './controls.ts'
import { Pattern, reify, sine, stack } from './pattern.ts'
import type { MixParams } from './automation.ts'

/** the reverbs every instrument shares, and where an instrument's own echo is: above the buses a piece uses */
export const PLATE = 901, HALL = 902
export const echoOf = (orbit: number) => 1000 + orbit
const LAST_ORBIT = 899

const RETURNS = {
  [PLATE]: { room: 1, roomsize: 1.1, roomtype: 'plate', roompre: 0.014, roomhp: 380, roomlp: 9000 },
  [HALL]: { room: 1, roomsize: 2.6, roomtype: 'hall', roompre: 0.028, roomhp: 280, peak: 420, peakdb: -3 },
}
/** a dotted-eighth echo that steps back while the instrument plays */
const echo = (orbit: number): MixParams => ({
  delay: 1, delaysync: '3/16', delayfeedback: 0.42, delaylp: 2600, delayhp: 450, pingpong: 1,
  comp: -34, ratio: 3, sidechain: orbit, comprelease: 0.25,
})

interface Instrument {
  /** the layers, all of the same notes. `ms` turns milliseconds into cycles */
  layers(N: any, ms: (x: number) => number): any[]
  bus: MixParams
  /** how much goes to the plate, the hall and the echo */
  plate?: number
  hall?: number
  echo?: number
}

const note = controlFunctions.note as (x: any) => any

const INSTRUMENTS: Record<string, Instrument> = {
  // a sine for the weight, a filtered triangle for the note, a finger bass for the attack
  'round-bass': {
    layers: (N) => [
      N.s('sine').oscphase(0).attack(0.004).decay(0.35).sustain(0.72).release(0.06).clip(0.95).gain(0.42),
      N.s('triangle').oscphase(0).attack(0.003).decay(0.28).sustain(0.5).release(0.05).clip(0.94)
        .ftype('ladder').lpf(520).res(0.18).lpenv(1.8).lpdecay(0.13).lpsustain(0.25).lpenvvel(0.8).lpkey(0.4).drive(0.35).gain(0.4),
      N.s('bass_finger').vlayers(1).clip(0.95).release(0.06).hpf(140).lpf(2600).gain(0.42),
    ],
    bus: { sat: 0.35, sattype: 'tube', satsub: 90, satmix: 0.7, comp: -20, ratio: 3, compattack: 0.018, comprelease: 0.12, peak: 260, peakdb: -2.5, peakq: 1.1, peak2: 900, peak2db: 1.5, monobass: 160, makeup: 1 },
    plate: 0.04,
  },
  // two drifting saws under recorded strings, the violins an octave up
  'warm-strings': {
    layers: (N) => {
      const bow = (cents: number, rate: number, lo: number, hi: number) => N.add(note(cents / 100)).s('sawtooth').attack(0.14).decay(1.2).sustain(0.82).release(0.7)
        .drift(5).driftrate(rate).ftype('ota').lpf((sine as any).rangex(lo, hi).slow(8).cont()).lpenv(0.7).lpdecay(0.6).lpkey(0.4).hpf(200)
      return [
        bow(-3, 0.21, 900, 1900).pan(0.22).gain(0.2),
        bow(8, 0.33, 850, 1700).pan(0.8).gain(0.17),
        N.s('strings_sus').velocity(0.7).attack(0.06).release(0.5).hpf(180).lpf(6000).gain(0.5),
        N.add(note(12)).s('violins_sus').velocity(0.4).attack(0.2).release(0.6).hpf(500).lpf(6500).pan(0.62).gain(0.13),
      ]
    },
    // no compression until the piece asks for some; the level is in the compressor's gain, as it is in the others
    bus: { chorus: 0.28, chorusrate: 0.5, sat: 0.22, sattype: 'tape', satmix: 0.6, peak: 420, peakdb: -3, peakq: 0.9, hshelf: 7500, hshelfdb: 1.5, comp: 0, ratio: 1, makeup: 6.2, width: 1.15 },
    hall: 0.3,
  },
  // an FM body and a glass partial over a soft vibraphone and a felt piano
  'glass-keys': {
    layers: (N) => {
      const ring = (p: any) => p.strum(0.012).release(0.9)
      return [
        ring(N.s('sine').fmh(1).fmi(0.55).fmenv('exp').fmdecay(0.5).fmsustain(0.08)).attack(0.003).decay(2.4).sustain(0.1).gain(0.24),
        ring(N.s('sine').fmh(3.5).fmi(1.3).fmenv('exp').fmdecay(0.35).fmsustain(0)).attack(0.001).decay(1.3).sustain(0).pan(0.64).gain(0.05),
        ring(N.s('vibraphone')).velocity(0.5).hpf(300).lpf(5200).pan(0.38).gain(0.3),
        ring(N.s('felt_piano')).velocity(0.45).hpf(180).lpf(3000).gain(0.24),
      ]
    },
    bus: { sat: 0.2, sattype: 'tube', satmix: 0.5, chorus: 0.16, chorusrate: 0.35, peak: 520, peakdb: -2.5, peakq: 0.9, hshelf: 6500, hshelfdb: 1.5, comp: -22, ratio: 2, compattack: 0.02, comprelease: 0.25, width: 1.2, makeup: 4.9 },
    hall: 0.3, echo: 0.16,
  },
  // two saws and a low pulse through a ladder filter, a hard piano for the front of the hit
  'chord-stab': {
    layers: (N, ms) => {
      const hit = (p: any) => p.attack(0.002).decay(0.26).sustain(0.12).release(0.16).strum(0.003)
        .ftype('ladder').lpf(620).res(0.24).rescomp(0.4).drive(0.3).lpenv(2.7).lpdecay(0.13).lpsustain(0.08).lpkey(0.45).lpenvvel(0.9)
      return [
        hit(N.s('sawtooth')).gain(0.3).pan(0.42),
        hit(N.add(note(0.08)).s('sawtooth')).late(ms(480 / 61)).gain(0.2).pan(0.78),
        hit(N.add(note(-12)).s('pulse').pw(0.36)).gain(0.13).pan(0.5),
        N.s('grand').vlayers(1).clip(1).release(0.09).hpf(420).gain(0.26).pan(0.46),
      ]
    },
    bus: { sat: 0.4, sattype: 'tape', satsub: 180, satmix: 0.7, comp: -20, ratio: 3, compattack: 0.012, comprelease: 0.1, tattack: 2, peak: 380, peakdb: -3, peakq: 1, hshelf: 6000, hshelfdb: 1.5, hpf: 190, makeup: 4.7 },
    plate: 0.3, echo: 0.14,
  },
  // a saw and a narrow pulse with a short filter envelope, a marimba for the wood and a kalimba an octave up
  pluck: {
    layers: (N) => [
      N.s('sawtooth').attack(0.001).decay(0.42).sustain(0.04).release(0.22)
        .ftype('ladder').lpf(480).res(0.3).rescomp(0.5).drive(0.25).lpenv(3).lpdecay(0.14).lpsustain(0.03).lpkey(0.5).lpenvvel(0.9).gain(0.3).pan(0.45),
      N.add(note(0.06)).s('pulse').pw(0.28).attack(0.001).decay(0.36).sustain(0.03).release(0.2)
        .ftype('ladder').lpf(560).res(0.2).lpenv(2.6).lpdecay(0.11).lpkey(0.5).lpenvvel(0.9).gain(0.16).pan(0.68),
      N.s('marimba').hpf(160).gain(0.34).pan(0.5),
      N.add(note(12)).s('kalimba').hpf(700).velocity(0.5).release(0.3).clip(1).gain(0.1).pan(0.32),
    ],
    bus: { sat: 0.25, sattype: 'tube', satmix: 0.6, comp: -22, ratio: 2.2, compattack: 0.015, comprelease: 0.12, peak: 420, peakdb: -2, peakq: 1, hshelf: 6500, hshelfdb: 2, makeup: 5.5 },
    plate: 0.12, hall: 0.16, echo: 0.3,
  },
  // a gliding saw and pulse with a late vibrato, a triangle an octave down, a flute for the breath
  lead: {
    layers: (N) => {
      const sing = (p: any) => p.attack(0.012).decay(0.5).sustain(0.72).release(0.16).clip(1.02).glide(0.05)
        .ftype('ladder').lpf(1150).res(0.2).rescomp(0.5).drive(0.3).lpenv(1.3).lpattack(0.03).lpdecay(0.5).lpsustain(0.5).lpkey(0.6).lpenvvel(0.8)
        .veltone(0.4).vcodrift(2.5).vib(5.1).vibmod(0.17).vibdelay(0.3).vibrise(0.35)
      return [
        sing(N.s('sawtooth').mono(1)).gain(0.24).pan(0.46),
        sing(N.add(note(0.07)).s('pulse').pw(0.38).pwm(0.12).pwmrate(0.4).mono(2)).gain(0.16).pan(0.6),
        sing(N.add(note(-12)).s('triangle').mono(3)).gain(0.13),
        N.s('flute').attack(0.03).release(0.12).clip(1).hpf(500).lpf(5000).gain(0.16).pan(0.52),
      ]
    },
    bus: { sat: 0.3, sattype: 'tape', satmix: 0.6, comp: -22, ratio: 2.5, compattack: 0.02, comprelease: 0.18, hpf: 200, peak: 450, peakdb: -2.5, peakq: 1, peak2: 2600, peak2db: 1.5, chorus: 0.12, chorusrate: 0.4, makeup: 2.2 },
    hall: 0.2, echo: 0.26,
  },
  // recorded short trumpets, trombones an octave down and a baritone sax, with a quiet saw for the edge
  'brass-stab': {
    layers: (N, ms) => [
      N.s('trumpet_stac').clip(1).release(0.08).veltone(0.4).hpf(200).pan(0.6).gain(0.6),
      N.add(note(-12)).s('trombone_short').late(ms(6)).clip(1).release(0.08).veltone(0.4).hpf(110).pan(0.36).gain(0.7),
      N.s('sax_bari_stac').late(ms(4)).clip(1).release(0.08).hpf(160).pan(0.5).gain(0.3),
      N.s('sawtooth').attack(0.018).decay(0.2).sustain(0.5).release(0.07).clip(0.95)
        .ftype('ladder').lpf(900).res(0.12).lpenv(1.9).lpattack(0.03).lpdecay(0.16).lpsustain(0.4).lpkey(0.5).lpenvvel(0.9).drive(0.25).hpf(220).pan(0.5).gain(0.12),
    ],
    bus: { sat: 0.3, sattype: 'tape', satsub: 150, satmix: 0.6, comp: -22, ratio: 3, compattack: 0.012, comprelease: 0.1, peak: 420, peakdb: -2, peakq: 0.9, hshelf: 5500, hshelfdb: 2, width: 1.15, makeup: 1.4 },
    plate: 0.26,
  },
  // one soft supersaw a note that opens slowly, its filter breathing over eight bars, wide above 250 Hz in a long hall
  'wide-pad': {
    layers: (N) => [
      N.s('jpsaw').detune(0.24).ssmix(0.42).spread(1).attack(0.7).decay(2).sustain(0.78).release(1.7)
        .ftype('ota').lpf((sine as any).rangex(700, 1900).slow(8).cont()).res(0.08).lpkey(0.45).hpf(210).chorus(0.6).chorustype('juno1').gain(0.28),
    ],
    // as in warm-strings, no compression until the piece asks for some
    bus: { peak: 420, peakdb: -2.5, peakq: 0.7, peak2: 900, peak2db: -1.5, peak2q: 0.8, hshelf: 6000, hshelfdb: 2.5, monobelow: 250, widthabove: 250, width: 1.3, comp: 0, ratio: 1, makeup: 7.5 },
    hall: 0.4,
  },
}
export const INSTRUMENT_NAMES: readonly string[] = Object.keys(INSTRUMENTS)

export interface InstrumentOptions {
  /** the bus it plays on: one of its own */
  orbit: number
  /** how much of its reverb and echo: 1 as it was made, 0 dry */
  space?: number
}

/** instrument() for one piece: `under` sets a bus below what the piece says in mix(), `cps` is its tempo when called */
export function instrumentsOf(under: (orbit: number, params: MixParams) => void, cps: () => number) {
  const on = new Map<number, string>()
  return (name: unknown, notes: unknown, options: Partial<InstrumentOptions> = {}): Pattern => {
    // a word in double quotes arrives as a pattern
    const word = String(name instanceof Pattern ? name.queryArc(0, 1)[0]?.value : name)
    const made = Object.hasOwn(INSTRUMENTS, word) ? INSTRUMENTS[word] : undefined
    if (!made) throw new Error(`instrument('${word}'): the instruments are ${INSTRUMENT_NAMES.join(', ')}`)
    if (notes === undefined) throw new Error(`instrument('${word}', notes, { orbit }) needs the notes it plays`)
    const { orbit, space = 1, ...rest } = options
    const unknown = Object.keys(rest)
    if (unknown.length) throw new Error(`instrument('${word}') has no ${unknown.join(', ')}: its options are orbit and space, and the rest is set with mix(${orbit ?? 5}, { ... })`)
    if (!Number.isInteger(orbit) || orbit! < 1 || orbit! > LAST_ORBIT) throw new Error(`instrument('${word}', notes, { orbit: 5 }) needs a bus of its own, a whole number from 1 to ${LAST_ORBIT}`)
    if (typeof space !== 'number' || !(space >= 0)) throw new Error(`instrument('${word}') space is a number: 1 as it was made, 0 dry`)
    const there = on.get(orbit!)
    if (there && there !== word) throw new Error(`instrument('${word}') and instrument('${there}') are both on orbit ${orbit}: each needs a bus of its own`)
    on.set(orbit!, word)

    const send: Record<number, number> = {}
    if (made.plate && space) send[PLATE] = made.plate * space
    if (made.hall && space) send[HALL] = made.hall * space
    if (made.echo && space) {
      send[echoOf(orbit!)] = made.echo * space
      under(echoOf(orbit!), { ...echo(orbit!), send: { [HALL]: 0.25 } })
      under(HALL, RETURNS[HALL])
    }
    for (const to of [PLATE, HALL] as const) if (to in send) under(to, RETURNS[to])
    under(orbit!, { ...made.bus, send })
    const N = reify(notes as any).fmap((v: any) => (v !== null && typeof v === 'object' ? v : { note: v }))
    return stack(...made.layers(N, (x) => (x / 1000) * cps()).map((p) => p.orbit(orbit)))
  }
}
