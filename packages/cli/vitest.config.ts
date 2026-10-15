import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 60000,
    // a decision key in the shell never reaches a real endpoint (docs/spec/ai.md)
    env: { GLADOFFICE_DECISIONS: 'rules' },
  },
})
