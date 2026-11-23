// SPDX-License-Identifier: Apache-2.0
// The exported runtime's budget is measured as it ships (docs/spec/motion.md, 9, Budgets).
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { LENS_SOURCE } from './lens'
import { RUNTIME_BUDGET, runtimeSize } from './runtime-size'
import { segmentText } from './segment'
import { SHADER_SOURCE } from './shader'

describe('the exported runtime budget', () => {
  it('the runtime is measured minified with esbuild, then gzipped, within 14 KB', async () => {
    const { minified, unminified } = await runtimeSize()
    // minified: well below the source as toString() gives it in an unminified build
    expect(minified).toBeLessThan(unminified * 0.9)
    expect(RUNTIME_BUDGET).toBe(14336)
    expect(minified).toBeLessThan(RUNTIME_BUDGET)
  })

  // the batches' budget tests (motion/build-batches.md 9.9, 9.12, 9.14), measured as it ships
  it('the runtime fits the 14 KB budget', async () => {
    expect((await runtimeSize()).minified).toBeLessThan(RUNTIME_BUDGET)
  })

  it('the runtime fits the 14 KB budget; the shader and the lens have their own', async () => {
    expect((await runtimeSize()).minified).toBeLessThan(RUNTIME_BUDGET)
    expect(gzipSync(SHADER_SOURCE).length).toBeLessThan(3 * 1024)
    expect(gzipSync(LENS_SOURCE).length).toBeLessThan(3 * 1024)
    // the shader and the lens run on their own: serialised, they rebuild
    expect(typeof new Function(`return (${SHADER_SOURCE})`)()().still).toBe('function')
    expect(typeof new Function(`return (${LENS_SOURCE})`)()(segmentText).mount).toBe('function')
  })
})
