// Shared returns: `mix(1, { send: { 9: 0.3 } })` feeds what leaves bus 1 to bus 9 too, and a bus that is given
// `room` or `delay` in its mix() plays what it is sent through that one reverb or echo.
//
// A send is stored one key a target (`send:9`), so it is automated, merged and cut like any other bus setting.

export type BusSettings = Record<string, any>

/** the settings of a bus's one reverb, and of its one echo: a note's controls of the same names */
export const ROOM_KEYS = ['roomsize', 'roompre', 'roomhp', 'roomlp', 'roomdim', 'roomfade', 'roomtype', 'roomir', 'roomgate'] as const
export const DELAY_KEYS = ['delaytime', 'delaysync', 'delayfeedback', 'delaylp', 'delayhp', 'delaysat', 'pingpong'] as const
export const RETURN_KEYS: ReadonlySet<string> = new Set(['room', 'delay', ...ROOM_KEYS, ...DELAY_KEYS])
/** those that may move while the piece plays; the rest shape the reverb or the echo as it is built */
const MOVING = new Set(['room', 'delay', 'delaytime', 'delayfeedback', 'delaylp', 'delayhp'])

const PREFIX = 'send:'
const busNumber = (k: string) => (/^\d+$/.test(k.trim()) ? Number(k) : NaN)

/** the buses a bus sends to, with how much */
export const sendsOf = (P: BusSettings | undefined): [to: number, amount: any][] =>
  Object.entries(P ?? {}).filter(([k, x]) => k.startsWith(PREFIX) && x !== undefined && x !== null).map(([k, x]) => [Number(k.slice(PREFIX.length)), x])
export const isSendKey = (k: string) => k.startsWith(PREFIX)

/** `send: { 9: 0.3 }` as the piece writes it -> `send:9` */
export function spreadSends(bus: number, params: BusSettings): BusSettings {
  if (!('send' in params)) return params
  const { send, ...rest } = params
  if (send === undefined || send === null) return rest
  const plain = typeof send === 'object' && Object.getPrototypeOf(send) !== null && Object.getPrototypeOf(Object.getPrototypeOf(send)) === null
  if (!plain) throw new Error(`mix(${bus}, { send }) names the buses it goes to, with how much: send: { 9: 0.3 }`)
  for (const [k, x] of Object.entries(send)) {
    const to = busNumber(k)
    if (!Number.isFinite(to)) throw new Error(`mix(${bus}, { send }): "${k}" is not a bus number, as in send: { 9: 0.3 }`)
    rest[PREFIX + to] = x
  }
  return rest
}

const isLane = (x: any) => !!x && typeof x === 'object' && 'lane' in x

/** What cannot be built, said as the piece is read: a loop of sends (a browser plays one as silence), and a setting
 *  that moves where it is read once. `buses` as piece.automation() gives them. */
export function checkSends(buses: Record<number, BusSettings>) {
  for (const [n, P] of Object.entries(buses)) {
    for (const k of RETURN_KEYS) if (isLane(P[k]) && !MOVING.has(k)) throw new Error(`mix(${n}, { ${k} }) is one value for the whole piece`)
  }
  // what a bus's output is made from: its own sum, and the sums its compressor and vocoder listen to. What its sum
  // is made from: the outputs sent to it.
  const from = (node: string): string[] => {
    const n = Number(node.slice(1)), P = buses[n] ?? {}
    if (node[0] === 's') return Object.keys(buses).filter((b) => sendsOf(buses[Number(b)]).some(([to]) => to === n)).map((b) => `o${b}`)
    const heard = [P.sidechain, P.vocoder].filter((x) => x !== undefined && x !== null && !isLane(x) && Number.isFinite(Number(x))).map(Number)
    return [`s${n}`, ...heard.map((x) => `s${x}`)]
  }
  const done = new Set<string>()
  const walk = (node: string, path: string[]) => {
    if (path.includes(node)) {
      const loop = [...new Set(path.slice(path.indexOf(node)).map((x) => x.slice(1)))]
      throw new Error(loop.length > 1 ? `the sends of buses ${loop.join(' and ')} go round in a loop: a bus cannot be fed by what it feeds` : `mix(${loop[0]}, { send }) sends the bus to itself`)
    }
    if (done.has(node)) return
    for (const x of from(node)) walk(x, [...path, node])
    done.add(node)
  }
  for (const b of Object.keys(buses)) walk(`o${b}`, [])
}
