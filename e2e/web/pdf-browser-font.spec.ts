// SPDX-License-Identifier: Apache-2.0
// Adapted from the imported gladoffice-pdf browser suite (cb677b18).
import { resolve } from 'node:path'
import { repoRoot } from './helpers'
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { browserFont } from '../../apps/pdf/src/engine/fonts/browserFont'

test('loads an embedded font missing OS/2 with its original glyph metrics', async ({ page }) => {
  const original = new Uint8Array(
    readFileSync(resolve(repoRoot, 'apps/pdf/tests/fixtures/fonts/NotoSansSC-Test.ttf')),
  )
  const subset = original.slice()
  const view = new DataView(subset.buffer)
  const count = view.getUint16(4)
  for (let i = 0; i < count; i++) {
    const offset = 12 + 16 * i
    if (String.fromCharCode(...subset.subarray(offset, offset + 4)) !== 'OS/2') continue
    subset.copyWithin(offset, offset + 16, 12 + 16 * count)
    view.setUint16(4, count - 1)
    break
  }
  const repaired = browserFont(subset)
  expect(repaired).not.toBe(subset)
  expect(browserFont(original)).toBe(original)
  await page.goto('/')
  const widths = await page.evaluate(
    async ({ source, fixed }) => {
      const a = await new FontFace('OriginalSubset', new Uint8Array(source)).load()
      const b = await new FontFace('RepairedSubset', new Uint8Array(fixed)).load()
      document.fonts.add(a)
      document.fonts.add(b)
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.font = '20px OriginalSubset'
      const before = ctx.measureText('Hello 中文').width
      ctx.font = '20px RepairedSubset'
      return [before, ctx.measureText('Hello 中文').width]
    },
    { source: Array.from(original), fixed: Array.from(repaired) },
  )
  expect(widths[0]).toBeGreaterThan(0)
  expect(widths[1]).toBeCloseTo(widths[0]!, 4)
})
