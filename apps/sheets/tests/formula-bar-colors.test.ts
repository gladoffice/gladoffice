// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, UI consistency: the formula bar follows the theme and its text reads.
import { readFileSync } from 'node:fs'
import { ColorKit } from '@univerjs/core'
import { greenTheme } from '@univerjs/themes'
import { expect, it } from 'vitest'

import { readableOn } from '../src/renderer/formula-bar-colors'

const tokens = readFileSync(
  new URL('../../../packages/ui/src/tokens.css', import.meta.url),
  'utf8',
).split("[data-theme='dark'] {")
const token = (block: string, name: string) =>
  new RegExp(`\\n  ${name}: (#[0-9a-f]+);`).exec(block)![1]!
const themes = [tokens[0]!, tokens[1]!].map((block) => ({
  surface: token(block, '--surface'),
  text: token(block, '--text'),
}))
const [light, dark] = themes as [(typeof themes)[0], (typeof themes)[0]]

it('every text colour of the formula bar reads on its surface in both themes', () => {
  const palette = Object.values(greenTheme).flatMap((entry) =>
    typeof entry === 'string' ? [entry] : Object.values(entry as Record<string, string>),
  )
  const colors = palette.filter((color) => new ColorKit(color).isValid)
  expect(colors.length).toBeGreaterThan(50)
  for (const { surface, text } of themes)
    for (const color of [...colors, '#ffff00', '#0000ff', 'rgb(0,0,0)', 'white'])
      expect(
        ColorKit.getContrastRatio(readableOn(surface, text, color), surface),
        `${color} on ${surface}`,
      ).toBeGreaterThanOrEqual(4.5)
})

it('the formula bar keeps a colour that reads and shows plain text in the text colour', () => {
  expect(readableOn(light.surface, light.text, '#000000')).toBe('#000000')
  expect(readableOn(light.surface, light.text, '#C00000')).toBe('#C00000')
  expect(readableOn(dark.surface, dark.text, '#FFFF00')).toBe('#FFFF00')
  expect(new ColorKit(readableOn(dark.surface, dark.text, '#000000')).toHexString()).toBe(dark.text)
  expect(new ColorKit(readableOn(light.surface, light.text, '#ffffff')).toHexString()).toBe(
    light.text,
  )
})

it('the formula bar caret and selection show in the dark theme, a hidden caret stays hidden', () => {
  const { r, g, b } = new ColorKit(dark.text).toRgb()
  const shown = (color: string) => readableOn(dark.surface, dark.text, color)
  expect(shown('rgba(0, 0, 0, 1)')).toBe(`rgb(${r},${g},${b})`)
  expect(shown('rgba(0, 0, 0, 0.2)')).toBe(`rgba(${r},${g},${b},0.2)`)
  expect(new ColorKit(shown('rgba(0, 0, 0, 0)')).toRgb().a).toBe(0)
})

it('the system selection colour is a tint, so the formula bar text under it reads', () => {
  for (const { surface, text } of themes) {
    expect(readableOn(surface, text, 'rgba(0, 68, 204, 0.8)')).toBe('rgba(0,68,204,0.3)')
    expect(readableOn(surface, text, 'rgba(0, 68, 204, 0.2)')).toBe('rgba(0,68,204,0.2)')
  }
})
