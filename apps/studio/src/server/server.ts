// The studio's server: the page, a small JSON API for it, and a live line that says when something changed.
//
// It listens on loopback only and answers only to its own address (host.ts). It serves two kinds of file and
// no other: the page's own (the built page), and the files of takes under the project folder's `.vos-music`.
// A piece's code is served as plain text and is never run in the page.
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname } from 'node:path'
import type { BlindPick } from '../shared/types.ts'
import { hostAllowed, originAllowed } from './host.ts'
import { inside, segmentsOf } from './paths.ts'
import type { Room } from './project.ts'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8',
}
/** the files of a take the page may ask for */
const TAKE_FILES = new Set(['take.json', 'view.json', 'checks.json', 'sounds.json', 'provenance.json', 'events.json', 'piece.js', 'mix.wav'])
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; media-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

export interface Studio { server: Server; port: number; url: string; close(): Promise<void> }

export async function serve(room: Room, pageDir: string, port: number): Promise<Studio> {
  const streams = new Set<ServerResponse>()
  let bound = port

  const head = (res: ServerResponse, status: number, type: string, more: Record<string, string> = {}) => {
    res.writeHead(status, {
      'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
      'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', ...more,
    })
  }
  const text = (res: ServerResponse, status: number, words: string) => { head(res, status, 'text/plain; charset=utf-8'); res.end(words + '\n') }
  const json = (res: ServerResponse, value: unknown) => { head(res, 200, 'application/json; charset=utf-8'); res.end(JSON.stringify(value)) }
  const file = (req: IncomingMessage, res: ServerResponse, path: string, type: string, more: Record<string, string> = {}) => {
    let size: number
    try { const st = statSync(path); if (!st.isFile()) return text(res, 404, 'Not found.'); size = st.size } catch { return text(res, 404, 'Not found.') }
    head(res, 200, type, { 'Content-Length': String(size), ...more })
    if (req.method === 'HEAD') return void res.end()
    createReadStream(path).on('error', () => res.destroy()).pipe(res)
  }

  const handle = (req: IncomingMessage, res: ServerResponse) => {
    if (!hostAllowed(req.headers.host, bound)) return text(res, 403, 'This server answers only to its own address.')
    const method = req.method ?? 'GET'
    if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') return text(res, 405, 'Not allowed.')
    const seg = segmentsOf(req.url ?? '/')
    if (!seg) return text(res, 400, 'That is not a path this server serves.')

    if (seg[0] === 'api') {
      if (method === 'POST') {
        if (seg.length !== 2 || seg[1] !== 'picks') return text(res, 404, 'Not found.')
        if (!originAllowed(req.headers.origin, bound) || !/^application\/json\b/.test(req.headers['content-type'] ?? '')) return text(res, 403, 'Only the studio\'s own page may write here.')
        return void readBody(req, 4096).then((body) => {
          const pick = pickFrom(body, room)
          if (!pick) return text(res, 400, 'That is not a pick of two takes of one piece.')
          room.store.appendPick(pick)
          json(res, { kept: true })
        }, () => text(res, 400, 'Too much, or not readable.'))
      }
      if (seg.length === 2 && seg[1] === 'project') return json(res, room.snapshot())
      if (seg.length === 2 && seg[1] === 'events') {
        head(res, 200, 'text/event-stream; charset=utf-8', { Connection: 'keep-alive' })
        res.write(`data: ${JSON.stringify(room.snapshot())}\n\n`)
        streams.add(res)
        req.on('close', () => streams.delete(res))
        return
      }
      // /api/take/<piece>/<take id>/<file> and /api/take/<piece>/<take id>/stems/<row>.wav
      if (seg[1] === 'take' && (seg.length === 5 || seg.length === 6)) {
        const dir = room.takeDir(seg[2], seg[3])
        if (!dir) return text(res, 404, 'Not found.')
        const rest = seg.slice(4)
        const known = rest.length === 1 ? TAKE_FILES.has(rest[0]) : rest[0] === 'stems' && /^r\d+\.wav$/.test(rest[1])
        const path = known ? inside(dir, rest) : null
        if (!path || !existsSync(path)) return text(res, 404, 'Not found.')
        // a take never changes once written: its folder is named by the hash of what made it
        const type = rest[0] === 'piece.js' ? 'text/plain; charset=utf-8' : TYPES[extname(path)] ?? 'application/octet-stream'
        return file(req, res, path, type, { 'Cache-Control': 'private, max-age=31536000, immutable' })
      }
      return text(res, 404, 'Not found.')
    }

    if (method === 'POST') return text(res, 405, 'Not allowed.')
    // the page: index.html at the root, and its built files beside it
    const path = inside(pageDir, seg.length ? seg : ['index.html'])
    if (!path || !existsSync(path)) return text(res, 404, 'Not found.')
    const type = TYPES[extname(path)]
    if (!type) return text(res, 404, 'Not found.')
    const page = seg.length === 0 || seg[0] === 'index.html'
    return file(req, res, path, type, page ? { 'Content-Security-Policy': CSP } : { 'Cache-Control': 'private, max-age=31536000, immutable' })
  }

  const server = createServer((req, res) => {
    try { handle(req, res) } catch { if (!res.headersSent) text(res, 500, 'Something went wrong in the studio\'s server.'); else res.destroy() }
  })

  // one line to every open page whenever the project changes, at most ten a second
  let due: NodeJS.Timeout | null = null
  const push = () => {
    due = null
    const line = `data: ${JSON.stringify(room.snapshot())}\n\n`
    for (const res of streams) res.write(line)
  }
  const off = room.onChange(() => { due ??= setTimeout(push, 100) })
  const beat = setInterval(() => { for (const res of streams) res.write(': here\n\n') }, 20_000)

  // loopback only. A port that is taken is not fought over: the next one up is tried.
  for (let tries = 0; ; tries++) {
    try {
      await new Promise<void>((ok, no) => { server.once('error', no); server.listen(bound, '127.0.0.1', () => { server.off('error', no); ok() }) })
      break
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE' || tries >= 50) throw e
      bound++
    }
  }
  return {
    server, port: bound, url: `http://127.0.0.1:${bound}`,
    close: () => new Promise((ok) => {
      off(); clearInterval(beat); if (due) clearTimeout(due)
      for (const res of streams) res.end()
      server.close(() => ok())
      server.closeAllConnections()
    }),
  }
}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((ok, no) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => { size += c.length; if (size > limit) { no(new Error('too much')); req.destroy() } else chunks.push(c) })
    req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')))
    req.on('error', no)
  })
}

/** a pick the page sent, held to what a pick is: two different takes of one piece, and one of them chosen */
function pickFrom(body: string, room: Room): BlindPick | null {
  let v: Record<string, unknown>
  try { v = JSON.parse(body) as Record<string, unknown> } catch { return null }
  if (!v || typeof v !== 'object') return null
  const { piece, a, b, picked, position, switches } = v
  if (typeof piece !== 'string' || typeof a !== 'string' || typeof b !== 'string' || typeof picked !== 'string') return null
  if (a === b || (picked !== a && picked !== b) || !room.take(piece, a) || !room.take(piece, b)) return null
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : 0)
  return { at: new Date().toISOString(), piece, a, b, picked, position: Math.round(n(position) * 1000) / 1000, switches: Math.round(n(switches)) }
}
