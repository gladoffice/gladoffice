// SPDX-License-Identifier: Apache-2.0
// The shadow of a shape or picture, for display (docs/spec/docs-word-fidelity.md, 7, Shadows)
import { colorNodeHex, solidFillAlpha } from '../parse-drawing-geometry'
import { vmlColorHex, vmlFraction, vmlLengthPx } from '../parse-vml'
import type { ThemeColors } from '../types'
import { attrsOf, findChild, xmlParser, type XNode } from '../xml-utils'

export interface ShapeShadow {
  xPx: number
  yPx: number
  blurPx: number
  hex: string
  alpha?: number
  /** a:glow: blurPx is how far it reaches, and it is full in colour near the shape */
  glow?: true
}

/** a:outerShdw of a wps:spPr or pic:spPr, or else its a:glow, a shadow that falls nowhere; one that
 *  is scaled or slanted is another shape */
export function shapeShadow(spPr: XNode, theme?: ThemeColors | null): ShapeShadow | undefined {
  const effects = findChild(spPr, 'a:effectLst') ?? {}
  const node = findChild(effects, 'a:outerShdw') ?? findChild(effects, 'a:glow')
  const hex = colorNodeHex(node, theme)
  if (!node || !hex) return undefined
  const a = attrsOf(node)
  if (['sx', 'sy', 'kx', 'ky'].some((name) => a[name] !== undefined)) return undefined
  const turn = ((Number(a['dir']) || 0) / 60000 / 180) * Math.PI
  const dist = (Number(a['dist']) || 0) / 9525
  const alpha = solidFillAlpha(node)
  return {
    xPx: dist * Math.cos(turn),
    yPx: dist * Math.sin(turn),
    blurPx: (Number(a['blurRad'] ?? a['rad']) || 0) / 9525,
    hex,
    ...(alpha !== undefined ? { alpha } : {}),
    ...(a['rad'] ? { glow: true } : {}),
  }
}

/** the same of a picture, from its drawing's XML */
export function pictureShadow(xml: string, theme?: ThemeColors | null): ShapeShadow | undefined {
  const spPr = /<pic:spPr[^>]*>[\s\S]*?<\/pic:spPr>/.exec(xml)?.[0]
  if (!spPr || !/<a:(?:outerShdw|glow)\b/.test(spPr)) return undefined
  return shapeShadow((xmlParser.parse(spPr) as XNode[])[0]!, theme)
}

/** the shape a picture is cut to, of those with round corners */
export function pictureCorners(xml: string): number | 'ellipse' | undefined {
  const spPr = /<pic:spPr[^>]*>[\s\S]*?<\/pic:spPr>/.exec(xml)?.[0] ?? ''
  const geom = /<a:prstGeom\b[^>]*\bprst="(roundRect|ellipse)"[\s\S]*/.exec(spPr)
  if (geom?.[1] === 'ellipse') return 'ellipse'
  if (!geom) return undefined
  const adj = Number(/\bfmla="val (\d+)"/.exec(geom[0])?.[1] ?? 16667)
  return Math.min(adj, 50000) / 100000 || undefined
}

/** v:shadow, which a shape has only where `on` says so */
export function vmlShapeShadow(shape: XNode): ShapeShadow | undefined {
  const a = attrsOf(findChild(shape, 'v:shadow') ?? {})
  if (!/^(t|true|1)$/i.test(a['on'] ?? '') || a['matrix']) return undefined
  const [x, y] = (a['offset'] ?? '').split(',').map((v) => vmlLengthPx(v))
  const opacity = vmlFraction(a['opacity'])
  const usual = vmlLengthPx('2pt')!
  return {
    xPx: x ?? usual,
    yPx: y ?? x ?? usual,
    blurPx: 0,
    hex: vmlColorHex(a['color']) ?? '808080',
    ...(opacity !== undefined && opacity < 1 ? { alpha: opacity } : {}),
  }
}
