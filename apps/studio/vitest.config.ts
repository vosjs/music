import { defineConfig } from 'vitest/config'

// The pure parts: the map from events, the line that says what changed, the host check, the path guard, the
// cache key. No browser and no sounds; the whole studio end to end is `pnpm smoke`.
const music = (name: string) => new URL(`../../packages/music/src/${name}/index.ts`, import.meta.url).pathname
export default defineConfig({
  resolve: { alias: { '@vosjs/music/node': music('node'), '@vosjs/music/checks': music('checks'), '@vosjs/music/pattern': music('pattern'), '@vosjs/music/master': music('master'), '@vosjs/music/view': music('view') } },
  test: { include: ['src/**/*.test.ts'], testTimeout: 60_000 },
})
