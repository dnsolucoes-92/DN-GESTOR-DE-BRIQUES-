import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'tests/db/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
  },
})
