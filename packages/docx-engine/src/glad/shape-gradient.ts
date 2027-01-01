// SPDX-License-Identifier: Apache-2.0
// Linear gradient fills of shapes, for display (docs/spec/docs-word-fidelity.md, 7, Shape fills)
import { colorNodeHex, solidFillAlpha } from '../parse-drawing-geometry'
import { vmlColorHex, vmlFraction, vmlGradient } from '../parse-vml'
import type { ThemeColors } from '../types'
import { attrsOf, childrenOf, findChild, nameOf, type XNode } from '../xml-utils'

export interface ShapeGradient {
  /** the one colour the shape has without the gradient: another one there replaces it */
  of: string
  /** degrees clockwise from pointing right */
  angle: number
  /** the angle is that of a square stretched to the shape (a:lin scaled) */
  scaled?: true
  /** in order, `at` 0 to 1 */
  stops: { at: number; hex: string; alpha?: number }[]
}

/** an a:gradFill with an a:lin; path gradients keep the one colour */
export function shapeGradient(
  spPr: XNode,
  of: string,
  theme?: ThemeColors | null,
): ShapeGradient | undefined {
  const fill = findChild(spPr, 'a:gradFill')
  const lin = findChild(fill ?? {}, 'a:lin')
  if (!fill || !lin) return undefined
  const stops = childrenOf(findChild(fill, 'a:gsLst') ?? {})
    .filter((n) => nameOf(n) === 'a:gs')
    .flatMap((gs) => {
      const at = Number(attrsOf(gs)['pos']) / 100000
      const hex = colorNodeHex(gs, theme)
      const alpha = solidFillAlpha(gs)
      if (!hex || !(at >= 0 && at <= 1)) return []
      return [{ at, hex, ...(alpha !== undefined ? { alpha } : {}) }]
    })
    .sort((a, b) => a.at - b.at)
  if (stops.length < 2) return undefined
  const { ang, scaled } = attrsOf(lin)
  return {
    of,
    angle: (Number(ang) || 0) / 60000,
    ...(/^(1|true)$/.test(scaled ?? '') ? { scaled: true } : {}),
    stops,
  }
}

/** color2, which can be a lighter or darker shade of the first colour */
function secondColor(value: string | undefined, first: string): string | undefined {
  const shade = /^fill\s+(lighten|darken)\((\d+)\)/.exec(value ?? '')
  if (!shade) return vmlColorHex(value)
  const part = Math.min(255, Number(shade[2])) / 255
  const rest = shade[1] === 'lighten' ? 255 * (1 - part) : 0
  return [0, 2, 4]
    .map((i) => Math.round(parseInt(first.slice(i, i + 2), 16) * part + rest))
    .map((c) => c.toString(16).padStart(2, '0').toUpperCase())
    .join('')
}

/** the v:fill of a VML shape whose fillcolor is `of`: how clear it is, and its gradient */
export function vmlShapeFill(
  shape: XNode,
  of: string,
): { fillAlpha?: number; gradient?: ShapeGradient } {
  const fill = attrsOf(findChild(shape, 'v:fill') ?? {})
  const opacity = vmlFraction(fill['opacity'])
  const clear = opacity !== undefined && opacity >= 0 && opacity < 1 ? { fillAlpha: opacity } : {}
  const second = secondColor(fill['color2'], of)
  if (fill['type'] !== 'gradient' || !second) return clear
  // `colors` lies between the first colour (0) and the second (1)
  const between = (fill['colors'] ?? '').split(';').flatMap((entry) => {
    const [at, color] = entry.trim().split(/\s+/)
    const [t, hex] = [vmlFraction(at), vmlColorHex(color)]
    return t !== undefined && hex && t > 0 && t < 1 ? [{ t, hex }] : []
  })
  const ends = vmlGradient(fill).stops
  const stops = ends.flatMap(([at, color], i) => {
    const next = ends[i + 1]
    const inner = next
      ? between.map(({ t, hex }) => ({
          at: at + (next[0] - at) * (next[1] === 2 ? t : 1 - t),
          hex,
        }))
      : []
    return [{ at, hex: color === 1 ? of : second }, ...inner.sort((a, b) => a.at - b.at)]
  })
  return { ...clear, gradient: { of, angle: 90 - (Number(fill['angle']) || 0), stops } }
}
