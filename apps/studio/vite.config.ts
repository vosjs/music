import { defineConfig } from 'vite'

// The page. It is built once into dist/page and served by the studio's own server; nothing here runs a piece.
export default defineConfig({
  root: import.meta.dirname,
  esbuild: { jsx: 'automatic' },
  // the map of a take is the engine's own, read from its source as the tests and the type check read it
  resolve: { alias: { '@vosjs/music/view': new URL('../../packages/music/src/view/index.ts', import.meta.url).pathname } },
  build: { outDir: 'dist/page', emptyOutDir: true, target: 'es2022', modulePreload: { polyfill: false }, assetsInlineLimit: 0 },
})
