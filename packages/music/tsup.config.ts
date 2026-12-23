import { defineConfig } from 'tsup'
import { PAGE_BUNDLE } from './src/node/bundle.ts'

export default defineConfig([
  {
    entry: {
      index: 'src/index.ts',
      'pattern/index': 'src/pattern/index.ts',
      'voice/index': 'src/voice/index.ts',
      'master/index': 'src/master/index.ts',
      'sounds/index': 'src/sounds/index.ts',
      'node/index': 'src/node/index.ts',
      'checks/index': 'src/checks/index.ts',
      'view/index': 'src/view/index.ts',
      'match/index': 'src/match/index.ts',
      // a piece planned and built in a page (browser only: it imports the voice engine and its worklets)
      'live/index': 'src/live/index.ts',
      // the installed command (package.json bin): its first line names node, and the build keeps it
      cli: 'src/cli/bin.ts',
      'cli/index': 'src/cli/index.ts',
    },
    format: ['esm'],
    dts: true,
    clean: true,
    sourcemap: true,
    target: 'es2022',
    splitting: true,
    external: ['playwright', 'esbuild'],
  },
  // The render page's script, which the Node renderer serves. Its options are part of the sound
  // (see src/node/bundle.ts): never minify it and never keep names.
  {
    entry: { 'voice-page': 'src/voice/browser.ts' },
    format: ['iife'],
    outExtension: () => ({ js: '.js' }),
    target: PAGE_BUNDLE.target,
    minify: false,
    keepNames: false,
    sourcemap: false,
    dts: false,
    clean: false,
  },
])
