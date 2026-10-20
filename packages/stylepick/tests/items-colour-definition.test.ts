// SPDX-License-Identifier: Apache-2.0
// From-style colours come from the style definition's authored swatch, not the photos.
import { describe, expect, it } from 'vitest'
import { contrast, hexToOklch } from '../src/core/color'
import { colourFromDefinition } from '../src/items/colour'
import type { ColourValues } from '../src/items/colour'
import type { ItemOption } from '../src/items/types'
import { readJson } from '../tools/lib/data'

const hue = (hex: string) => hexToOklch(hex)[2]
const near = (a: number, b: number, d = 20) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) < d

describe('colours from the style definition', () => {
  it('give De Stijl pure red, yellow and blue, black text on white', () => {
    const v = colourFromDefinition('de-stijl', [
      '#F5F3EE',
      '#1A1A1A',
      '#D3262B',
      '#1F4FA0',
      '#F2C832',
    ]).values.light
    expect(v.ground).toBe('#F5F3EE')
    expect(v.text).toBe('#1A1A1A')
    const chromatic = [v.primary, v.accent, v.accent2].map((h) => h.toUpperCase())
    expect(chromatic).toEqual(expect.arrayContaining(['#D3262B', '#1F4FA0', '#F2C832']))
  })

  it('take a dark colour the swatch names as the dark ground (ukiyo-e Prussian blue)', () => {
    const v = colourFromDefinition('ukiyo-e', [
      '#F1E7D0',
      '#1F3A5F',
      '#C5562E',
      '#6B8F71',
      '#2B2622',
    ]).values.dark
    expect(v.ground).toBe('#1F3A5F')
    expect(near(hue(v.surface), hue('#1F3A5F'))).toBe(true)
  })

  it('give a dark-led style its own darkest colour as the dark ground (record label near-black)', () => {
    const swatch = ['#111111', '#EDEBE6', '#E4412B', '#6B6B6B']
    expect(
      colourFromDefinition('prof-record-label', swatch, { darkLed: true }).values.dark.ground,
    ).toBe('#111111')
    const shipped = readJson<ItemOption<ColourValues>[]>('data/items/style-colours.json').find(
      (o) => o.id === 'from-style:prof-record-label',
    )!
    expect(shipped.values.dark.ground.toUpperCase()).toBe('#111111')
  })

  it('keep the dark set neutral for a style without colour (ink wash)', () => {
    const v = colourFromDefinition('ink-wash', ['#F4F1EA', '#2B2B2B', '#767373', '#5E5C5C'])
    for (const role of ['ground', 'surface', 'text'] as const)
      expect(hexToOklch(v.values.dark[role])[1], role).toBeLessThan(0.012)
  })

  it('keep the primary readable and every set readable', () => {
    const all = readJson<ItemOption<ColourValues>[]>('data/items/style-colours.json')
    const bad = all.filter(({ values: v }) =>
      (['light', 'dark'] as const).some(
        (s) =>
          contrast(v[s].text, v[s].ground) < 4.5 ||
          contrast(v[s].muted, v[s].ground) < 3 ||
          contrast(v[s].primary, v[s].ground) < 3,
      ),
    )
    expect(bad.map((o) => o.id)).toEqual([])
  })

  it('are what the shipped style colours hold', () => {
    const shipped = new Map(
      readJson<ItemOption<ColourValues>[]>('data/items/style-colours.json').map((o) => [
        o.id,
        o.values,
      ]),
    )
    const bauhaus = shipped.get('from-style:bauhaus')!.light
    expect(near(hue(bauhaus.primary), hue('#D2342A'))).toBe(true)
    expect([bauhaus.accent, bauhaus.accent2].map((h) => h.toUpperCase())).toEqual(
      expect.arrayContaining(['#F2C12E', '#1F4E9C']),
    )
  })
})
