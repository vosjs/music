// A path a request names, held inside a folder. Everything the server reads from disk for a request goes
// through these two: the take files under the project folder, and the page's own files.
import { isAbsolute, join, relative, sep } from 'node:path'

/** The segments of a request's path, decoded, or null when the path is one this server never serves: a
 *  segment that is `.` or `..`, that is empty, or that holds a slash, a backslash or a NUL once decoded. */
export function segmentsOf(url: string): string[] | null {
  const path = url.split(/[?#]/, 1)[0]
  if (!path.startsWith('/')) return null
  if (path === '/') return []
  const out: string[] = []
  for (const raw of path.slice(1).split('/')) {
    let s: string
    try { s = decodeURIComponent(raw) } catch { return null }
    if (s === '' || s === '.' || s === '..' || /[/\\\0]/.test(s)) return null
    out.push(s)
  }
  return out
}

/** the file at `segments` under `root`, or null when that would not be inside `root` */
export function inside(root: string, segments: string[]): string | null {
  if (!segments.length || segments.some((s) => s === '' || s === '.' || s === '..' || /[/\\\0]/.test(s))) return null
  const full = join(root, ...segments)
  const rel = relative(root, full)
  if (rel === '' || isAbsolute(rel) || rel.split(sep).includes('..')) return null
  return full
}

/** a name safe to use as one folder: the piece's file name, with anything unusual replaced */
export function folderName(file: string): string {
  const safe = file.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '_')
  return safe || '_'
}
