import { defineConfig } from 'vitest/config'

// The fast tests: the notation and the pure maths. No browser, no sounds. A test that evaluates every example
// of the skill, or every piece of a corpus, takes seconds here and several times that on a CI runner.
export default defineConfig({ test: { include: ['src/**/*.test.ts', 'test/**/*.test.ts'], exclude: ['test/**/*.render.test.ts', 'node_modules/**'], testTimeout: 60_000 } })
