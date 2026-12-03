// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import { layoutScore, type LayoutFeatures, type LayoutValues } from '../src/items/layout'
import type { ItemOption } from '../src/items/types'
import { readJson } from '../tools/lib/data'
import { checkLayout } from '../tools/lib/item-checks'

const options = readJson<ItemOption<LayoutValues>[]>('data/items/layout.json')
const airy: LayoutValues = {
  density: 'sparse',
  align: 'center',
  whitespace: 0.8,
  grid: 'free',
  pictureShare: 0.2,
}
const sparseCentred: LayoutFeatures = {
  density: 4,
  textDensity: 60,
  align: 'center',
  whitespace: 0.62,
  grid: 0.27,
  pictureShare: 0.2,
}
const denseLeft: LayoutFeatures = {
  density: 57,
  textDensity: 850,
  align: 'left',
  whitespace: 0.25,
  grid: 0.55,
  pictureShare: 0.9,
}

describe('layout library', () => {
  // twelve, masonry since 2026-11-12 and honeycomb since 2026-12-02 (stylepick.md §3)
  test('fourteen options that pass the checker', () => {
    expect(options).toHaveLength(14)
    expect(options.at(-1)?.id).toBe('honeycomb')
    const bad: string[] = []
    for (const o of options) checkLayout(o.values, (m) => bad.push(`${o.id}: ${m}`))
    expect(bad).toEqual([])
  })

  test('a template matching the option scores higher than one matching nothing', () => {
    expect(layoutScore(sparseCentred, airy)).toBeGreaterThan(layoutScore(denseLeft, airy))
  })

  test('scores stay within 0–1, also outside the calibration range', () => {
    const extreme: LayoutFeatures = {
      density: 900,
      textDensity: 9000,
      align: 'mixed',
      whitespace: 0,
      grid: 1,
      pictureShare: 1,
    }
    for (const f of [sparseCentred, denseLeft, extreme]) {
      const s = layoutScore(f, airy)
      expect(s).toBeGreaterThanOrEqual(0)
      expect(s).toBeLessThanOrEqual(1)
    }
  })

  test('the checker rejects an unknown density and a share out of range', () => {
    const bad: string[] = []
    checkLayout({ ...airy, density: 'packed', pictureShare: 1.5 }, (m) => bad.push(m))
    expect(bad).toEqual(['unknown density packed', 'pictureShare out of 0–1'])
  })
})
