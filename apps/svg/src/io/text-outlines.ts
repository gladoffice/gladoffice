// SPDX-License-Identifier: Apache-2.0
/**
 * Convert to outlines (docs/spec/svg-editor.md, Text in exported SVGs): each text layer as
 * the path of its glyphs, from the font files the Embed fonts choice carries. Loaded with
 * `import()` on that choice only.
 */
import type { EmbeddedFont } from '@gladoffice/artboard/export-fonts'
import { outliner, pathData } from '@gladoffice/artboard/fonts/glyph-outlines'
import type { TextNode } from '../model/types'
import { firstFamily } from '../utils/text-fonts'

/**
 * A `letter-spacing` value in px: `normal`, a number, `px` or `em` (of `fontSize`); null
 * for another unit, which keeps the layer as text.
 */
export function letterSpacingPx(value: string | undefined, fontSize: number): number | null {
  const spacing = value?.trim().toLowerCase() ?? 'normal'
  if (spacing === 'normal') return 0
  const match = /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(px|em)?$/.exec(spacing)
  if (!match) return null
  const amount = Number(match[1])
  return match[2] === 'em' ? amount * fontSize : amount
}

/**
 * The outline of each text layer whose characters all have a face among `fonts`, by node
 * id; a layer with a character none draws stays text, and its family is in `missing`.
 * Layers with kept child markup (a `<title>`, an animation) stay text too, and so do those
 * whose `letter-spacing` (`letterSpacing`, the layer's own by default) has another unit.
 */
export async function textOutlines(
  nodes: TextNode[],
  fonts: EmbeddedFont[],
  letterSpacing: (node: TextNode) => string | undefined = (node) => node.attrs?.['letter-spacing'],
): Promise<{ outlines: Map<string, string>; missing: string[] }> {
  const outline = await outliner(fonts)
  const outlines = new Map<string, string>()
  const missing = new Set<string>()
  for (const node of nodes) {
    if (node.preservedChildren || !node.text) continue
    const spacing = letterSpacingPx(letterSpacing(node), node.fontSize)
    if (spacing === null) continue
    const drawn = await outline(node.text, {
      family: firstFamily(node.fontFamily),
      weight: node.fontWeight,
      size: node.fontSize,
      spacing,
    })
    if ('missing' in drawn) {
      missing.add(drawn.missing)
      continue
    }
    // the anchor: Left starts at the layer's origin, Center and Right end around it
    const { width } = drawn
    const shift = node.textAnchor === 'middle' ? -width / 2 : node.textAnchor === 'end' ? -width : 0
    outlines.set(
      node.id,
      pathData(drawn.commands, (x, y) => [x + shift, y]),
    )
  }
  return { outlines, missing: [...missing] }
}
