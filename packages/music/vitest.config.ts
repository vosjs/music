import { defineConfig } from 'vitest/config'

// The fast tests: the notation and the pure maths. No browser, no sounds.
export default defineConfig({ test: { include: ['src/**/*.test.ts', 'test/**/*.test.ts'], exclude: ['test/**/*.render.test.ts', 'node_modules/**'] } })
