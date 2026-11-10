import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // no test reaches the GladOffice apps running on this machine
    setupFiles: ['tests/isolate-endpoints.ts'],
    testTimeout: 60000,
    // the MCP suites load every op catalog in beforeAll (the docs one takes 15 s on a loaded machine)
    hookTimeout: 60000,
  },
})
