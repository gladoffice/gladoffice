import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 60000,
    // the MCP suites load every op catalog in beforeAll (the docs one takes 15 s on a loaded machine)
    hookTimeout: 60000,
  },
})
