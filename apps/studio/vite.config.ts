import { defineConfig } from 'vite'

// The page. It is built once into dist/page and served by the studio's own server; nothing here runs a piece.
export default defineConfig({
  root: import.meta.dirname,
  esbuild: { jsx: 'automatic' },
  build: { outDir: 'dist/page', emptyOutDir: true, target: 'es2022', modulePreload: { polyfill: false }, assetsInlineLimit: 0 },
})
