// SPDX-License-Identifier: Apache-2.0
// The exported runtime's budget is measured as it ships (docs/spec/motion.md, 9, Budgets).
import { describe, expect, it } from 'vitest'
import { RUNTIME_BUDGET, runtimeSize } from './runtime-size'

describe('the exported runtime budget', () => {
  it('the runtime is measured minified with esbuild, then gzipped, within 14 KB', async () => {
    const { minified, unminified } = await runtimeSize()
    // minified: well below the source as toString() gives it in an unminified build
    expect(minified).toBeLessThan(unminified * 0.9)
    expect(RUNTIME_BUDGET).toBe(14336)
    expect(minified).toBeLessThan(RUNTIME_BUDGET)
  })
})
