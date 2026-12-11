// The download that asks again: held to a stub host on this machine, so no test reaches a network.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, test } from 'vitest'
import { download, retryAfterMs } from './download.ts'

type Answer = (req: IncomingMessage, res: ServerResponse) => void
let server: Server | undefined
/** a host that gives the answers in turn, then the last one for ever; `asked` counts the requests */
async function host(...answers: Answer[]) {
  const state = { asked: 0, url: '' }
  server = createServer((req, res) => answers[Math.min(state.asked++, answers.length - 1)]!(req, res))
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
  state.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/a.wav`
  return state
}
afterEach(async () => { await new Promise((r) => (server ? server.close(r) : r(null))); server = undefined })

const status = (code: number, headers: Record<string, string> = {}): Answer => (_req, res) => { res.writeHead(code, headers); res.end('no') }
const bytes = (body: string): Answer => (_req, res) => { res.writeHead(200); res.end(body) }
const hangUp: Answer = (req) => { req.socket.destroy() }
/** a success that stops half way through its body */
const cutShort: Answer = (_req, res) => { res.writeHead(200, { 'content-length': '1000' }); res.write('half'); setTimeout(() => res.socket?.destroy(), 20) }

/** waits are recorded, not slept; no spread, so the numbers are exact */
function quiet() {
  const waits: number[] = []
  return { waits, opts: { sleep: async (ms: number) => { waits.push(ms) }, random: () => 0 } }
}

describe('a download that is refused', () => {
  test('a 429 is asked again after 2 s, then 4 s, and the body arrives', async () => {
    const h = await host(status(429), status(429), bytes('the file'))
    const { waits, opts } = quiet()
    const r = await download(h.url, opts)
    expect(r.body?.toString()).toBe('the file')
    expect(r).toMatchObject({ status: 200, tries: 3 })
    expect(h.asked).toBe(3)
    expect(waits).toEqual([2000, 4000])
  })

  test('the wait the host asks for is honoured when it is longer', async () => {
    const h = await host(status(429, { 'retry-after': '10' }), status(429, { 'retry-after': '1' }), bytes('ok'))
    const { waits, opts } = quiet()
    const r = await download(h.url, opts)
    expect(r.body?.toString()).toBe('ok')
    expect(waits).toEqual([10_000, 4000])
  })

  test('no wait is longer than the longest allowed', async () => {
    const h = await host(status(429, { 'retry-after': '86400' }), bytes('ok'))
    const { waits, opts } = quiet()
    await download(h.url, { ...opts, maxWaitMs: 30_000 })
    expect(waits).toEqual([30_000])
  })

  test('a 5xx is asked again', async () => {
    const h = await host(status(503), status(500), bytes('ok'))
    const { waits, opts } = quiet()
    const r = await download(h.url, opts)
    expect(r).toMatchObject({ status: 200, tries: 3 })
    expect(waits).toEqual([2000, 4000])
  })

  test('a connection that drops is asked again, before an answer or in the middle of one', async () => {
    const h = await host(hangUp, cutShort, bytes('whole'))
    const { waits, opts } = quiet()
    const r = await download(h.url, opts)
    expect(r.body?.toString()).toBe('whole')
    expect(r.tries).toBe(3)
    expect(waits).toHaveLength(2)
  })

  test('a 404 is an answer: asked once, no wait', async () => {
    const h = await host(status(404))
    const { waits, opts } = quiet()
    const r = await download(h.url, opts)
    expect(r).toEqual({ status: 404, error: 'status 404', tries: 1 })
    expect(h.asked).toBe(1)
    expect(waits).toEqual([])
  })

  test('a host that never lets up is given up on after six tries, and the answer says so', async () => {
    const h = await host(status(429))
    const { waits, opts } = quiet()
    const r = await download(h.url, opts)
    expect(r.body).toBeUndefined()
    expect(r).toMatchObject({ status: 429, tries: 6, error: 'gave up after 6 tries: status 429' })
    expect(h.asked).toBe(6)
    expect(waits).toEqual([2000, 4000, 8000, 16_000, 32_000])
  })

  test('a host that is not there is given up on the same way', async () => {
    const h = await host(hangUp)
    const { opts } = quiet()
    const r = await download(h.url, { ...opts, tries: 3 })
    expect(r.status).toBe(0)
    expect(r.error).toMatch(/^gave up after 3 tries: no answer \(/)
    expect(h.asked).toBe(3)
  })

  test('waits are spread by up to a fifth, so parallel jobs do not ask again in the same instant', async () => {
    const h = await host(status(429), bytes('ok'))
    const waits: number[] = []
    await download(h.url, { sleep: async (ms) => { waits.push(ms) }, random: () => 1 })
    expect(waits).toEqual([2400])
  })
})

describe('Retry-After', () => {
  test('seconds, a date, or nothing usable', () => {
    expect(retryAfterMs('10')).toBe(10_000)
    expect(retryAfterMs('0')).toBe(0)
    expect(retryAfterMs('Wed, 21 Oct 2015 07:28:10 GMT', Date.parse('Wed, 21 Oct 2015 07:28:00 GMT'))).toBe(10_000)
    expect(retryAfterMs('Wed, 21 Oct 2015 07:28:00 GMT', Date.parse('Wed, 21 Oct 2015 07:28:10 GMT'))).toBe(0)
    expect(retryAfterMs(null)).toBeUndefined()
    expect(retryAfterMs('soon')).toBeUndefined()
  })
})
