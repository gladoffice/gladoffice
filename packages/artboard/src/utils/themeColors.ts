// SPDX-License-Identifier: Apache-2.0
import type { DocTheme, ThemeColorSlot } from '../types'
import { parseColor } from './color'

/** a variation of a theme colour, as PowerPoint names it ("Lighter 40%") */
export interface ThemeShade {
  kind: 'lighter' | 'darker'
  percent: number
}

export interface ThemeColorColumn {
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

type Hsl = { h: number; s: number; l: number }

function toHsl(r: number, g: number, b: number): Hsl {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h =
    max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: h / 6, s, l }
}

function channel(p: number, q: number, t: number): number {
  if (t < 0) t += 1
  if (t > 1) t -= 1
  if (t < 1 / 6) return p + (q - p) * 6 * t
  if (t < 1 / 2) return q
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
  return p
}

/** #rrggbb */
function toHex({ h, s, l }: Hsl): string {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const rgb = s === 0 ? [l, l, l] : [h + 1 / 3, h, h - 1 / 3].map((t) => channel(p, q, t))
  return `#${rgb
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

/** PowerPoint's lumMod and lumOff on the colour's HSL lightness */
function shade(hsl: Hsl, { kind, percent }: ThemeShade): string {
  const k = percent / 100
  const l = kind === 'lighter' ? hsl.l * (1 - k) + k : hsl.l * (1 - k)
  return toHex({ ...hsl, l })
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
