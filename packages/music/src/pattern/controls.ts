// Controls: plain setters that store a named value in each event, with Strudel's stored names
// (`.lpf()` stores `cutoff`, `.hpf()` `hcutoff`, ...). Every alias below was checked against the events
// Strudel exports, except those marked "unverified".

import { Pattern, pure, reify } from './pattern.ts'

/** Stored name -> aliases (method names that store under it). */
const CONTROLS: Record<string, string[]> = {
  s: ['sound'], n: [], note: [], gain: [], velocity: [], postgain: [], pan: [], orbit: [], bank: [],
  attack: ['att'], decay: ['dec'], sustain: ['sus'], release: ['rel'], hold: [],
  cutoff: ['lpf', 'ctf', 'lp'], resonance: ['lpq'], hcutoff: ['hpf', 'hp'], hresonance: ['hpq'],
  lpslope: [], hpslope: [],
  bandf: ['bpf', 'bp'], bandq: ['bpq'],
  lpenv: ['lpe'], lpattack: ['lpa'], lpdecay: ['lpd'], lpsustain: ['lps'], lprelease: ['lpr'],
  hpenv: ['hpe'], hpattack: ['hpa'], hpdecay: ['hpd'], hpsustain: ['hps'], hprelease: ['hpr'],
  bpenv: ['bpe'], bpattack: ['bpa'], bpdecay: ['bpd'], bpsustain: ['bps'], bprelease: ['bpr'],
  ftype: [], fanchor: [], vowel: [],
  room: [], roomsize: ['size', 'sz', 'rsize'], roomfade: ['rfade'], roomlp: ['rlp'], roomdim: ['rdim'], iresponse: ['ir'],
  delay: [], delaytime: ['dt', 'delayt'], delayfeedback: ['dfb', 'delayfb'],
  speed: [], begin: [], end: [], loop: [], loopBegin: ['loopb'], loopEnd: ['loope'], cut: [], unit: [],
  clip: ['legato'], shape: [], distort: ['dist'], crush: [], coarse: [], noise: [],
  unison: [], detune: ['det'], spread: [], sawpan: [], detuneamt: [],
  penv: [], pattack: ['patt'], pdecay: ['pdec'], psustain: ['psus'], prelease: ['prel'], panchor: [], pcurve: [],
  vib: ['vibrato', 'v'], vibmod: ['vmod'],
  fmi: ['fm'], fmh: [], fmattack: [], fmdecay: [], fmsustain: [], fmrelease: [], fmenv: [], fmwave: [],
  duckorbit: ['duck'], duckdepth: [], duckattack: [], duckonset: [],
  partials: [], phases: [], density: [], freq: [], chord: [], dict: [], anchor: [], mode: [], offset: [], octave: [],
  cps: [], channel: [], color: [], dry: [], squiz: [], lpfwave: [], compressor: [], amp: [], legatoMode: [],
  transpose: [], degree: [], midichan: [], wt: [], warp: [], scaleTrans: [],
  // Strudel names (meaning from strudel.cc docs + black-box probes)
  tremolo: ['trem'], tremolosync: ['tremsync'], tremolodepth: ['tremdepth'], tremoloskew: ['tremskew'],
  tremolophase: ['tremphase'], tremoloshape: ['tremshape'],
  phaser: ['ph'], phaserdepth: ['phd', 'phasdp'], phasercenter: ['phc'], phasersweep: ['phs'],
  // this engine's own extensions
  chorus: [], chorusrate: [], chorusdepth: [], chorusdelay: [], autopan: [], autopandepth: [],
  acurve: [], dcurve: [], rcurve: [], veltone: [], velgate: [], rr: [], glide: [], mono: [], slur: [], bend: [],
  vibdelay: [], vibrise: [], drift: [], driftrate: [], strum: [], strumdir: [],
  lshelf: [], lshelfdb: [], hshelf: [], hshelfdb: [], peak: [], peakdb: [], peakq: [], peak2: [], peak2db: [],
  peak2q: [], notch: [], notchq: [],
  roompre: [], roomtype: [], roomhp: [], roomgate: [],
  dline: [], delaylp: [], delayhp: [], delaysat: [], pingpong: [], duckmode: [],
  swell: [], swellat: [],
  // voice core
  analog: [], oscphase: [], envcurve: [], lpkey: ['lpkt', 'keytrack'], hpkey: ['hpkt'], envkey: ['dkt'],
  lpvel: ['velcutoff'], lpenvvel: [], attvel: [], vcasat: [], drive: [], pw: [], pwm: [], pwmrate: [], ssmix: [],
  chorustype: [],
  // analog-model filters and oscillators (src/voice/worklets/)
  res: [], rescomp: [], fmorph: [], sync: [], subosc: [], suboct: [], vco: [], vcodrift: [], vcodriftrate: [],  // (drive: above, shared with the voice core)
  // source models modal / pluck
  hardness: [], strike: [], ring: [], stiff: [],
  // dubstep tools: OTT, formant morph, clipper, per-note LFO, FM feedback,
  // multi-target ducking, resampled slices
  ott: [], otttime: [], ottlow: [], ottmid: [], otthigh: [], ottup: [], ottdown: [], ottgain: [], ottxlow: [], ottxhigh: [],
  formant: [], formantseq: [], formantq: [], formantmix: [],
  clipper: [], clipdb: [], clipceil: [], clipknee: [],
  lfosync: [], lfohz: [], lfoshape: [], lfodelay: [], lfofade: [], lfophase: [], lforetrig: [],
  lfolpf: [], lfobpf: [], lfofm: [], lfofb: [], lfoformant: [], lfogain: [], lfopitch: [],
  fmfb: [], fmos: [],
  duckdb: [], duckfreq: [], slicefade: [],
  // dubstep tools, round 2: voice source, comb / flanger / multi-stage phaser, mid/side,
  // transient shaper, wavetable oscillator, waveshaper menu, auto sub
  voq: [], vtilt: [], vbreath: [], vjitter: [], vshimmer: [], vvib: [], vvibrate: [], vvibdelay: [], vvibrise: [],
  vscoop: [], vscooptime: [], vfall: [], vfalltime: [], vcons: [], vconsdb: [], vconslen: [], vvot: [], syllable: ['syl'],
  lfooq: [], lfotilt: [], lfobreath: [], lfowt: [],
  comb: [], combnote: [], combhz: [], combfb: [], combdetune: [], combdamp: [],
  flanger: [], flangerrate: [], flangersync: [], flangerdepth: [], flangerdelay: [], flangerfb: [], flangerphase: [], flangerspread: [],
  phaserstages: [], phaserfb: [],
  monobelow: [], widthabove: [], width: [],
  tattack: [], tsustain: [],
  wtsrc: [], wtn: [], wtratio: [], wtindex: [], wtframes: [], wtwaves: [], wtpos: [], wtenv: [], wtattack: [], wtdecay: [], wtsustain: [], wtrelease: [],
  wshape: [], wsdrive: [], wsmix: [], wsbias: [], wsout: [],
  autosub: [], autosuboct: [], autosuborbit: [], autosublpf: [], autosubrel: [], stretch: [],
  // trailer orchestra: the section stacker (src/node/section.ts) and recorded IRs for the reverb
  section: [], secspread: [], sectime: [], secpan: [], roomir: [],
  // tropical kit: the pump's shape, a tempo-synced delay, a formant-preserving pitch shift for samples, and the
  // velocity layers of the sampled racks
  duckhold: [], duckcurve: [], delaysync: [], formantshift: ['fshift'], vlayers: [],
  // funk kit: scoops, falls and doits on a note, the envelope filter and wah pedal, the rotary speaker, the vocoder
  // and groove templates (src/voice/funk.ts)
  scoop: [], scooptime: [], fall: [], falltime: [], doit: [], doittime: [],
  autowah: [], wah: [], wahq: [], wahlo: [], wahhi: [], wahattack: [], wahrelease: [], wahtype: [], wahsens: [], wahmix: [],
  rotary: [], rotaryspeed: [], rotaryramp: [],
  vocoder: [], vocbands: [], vocmix: [], vocsib: [],
  groove: [], groovevel: [], grooveamt: [], groovesteps: [], groovehuman: [],
}

/** Controls whose "a:b:c" values spread over several names. */
const COMPOSITE: Record<string, string[]> = {
  s: ['s', 'n', 'gain'],
  note: ['note', 'n'],
  distort: ['distort', 'distortvol'],
}

/** Controls whose array arguments are a single value (not a sequence). The duck controls are among them: an
 *  "a:b" value names one setting per target and reaches the engine whole, as a list: `duck("2:3")` ducks buses 2
 *  and 3, and `duckdepth("0.8:0.4")` gives each its own depth. */
const LIST_VALUED = new Set(['partials', 'phases', 'formantseq', 'duckorbit', 'duckdepth', 'duckattack', 'duckonset', 'duckdb', 'duckhold', 'duckcurve', 'wtframes', 'wtwaves', 'groove', 'groovevel', 'vocoder'])

function controlValue(name: string, v: any): Record<string, any> {
  if (Array.isArray(v) && !LIST_VALUED.has(name)) {
    const names = COMPOSITE[name]
    if (names) {
      const out: Record<string, any> = {}
      v.forEach((x, i) => {
        if (i < names.length) out[names[i]] = x
      })
      return out
    }
    return { [name]: v[0] }
  }
  return { [name]: v }
}

/** Controls that take a note value written as one fraction ("3/16" a dotted eighth). The notation reads "/" as a
 *  slow-down, so such a string, alone, reaches the engine whole (the transpiler leaves it a string too); inside a
 *  pattern the note forms (8, "8d", "8t") are the ones to use. */
const FRACTION_VALUED = new Set(['delaysync'])
export const ONE_FRACTION = /^\s*\d*\.?\d+\s*\/\s*\d*\.?\d+\s*[tTdD.]?\s*$/

function argPattern(name: string, arg: any): Pattern {
  if (Array.isArray(arg) && LIST_VALUED.has(name)) return pure(arg)
  if (typeof arg === 'string' && FRACTION_VALUED.has(name) && ONE_FRACTION.test(arg)) return pure(arg.trim())
  return reify(arg)
}

/** Standalone control function, e.g. s("bd sd"), note("c3 e3"). */
export function controlFn(name: string) {
  return (arg: any) => argPattern(name, arg).fmap((v: any) => controlValue(name, v))
}

/** method name -> stored name */
export const CONTROL_NAMES: Record<string, string> = {}
for (const [stored, aliases] of Object.entries(CONTROLS)) {
  CONTROL_NAMES[stored] = stored
  for (const a of aliases) CONTROL_NAMES[a] = stored
}

/** Attach every control as a Pattern method. */
const proto = Pattern.prototype as any
for (const [method, stored] of Object.entries(CONTROL_NAMES)) {
  if (method in proto) continue
  const make = controlFn(stored)
  proto[method] = function (this: Pattern, arg: any) {
    return this.set(make(arg))
  }
}

/** Global control functions keyed by method name. */
export const controlFunctions: Record<string, (arg: any) => Pattern> = Object.fromEntries(
  Object.entries(CONTROL_NAMES).map(([method, stored]) => [method, controlFn(stored)]),
)
