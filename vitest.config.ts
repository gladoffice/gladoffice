// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { defineConfig } from 'vitest/config'

/// Root aggregation only: each workspace keeps its own environment and
/// resolves fixtures relative to its own directory. `bun run test` still runs
/// per-workspace scripts (including the Rust engine's cargo tests).
export default defineConfig({
  test: {
    projects: ['apps/*/vitest.config.ts', 'packages/*/vitest.config.ts'],
  },
})
