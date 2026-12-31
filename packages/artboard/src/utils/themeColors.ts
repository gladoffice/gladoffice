// SPDX-License-Identifier: Apache-2.0
import type { DocTheme, ThemeColorSlot } from '../types'
import { hslToHex as toHex, rgbToHsl as toHsl, type Hsl } from '@gladoffice/ui/swatches'
import { parseColor } from './color'

/** a variation of a theme colour, as PowerPoint names it ("Lighter 40%") */
export interface ThemeShade {
  kind: 'lighter' | 'darker'
  percent: number
}

interface ThemeColorColumn {
  slot: ThemeColorSlot
  /** the theme colour, then its five variations (#rrggbb) */
  colors: string[]
  shades: ThemeShade[]
}

/** PowerPoint's columns: Background 1, Text 1, Background 2, Text 2, Accent 1–6 */
const COLUMNS: readonly ThemeColorSlot[] = [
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
]

const lighter = (...percents: number[]) =>
  percents.map((percent): ThemeShade => ({ kind: 'lighter', percent }))
const darker = (...percents: number[]) =>
  percents.map((percent): ThemeShade => ({ kind: 'darker', percent }))

/** the five variations PowerPoint offers for a colour of this HSL lightness (0–1) */
function shadesFor(l: number): ThemeShade[] {
  if (l <= 0) return lighter(50, 35, 25, 15, 5)
  if (l >= 1) return darker(5, 15, 25, 35, 50)
  if (l < 0.2) return lighter(90, 75, 50, 25, 10)
  if (l > 0.8) return darker(10, 25, 50, 75, 90)
  return [...lighter(80, 60, 40), ...darker(25, 50)]
}

/** PowerPoint's lumMod and lumOff on the colour's HSL lightness */
function shade(hsl: Hsl, { kind, percent }: ThemeShade): string {
  const k = percent / 100
  const l = kind === 'lighter' ? hsl.l * (1 - k) + k : hsl.l * (1 - k)
  return toHex({ ...hsl, l })
}

/** a colour with its HSL hue turned (degrees) and its saturation and lightness moved (−1 to 1) */
export function shiftedHsl(color: string, [h, s, l]: [number, number, number]): string {
  const { r, g, b } = parseColor(color)!
  const hsl = toHsl(r / 255, g / 255, b / 255)
  const share = (v: number) => Math.min(1, Math.max(0, v))
  return toHex({ h: (((hsl.h + h / 360) % 1) + 1) % 1, s: share(hsl.s + s), l: share(hsl.l + l) })
}

/** The colour picker's theme colours: each column's colour and its five variations. */
export function themeColorGrid(theme: DocTheme): ThemeColorColumn[] {
  return COLUMNS.map((slot) => {
    const rgba = parseColor(theme.colors[slot]) ?? { r: 0, g: 0, b: 0, a: 1 }
    const hsl = toHsl(rgba.r / 255, rgba.g / 255, rgba.b / 255)
    const shades = shadesFor(hsl.l)
    return { slot, colors: [toHex(hsl), ...shades.map((s) => shade(hsl, s))], shades }
  })
}
