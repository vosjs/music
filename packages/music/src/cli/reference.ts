// The reference track itself: download the audio a card was measured from, so it can be read bar by bar.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fetchVerdict, isInside, isSlug, referenceHome, REFERENCE_ENV, trackRecord, type TrackRecord } from '../reference/fetch.ts'
import { packageFile, read, typed, usage, type Command } from './command.ts'

/** the checkout the package sits in: the nearest folder above it that holds .git, else the package itself */
function repoRoot(): string {
  const dir = packageFile()
  for (let up = dir; dirname(up) !== up; up = dirname(up)) if (existsSync(join(up, '.git'))) return up
  return dir
}

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

export const reference: Command = {
  name: 'reference',
  summary: "download a reference card's track (CC0 only) to read it bar by bar",
  usage: ['fetch <slug> [<slug> ...] [--dir <folder>]', 'where [--dir <folder>]'],
  help: `fetch  downloads the track of each named card from the card's own sourceUrl into <folder>/tracks/<slug>/,
       with track.json beside it: title, artist, licence, a SHA-256 of the bytes and the card's beat grid.
       Only a track whose card says CC0 is fetched; anything else is refused with the reason. A track
       already there with the bytes its track.json names is left alone.
where  prints the folder and the tracks fetched into it.

The folder is --dir, else $${REFERENCE_ENV}, else ~/vos-music-reference, and never inside the repository the
package sits in: audio is not kept in git.`,
  async run(args, at) {
    const { opt, positional: [cmd, ...slugs] } = read(args, ['--dir'])
    if ((cmd !== 'fetch' && cmd !== 'where') || (cmd === 'fetch' && !slugs.length)) { console.error(usage(reference, at)); return 2 }

    const home = opt('--dir') ? typed(at, opt('--dir')!) : referenceHome()
    if (isInside(home, repoRoot())) {
      console.error(`${home} is inside this repository. Reference audio is never kept in the repository: name a folder outside it with --dir or ${REFERENCE_ENV}.`)
      return 1
    }

    if (cmd === 'where') {
      const tracks = join(home, 'tracks')
      const have = existsSync(tracks) ? readdirSync(tracks).filter((s) => existsSync(join(tracks, s, 'track.json'))).sort() : []
      console.log(home)
      console.log(have.length ? `fetched: ${have.join(', ')}` : 'no track fetched yet')
      return 0
    }

    const CARDS = packageFile('reference', 'cards')
    let refused = 0
    for (const slug of slugs) {
      const cardPath = join(CARDS, `${slug}.json`)
      const raw = isSlug(slug) && existsSync(cardPath) ? JSON.parse(readFileSync(cardPath, 'utf8')) as unknown : undefined
      const v = fetchVerdict(slug, raw)
      if (!v.ok) { console.error(`${slug}: not fetched. ${v.reason}`); refused++; continue }
      const dir = join(home, 'tracks', slug)
      const out = join(dir, v.file), recordPath = join(dir, 'track.json')
      if (existsSync(out) && existsSync(recordPath)) {
        const had = JSON.parse(readFileSync(recordPath, 'utf8')) as TrackRecord
        if (had.sha256 === sha(readFileSync(out))) { console.log(`${slug}: already there (${out})`); continue }
      }
      const res = await fetch(v.url, { headers: { 'user-agent': 'vos-music-reference' } }).catch((e: unknown) => e as Error)
      if (res instanceof Error || !res.ok) { console.error(`${slug}: not fetched. ${v.url} answered ${res instanceof Error ? String(res.cause ?? res.message) : `status ${res.status}`}`); refused++; continue }
      const body = Buffer.from(await res.arrayBuffer())
      const type = res.headers.get('content-type') ?? ''
      if (!body.length || (type && !type.startsWith('audio/') && type !== 'application/octet-stream')) { console.error(`${slug}: not fetched. ${v.url} did not answer with audio (${type || 'no content type'}, ${body.length} bytes)`); refused++; continue }
      mkdirSync(dir, { recursive: true })
      writeFileSync(`${out}.part`, body)
      renameSync(`${out}.part`, out)
      writeFileSync(recordPath, JSON.stringify(trackRecord(v.card, v.file, body.length, sha(body)), null, 1) + '\n')
      const c = v.card
      console.log(`${slug}: "${c.title}" by ${c.artist} (${c.licence}), ${(body.length / 1e6).toFixed(1)} MB, ${c.analysis.grid.bars} bars at ${Math.round(c.analysis.grid.bpm * 10) / 10} BPM -> ${out}`)
      for (const caveat of c.caveats) console.log(`  caveat: ${caveat}`)
    }
    if (slugs.length > refused) console.log('next: read a track from its stems and print its bar map with skills/vos-compose/tools/reftrack (see its README.md)')
    return refused ? 1 : 0
  },
}
