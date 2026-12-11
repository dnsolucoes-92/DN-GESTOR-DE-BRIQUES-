import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'tests/db/**/*.test.ts', 'supabase/functions/_shared/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
  },
})
