// SPDX-License-Identifier: Apache-2.0
// How a VML WordArt string is painted (spec docs-word-fidelity 3).
import { vmlColorHex, vmlFraction, vmlLengthPx, vmlRotationDeg, vmlStyleProp } from '../parse-vml'
import type { TextboxDisplay } from '../types'
import { attrsOf, findChild, type XNode } from '../xml-utils'
import type { WordArtPaint } from './model'

type Attrs = Record<string, string>

const off = (v: string | undefined): boolean => v === 'f' || v === 'false' || v === '0'

/**
 * From its shape's attributes, with VML's defaults (fill white, stroke on, black, 0.75pt). A
 * picture fill (v:fill r:id or a tile/frame/pattern type) cannot be shown: the letters keep the
 * fill colour, or a light silver when no outline carries them.
 */
function vmlWordArtPaint(
  text: string,
  shape: Attrs,
  fill: Attrs,
  stroke: Attrs,
  path: Attrs,
  tpStyle = path['style'] ?? '',
): WordArtPaint {
  const family = vmlStyleProp(tpStyle, 'font-family')?.replace(/^["']|["']$/g, '')
  const filled = !off(shape['filled']) && !off(fill['on'])
  const stroked = !off(shape['stroked']) && !off(stroke['on'])
  const pictureFill = !!fill['r:id'] || /^(tile|frame|pattern)$/.test(fill['type'] ?? '')
  let colorHex = vmlColorHex(shape['fillcolor']) ?? vmlColorHex(fill['color']) ?? 'FFFFFF'
  if (pictureFill && !stroked && !shape['fillcolor']) colorHex = 'C0C0C0'
  const opacity = vmlFraction(fill['opacity']) ?? vmlFraction(fill['o:opacity']) ?? 1
  const paint: WordArtPaint = {
    text,
    colorHex,
    opacity: filled ? Math.max(0, Math.min(1, opacity)) : 0,
    ...(family ? { fontFamily: family } : {}),
    ...(/font-weight:\s*bold/.test(tpStyle) ? { bold: true } : {}),
    ...(/font-style:\s*italic/.test(tpStyle) ? { italic: true } : {}),
    ...(/^(t|true|1)$/.test(path['trim'] ?? '') ? { trim: true } : {}),
  }
  if (stroked) {
    paint.strokeHex = vmlColorHex(shape['strokecolor']) ?? vmlColorHex(stroke['color']) ?? '000000'
    const weight = vmlLengthPx(shape['strokeweight'] ?? stroke['weight'] ?? '0.75pt')
    paint.strokeWidthPx = weight && weight > 0 ? Math.round(weight * 100) / 100 : 1
  }
  return paint
}

/** the same for a header's watermark, from the XML of its w:pict */
export function pictWordArtPaint(text: string, pictXml: string, tpStyle: string): WordArtPaint {
  const attrs = (name: string): Attrs => {
    const tag = new RegExp(`<${name}\\b[^>]*>`).exec(pictXml)?.[0] ?? ''
    return Object.fromEntries(
      [...tag.matchAll(/\s([\w:.-]+)="([^"]*)"/g)].map(([, key, value]) => [key!, value!]),
    )
  }
  const [shape, fill, stroke] = [attrs('v:shape'), attrs('v:fill'), attrs('v:stroke')]
  return vmlWordArtPaint(text, shape, fill, stroke, attrs('v:textpath'), tpStyle)
}

/**
 * A floating plain-text WordArt (shapetype 136 or fitshape, Word's watermark) stretches its
 * glyphs to the box: the renderer draws that instead of the run.
 */
export function stretchWordArt(box: TextboxDisplay, shape: XNode, text: string): void {
  const attrs = attrsOf(shape)
  const path = attrsOf(findChild(shape, 'v:textpath') ?? {})
  const fits = /_x0000_t136$/.test(attrs['type'] ?? '') || path['fitshape'] === 't'
  if (!box.floating || !fits || !box.widthPx || !box.heightPx) return
  const child = (name: string) => attrsOf(findChild(shape, name) ?? {})
  box.wordArt = vmlWordArtPaint(text, attrs, child('v:fill'), child('v:stroke'), path)
  const style = attrs['style'] ?? ''
  if (/z-index:\s*-/.test(style)) box.behind = true
  const rot = vmlRotationDeg(style)
  if (rot != null) box.rotDeg = rot
}
