// Which sound files a directory holds (Node only: everything else about the sounds is read from the manifests).
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { HasFile } from './samples.ts'

/** which of the set's files a directory holds: the `has` of a SampleMap that plays from disk */
export const filesIn = (dir: string): HasFile => (path) => existsSync(join(dir, path))
