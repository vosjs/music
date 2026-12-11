// Fetching a reference track: which tracks may be downloaded, and where they are kept.
//
// A card is the index a reference is chosen from. The track itself is what a producer reads (its stems,
// bar by bar), so it has to be on the machine. Only a track whose card says CC0 is ever downloaded, and
// never into this repository: the audio lives in a folder of the user's, $VOS_MUSIC_REFERENCE.
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { cardProblems, type ReferenceCard } from './cards.ts'

/** the variable that names the folder reference tracks, their readings and the tools environment are kept in */
export const REFERENCE_ENV = 'VOS_MUSIC_REFERENCE'

/** that folder: $VOS_MUSIC_REFERENCE, else ~/vos-music-reference */
export function referenceHome(env: Record<string, string | undefined> = process.env, home: string = homedir()): string {
  const named = env[REFERENCE_ENV]
  if (!named) return join(home, 'vos-music-reference')
  return resolve(named.startsWith('~/') ? join(home, named.slice(2)) : named)
}

/** true when `dir` is `root` or lies under it */
export function isInside(dir: string, root: string): boolean {
  const rel = relative(resolve(root), resolve(dir))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/** a card's slug as a file name: lower-case words joined by hyphens, nothing that could leave a folder */
export const isSlug = (slug: string): boolean => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)

const AUDIO = ['.mp3', '.wav', '.flac', '.ogg']

export type FetchVerdict =
  | { ok: true; card: ReferenceCard; url: string; file: string }
  | { ok: false; reason: string }

/** Whether the track of a card may be downloaded, and from where. `raw` is the card file as parsed JSON, or
 *  undefined when there is no card of that name. Every refusal says why. */
export function fetchVerdict(slug: string, raw: unknown): FetchVerdict {
  if (!isSlug(slug)) return { ok: false, reason: `"${slug}" is not a card's name` }
  if (raw === undefined) return { ok: false, reason: `there is no card named ${slug}. A card exists for a CC0 track alone, and only a card's track is fetched: list them with \`cards\`` }
  if (!raw || typeof raw !== 'object') return { ok: false, reason: `the card ${slug} is not a card` }
  const c = raw as Record<string, unknown>
  if (c.licence !== 'CC0') return { ok: false, reason: `"${String(c.title ?? slug)}" is under ${JSON.stringify(c.licence ?? 'no stated licence')}, not CC0. Only a CC0 track is fetched, read and written down: choose another card` }
  const problems = cardProblems(raw)
  if (problems.length) return { ok: false, reason: `the card ${slug} does not hold up (${problems[0]}), so its licence line cannot be trusted` }
  const card = raw as ReferenceCard
  if (card.slug !== slug) return { ok: false, reason: `the card file ${slug} describes ${card.slug}` }
  let url: URL
  try { url = new URL(card.sourceUrl) } catch { return { ok: false, reason: `the card ${slug} gives no address for its audio` } }
  const ext = AUDIO.find((e) => url.pathname.toLowerCase().endsWith(e))
  if (url.protocol !== 'https:' || !ext) return { ok: false, reason: `the card ${slug} names ${card.sourceUrl}, which is not an https address of an audio file` }
  return { ok: true, card, url: url.href, file: `${slug}${ext}` }
}

/** what is written beside a fetched track (track.json): who made it, its licence, and the card's own beat
 *  grid, which the reading tools lay their bars on */
export type TrackRecord = {
  slug: string
  title: string
  artist: string
  licence: 'CC0'
  sourceUrl: string
  file: string
  bytes: number
  sha256: string
  grid: { bpm: number; barSeconds: number; firstDownbeatSeconds: number; bars: number }
  analysedSeconds: number
  durationSeconds: number
  caveats: string[]
}

export function trackRecord(card: ReferenceCard, file: string, bytes: number, sha256: string): TrackRecord {
  const g = card.analysis.grid
  return {
    slug: card.slug, title: card.title, artist: card.artist, licence: card.licence, sourceUrl: card.sourceUrl, file, bytes, sha256,
    grid: { bpm: g.bpm, barSeconds: g.barSeconds, firstDownbeatSeconds: g.firstDownbeatSeconds, bars: g.bars },
    analysedSeconds: card.analysis.analysedSeconds, durationSeconds: card.durationSeconds, caveats: card.caveats,
  }
}
