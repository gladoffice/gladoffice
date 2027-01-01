// SPDX-License-Identifier: Apache-2.0
// The fill and outline of a header or footer text box (docs/spec/docs-word-fidelity.md, 12)
import { colorNodeHex, gradFillApproxHex, solidFillAlpha } from '../parse-drawing-geometry'
import { collectNodes } from '../parse-props'
import { vmlColorHex } from '../parse-vml'
import type { HfTextBox, ThemeColors } from '../types'
import { attrsOf, findChild, nameOf, type XNode } from '../xml-utils'

/** the paint of a wp:anchor's shape: its own, else the theme's its style refers to */
export function paintHfBox(box: HfTextBox, anchor: XNode, theme?: ThemeColors | null): void {
  const graphic = findChild(findChild(anchor, 'a:graphic') ?? {}, 'a:graphicData')
  const shape = findChild(graphic ?? {}, 'wps:wsp')
  const spPr = findChild(shape ?? {}, 'wps:spPr')
  if (!shape || !spPr) return
  const styled = (name: string) => {
    const ref = findChild(findChild(shape, 'wps:style') ?? {}, name)
    return Number(attrsOf(ref ?? {})['idx']) > 0 ? colorNodeHex(ref, theme) : undefined
  }
  const solid = findChild(spPr, 'a:solidFill')
  const pattern = findChild(findChild(spPr, 'a:pattFill') ?? {}, 'a:fgClr')
  if (!findChild(spPr, 'a:noFill') && !findChild(spPr, 'a:blipFill')) {
    box.fill =
      colorNodeHex(solid, theme) ??
      gradFillApproxHex(spPr, theme) ??
      colorNodeHex(pattern, theme) ??
      styled('a:fillRef')
    box.fillAlpha = solidFillAlpha(solid)
  }
  const line = findChild(spPr, 'a:ln') ?? {}
  box.borderColor = findChild(line, 'a:noFill')
    ? undefined
    : (colorNodeHex(findChild(line, 'a:solidFill'), theme) ?? styled('a:lnRef'))
  const preset = attrsOf(findChild(spPr, 'a:prstGeom') ?? {})['prst']
  if (preset === 'roundRect' || preset === 'ellipse') box.prst = preset
}

/** the same of a VML shape, which takes what it does not say from its v:shapetype */
export function paintVmlHfBox(box: HfTextBox, shape: XNode, part: XNode): void {
  const types: XNode[] = []
  collectNodes([part], 'v:shapetype', types)
  const own = attrsOf(shape)
  const type = types.map(attrsOf).find((a) => `#${a['id']}` === own['type'])
  const off = (name: string) => /^(f|false|0)$/i.test(own[name] ?? type?.[name] ?? '')
  const fillOff = /^(f|false|0)$/i.test(attrsOf(findChild(shape, 'v:fill') ?? {})['on'] ?? '')
  const fill = vmlColorHex(own['fillcolor'] ?? type?.['fillcolor'])
  if (fill && !off('filled') && !fillOff) box.fill = fill
  if (off('stroked')) box.borderColor = undefined
  const name = nameOf(shape)
  if (name === 'v:roundrect') box.prst = 'roundRect'
  else if (name === 'v:oval') box.prst = 'ellipse'
}
