// SPDX-License-Identifier: Apache-2.0
// A v:line (the rules older Word files set beside their words). A floating one is drawn as a
// picture of its run so that the words stay an editable paragraph, one in a VML group as a shape
// of the group (docs/spec/docs-word-fidelity.md, 7).
import {
  vmlColorHex,
  vmlLengthPx,
  vmlRotationDeg,
  vmlStyleProp,
  type VmlGroupScale,
  type VmlOrigin,
} from '../parse-vml'
import { EMU_PER_PX } from '../parse-xml-text'
import type { Run } from '../types'
import { attrsOf, childrenOf, findChild, nameOf, xmlParser, type XNode } from '../xml-utils'
import { vmlDashArray } from './vml-dash'

type Picture = Partial<NonNullable<Run['image']>>

const PICT = /<w:pict[\s>][\s\S]*?<\/w:pict>/g
const off = (value: string | undefined) => /^(?:f|false|0)$/.test(value ?? '')

/** the one shape of a w:pict when it is a line */
function onlyLine(pict: XNode): XNode | undefined {
  const shapes = childrenOf(pict).filter((c) => /^v:(?!shapetype)/.test(nameOf(c) ?? ''))
  return shapes.length === 1 && nameOf(shapes[0]!) === 'v:line' ? shapes[0] : undefined
}

/** the drawing of a line and its box, in px; a line of a group runs in the group's own units */
export function vmlLineShape(line: XNode, group?: { scale: VmlGroupScale; origin: VmlOrigin }) {
  const attrs = attrsOf(line)
  const strokeNode = findChild(line, 'v:stroke')
  const stroke = strokeNode ? attrsOf(strokeNode) : {}
  const style = attrs['style'] ?? ''
  if (/visibility:\s*hidden/.test(style)) return null
  if (off(attrs['stroked']) || off(stroke['on'])) return null
  const point = (at: string | undefined) => {
    const [x, y] = (at ?? '').split(',')
    if (!group) return [vmlLengthPx(x), vmlLengthPx(y)]
    const { scale, origin } = group
    return [origin.x + parseFloat(x!) * scale.sx, origin.y + parseFloat(y!) * scale.sy]
  }
  const points = [...point(attrs['from']), ...point(attrs['to'])]
  const [x1, y1, x2, y2] = points.map((v) => v ?? NaN) as [number, number, number, number]
  if (![x1, y1, x2, y2].every(Number.isFinite)) return null

  const weight = vmlLengthPx(attrs['strokeweight']) ?? 1
  const [widthPx, heightPx] = [Math.abs(x2 - x1) + weight, Math.abs(y2 - y1) + weight]
  const flip = vmlStyleProp(style, 'flip') ?? ''
  const rising = ((x1 < x2 !== y1 < y2) !== flip.includes('x')) !== flip.includes('y')
  const low = heightPx - weight / 2
  const [from, to] = rising ? [low, weight / 2] : [weight / 2, low]
  const dash = vmlDashArray(stroke['dashstyle'], weight)
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${widthPx} ${heightPx}">` +
    `<path d="M${weight / 2} ${from}L${widthPx - weight / 2} ${to}" fill="none"` +
    ` stroke="#${vmlColorHex(attrs['strokecolor']) ?? '000000'}" stroke-width="${weight}"` +
    `${dash ? ` stroke-dasharray="${dash}"` : ''}/></svg>`
  const rotDeg = vmlRotationDeg(style)
  return {
    dataUrl: `data:image/svg+xml,${encodeURIComponent(svg)}`,
    widthPx,
    heightPx,
    offsetXEmu: Math.round((Math.min(x1, x2) - weight / 2) * EMU_PER_PX),
    offsetYEmu: Math.round((Math.min(y1, y2) - weight / 2) * EMU_PER_PX),
    ...(rotDeg ? { rotDeg } : {}),
  }
}

/** the picture of a w:pict that holds one floating line and nothing else */
export function vmlLinePicture(pict: XNode): Picture | null {
  const line = nameOf(pict) === 'w:pict' ? onlyLine(pict) : undefined
  const style = line ? (attrsOf(line)['style'] ?? '') : ''
  if (!line || vmlStyleProp(style, 'position') !== 'absolute') return null
  // a place by keyword (centred on the page) is not read
  if (/mso-position-(?:horizontal|vertical):(?!absolute)/.test(style)) return null
  const shape = vmlLineShape(line)
  if (!shape) return null
  const edge = (axis: string) => {
    const from = vmlStyleProp(style, `mso-position-${axis}-relative`)
    return from === 'page' || from === 'margin' ? from : undefined
  }
  const [relH, relV] = [edge('horizontal'), edge('vertical')]
  return {
    ...shape,
    wrap: /z-index:\s*-/.test(style) ? 'behind' : 'front',
    ...(relH ? { relH } : {}),
    ...(relV ? { relV } : {}),
  }
}

/** every w:pict of the paragraph is a line its run can show */
export function vmlLinesOnly(xml: string): boolean {
  const picts = xml.match(PICT) ?? []
  const isLine = (p: string) => vmlLinePicture((xmlParser.parse(p) as XNode[])[0]!) !== null
  return picts.length > 0 && picts.every(isLine)
}
