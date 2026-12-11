// The body of an address, asked again when the host says "not now". A host that limits how fast one address
// may ask answers 429 for a while; a 5xx or a connection that drops is a host or a network having a bad
// moment. Each of those is asked again after a wait that doubles. Any other answer (a 404, a 403) is an
// answer, and is given back at once.
export interface Download {
  /** the last status the host gave; 0 when no answer arrived */
  status: number
  /** the bytes, when the answer was a success */
  body?: Buffer
  /** why there is no body, in words */
  error?: string
  /** how many times the address was asked */
  tries: number
}

export interface DownloadOptions {
  /** how many times an address is asked before it is given up on (default 6) */
  tries?: number
  /** the first wait in milliseconds; each wait after it is twice the one before (default 2000) */
  firstWaitMs?: number
  /** no wait is longer than this, whatever the host asks for (default 120000) */
  maxWaitMs?: number
  /** an answer that takes longer than this counts as a dropped connection (default 300000) */
  timeoutMs?: number
  /** said before each wait */
  onWait?: (wait: { url: string; why: string; ms: number; attempt: number }) => void
  /** for tests: the wait itself, and the 0..1 draw that spreads waits so that parallel jobs do not ask again
   *  in the same instant */
  sleep?: (ms: number) => Promise<void>
  random?: () => number
}

const RETRIED = (status: number) => status === 429 || status >= 500

/** what a Retry-After header asks for, in milliseconds: a number of seconds or a date */
export function retryAfterMs(header: string | null, now = Date.now()): number | undefined {
  if (!header) return undefined
  const seconds = Number(header)
  if (header.trim() !== '' && Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const at = Date.parse(header)
  return Number.isNaN(at) ? undefined : Math.max(0, at - now)
}

export async function download(url: string, opts: DownloadOptions = {}): Promise<Download> {
  const tries = opts.tries ?? 6, first = opts.firstWaitMs ?? 2_000, longest = opts.maxWaitMs ?? 120_000
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const random = opts.random ?? Math.random
  let last: Download = { status: 0, tries: 0 }
  for (let attempt = 1; attempt <= tries; attempt++) {
    let asked: number | undefined
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'vos-music-sounds' }, signal: AbortSignal.timeout(opts.timeoutMs ?? 300_000) })
      if (res.ok) return { status: res.status, body: Buffer.from(await res.arrayBuffer()), tries: attempt }
      await res.body?.cancel().catch(() => {})
      last = { status: res.status, error: `status ${res.status}`, tries: attempt }
      if (!RETRIED(res.status)) return last
      asked = retryAfterMs(res.headers.get('retry-after'))
    } catch (e) {
      const cause = (e as Error).cause as { code?: string; message?: string } | undefined
      last = { status: 0, error: `no answer (${cause?.code ?? cause?.message ?? (e as Error).message})`, tries: attempt }
    }
    if (attempt === tries) break
    // 2 s, 4 s, 8 s, ... and up to a fifth more; a host that says how long to wait is believed
    const ms = Math.min(longest, Math.max(first * 2 ** (attempt - 1) * (1 + 0.2 * random()), asked ?? 0))
    opts.onWait?.({ url, why: last.error!, ms, attempt })
    await sleep(ms)
  }
  return { ...last, error: `gave up after ${last.tries} tries: ${last.error}` }
}
