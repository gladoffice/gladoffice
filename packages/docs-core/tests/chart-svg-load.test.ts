// SPDX-License-Identifier: Apache-2.0
// The chart preview's drawing loads on first use (protected-render/chart-svg.ts,
// docs-word-fidelity.md, Budgets), so it may be the first of the editor's modules a page
// or a test evaluates. It must stand outside the editor's import cycle (protected-render ↔
// extensions), or a fresh module graph reads a binding before it is initialised.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const dir = join(import.meta.dirname, '../src/editor/protected-render')
const imports = (file: string) =>
  [...readFileSync(join(dir, file), 'utf8').matchAll(/^import[^'"]*['"]([^'"]+)['"]/gm)]
    .filter((m) => !/^import type /.test(m[0]))
    .map((m) => m[1]!)

describe('chart drawing module', () => {
  it('the chart drawing loads first in a fresh module graph', async () => {
    const { drawChartSvg } = await import('../src/editor/protected-render/chart-svg')
    expect(typeof drawChartSvg).toBe('function')
  })

  it('the chart drawing modules import nothing from the editor extensions', () => {
    for (const file of ['chart.ts', 'chart-axes.ts', 'chart-plots.ts', 'chart-svg.ts'])
      expect(
        imports(file).filter((p) => /extensions|protected-render$/.test(p)),
        file,
      ).toEqual([])
  })
})
