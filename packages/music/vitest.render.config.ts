import { defineConfig } from 'vitest/config'

// The render tests: a headless browser and the sounds directory ($VOS_MUSIC_SOUNDS). One at a time, since
// each launches a browser and a render uses every core it gets.
export default defineConfig({ test: { include: ['test/**/*.render.test.ts'], testTimeout: 600_000, hookTimeout: 120_000, fileParallelism: false } })
