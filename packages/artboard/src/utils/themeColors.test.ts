// SPDX-License-Identifier: Apache-2.0
// The colour picker's theme colours (docs/spec/editors.md, PowerPoint keys, font sizes and
// theme colours).
import { describe, expect, it } from 'vitest'
import { OFFICE_THEME } from './theme'
import { themeColorGrid } from './themeColors'

describe('theme colours', () => {
  it("theme colours have PowerPoint's tints and shades", () => {
    const grid = themeColorGrid(OFFICE_THEME)
    // PowerPoint's columns: Background 1, Text 1, Background 2, Text 2, Accent 1–6
    expect(grid.map((c) => c.slot)).toEqual([
      'lt1',
      'dk1',
      'lt2',
      'dk2',
      'accent1',
      'accent2',
      'accent3',
      'accent4',
      'accent5',
      'accent6',
    ])
    const column = (slot: string) => grid.find((c) => c.slot === slot)!
    // the base colour, then its five variations
    expect(column('accent1').colors).toEqual([
      '#4472c4',
      '#dae3f3',
      '#b4c7e7',
      '#8faadc',
      '#2f5597',
      '#203864',
    ])
    expect(column('accent1').shades).toEqual([
      { kind: 'lighter', percent: 80 },
      { kind: 'lighter', percent: 60 },
      { kind: 'lighter', percent: 40 },
      { kind: 'darker', percent: 25 },
      { kind: 'darker', percent: 50 },
    ])
    expect(column('lt1').colors).toEqual([
      '#ffffff',
      '#f2f2f2',
      '#d9d9d9',
      '#bfbfbf',
      '#a6a6a6',
      '#808080',
    ])
    expect(column('dk1').colors).toEqual([
      '#000000',
      '#808080',
      '#595959',
      '#404040',
      '#262626',
      '#0d0d0d',
    ])
    // Text 2 (#44546a) is a mid colour: lighter 80, 60, 40 %, darker 25, 50 %
    expect(column('dk2').colors).toEqual([
      '#44546a',
      '#d6dce5',
      '#adb9ca',
      '#8497b0',
      '#333f50',
      '#222a35',
    ])
    // Background 2 (#e7e6e6) is light: darker 10, 25, 50, 75, 90 %. Office's own swatches
    // differ by a unit or two in a channel here (its lightness is not a float)
    const office = ['#e7e6e6', '#d0cece', '#aeaaaa', '#757171', '#3a3838', '#161616']
    const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
    column('lt2').colors.forEach((color, i) =>
      channels(color).forEach((v, c) =>
        expect(Math.abs(v - channels(office[i]!)[c]!)).toBeLessThanOrEqual(2),
      ),
    )
  })
})
