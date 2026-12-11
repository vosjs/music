#!/usr/bin/env node
// The installed command: vos-music.
import { main } from './main.ts'

process.exitCode = await main(process.argv.slice(2))
