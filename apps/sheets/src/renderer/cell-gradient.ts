// SPDX-License-Identifier: Apache-2.0
// Gradient fills of cells (docs/spec/editors/spreadsheet.md, Gradient fills). The fill is kept on
// the style's `bg` beside its flat color, so whatever replaces or copies the background takes the
// gradient with it.
import type { IStyleData } from '@univerjs/core'
import { normalizeStyleColor, resolveStyleColor } from '@gladoffice/xlsx-gateway/domain/style-color'
import type { GradientFill } from '@gladoffice/xlsx-gateway/domain/style-color'

type Background = NonNullable<IStyleData['bg']>
type Gradient = Omit<GradientFill['gradient'], 'stops'>
type Stops = readonly { position: number; color: string | { theme: number | string } }[]
export type CellGradient = Gradient & { stops: { position: number; color: string }[] }

/// The flat colors gradient cells carry, by which the grid's style cache finds the cells.
export const gradientFlatColors = new Set<string>()

export function gradientBackground(
  gradient: Gradient & { stops: Stops },
  flat?: string,
): Background {
  const stops = gradient.stops
    .map(({ position, color }) => ({
      position,
      color: resolveStyleColor(normalizeStyleColor(color)),
    }))
    .sort((a, b) => a.position - b.position)
  const rgb = flat ?? stops[0]!.color
  gradientFlatColors.add(rgb)
  // Univer keeps a color's `rgb` and `th` and drops any other key; it reads `th` only without `rgb`
  return { rgb, th: { ...gradient, stops } } as object as Background
}

export function gradientOf(background: unknown): CellGradient | undefined {
  const th = (background as { th?: unknown } | null | undefined)?.th
  return typeof th === 'object' && th !== null ? (th as CellGradient) : undefined
}

/// A file's angle is clockwise from left to right, a style sheet's from bottom to top.
/// A gradient from the corners or the middle is shown as its flat color.
export function gradientCss(background: unknown): string | undefined {
  const gradient = gradientOf(background)
  if (!gradient || gradient.type === 'path') return undefined
  const stops = gradient.stops.map(({ position, color }) => `${color} ${position * 100}%`)
  return `linear-gradient(${(gradient.angle ?? 0) + 90}deg,${stops.join(',')})`
}
