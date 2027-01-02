// SPDX-License-Identifier: Apache-2.0
// The theme's own fill and effect a gallery shape points at by number
// (docs/spec/docs-word-fidelity.md, 7, Shapes in the theme's styles).
import { attrsOf, childrenOf, findChild, xmlParser, serializeXNode, type XNode } from '../xml-utils'

const LISTS = { 'a:fillRef': 'a:fillStyleLst', 'a:effectRef': 'a:effectStyleLst' } as const

/**
 * What a reference of a wps:style stands for, in the colour the reference names: an element that
 * holds the fill or the a:effectLst as a shape's own wps:spPr does. `format` is the theme's
 * a:fmtScheme.
 */
export function themeStyle(
  style: XNode,
  ref: keyof typeof LISTS,
  format: XNode | undefined,
): XNode | undefined {
  const node = findChild(style, ref)
  const at = parseInt(attrsOf(node ?? {})['idx'] ?? '', 10) - 1
  const color = attrsOf(findChild(node ?? {}, 'a:schemeClr') ?? {})['val']
  const entry = childrenOf(findChild(format ?? {}, LISTS[ref]) ?? {})[at]
  if (!entry) return undefined
  const xml = serializeXNode(entry)
  if (xml.includes('"phClr"') && !color) return undefined
  const own = xml.replaceAll('val="phClr"', () => `val="${color}"`)
  return (xmlParser.parse(ref === 'a:fillRef' ? `<fill>${own}</fill>` : own) as XNode[])[0]
}
