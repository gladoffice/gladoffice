// SPDX-License-Identifier: Apache-2.0
// A floating v:line (the rules older Word files set beside their words), drawn as a picture
// of its run so that the words stay an editable paragraph (docs/spec/docs-word-fidelity.md, 7).
import { vmlColorHex, vmlLengthPx, vmlRotationDeg, vmlStyleProp } from '../parse-vml'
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

/** the picture of a w:pict that holds one floating line and nothing else */
export function vmlLinePicture(pict: XNode): Picture | null {
  const line = nameOf(pict) === 'w:pict' ? onlyLine(pict) : undefined
  if (!line) return null
  const attrs = attrsOf(line)
  const strokeNode = findChild(line, 'v:stroke')
  const stroke = strokeNode ? attrsOf(strokeNode) : {}
  const style = attrs['style'] ?? ''
  if (vmlStyleProp(style, 'position') !== 'absolute' || /visibility:\s*hidden/.test(style))
    return null
  if (off(attrs['stroked']) || off(stroke['on'])) return null
  // a place by keyword (centred on the page) is not read
  if (/mso-position-(?:horizontal|vertical):(?!absolute)/.test(style)) return null
  const points = [attrs['from'], attrs['to']].flatMap((p) => (p ?? '').split(',').map(vmlLengthPx))
  const [x1, y1, x2, y2] = points
  if (x1 == null || y1 == null || x2 == null || y2 == null) return null

  const weight = vmlLengthPx(attrs['strokeweight']) ?? 1
  const [left, top] = [Math.min(x1, x2) - weight / 2, Math.min(y1, y2) - weight / 2]
  const [width, height] = [Math.abs(x2 - x1) + weight, Math.abs(y2 - y1) + weight]
  const flip = vmlStyleProp(style, 'flip') ?? ''
  const rising = ((x1 < x2 !== y1 < y2) !== flip.includes('x')) !== flip.includes('y')
  const [from, to] = rising ? [height - weight / 2, weight / 2] : [weight / 2, height - weight / 2]
  const dash = vmlDashArray(stroke['dashstyle'], weight)
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">` +
    `<path d="M${weight / 2} ${from}L${width - weight / 2} ${to}" fill="none"` +
    ` stroke="#${vmlColorHex(attrs['strokecolor']) ?? '000000'}" stroke-width="${weight}"` +
    `${dash ? ` stroke-dasharray="${dash}"` : ''}/></svg>`
  const edge = (axis: string) => {
    const from = vmlStyleProp(style, `mso-position-${axis}-relative`)
    return from === 'page' || from === 'margin' ? from : undefined
  }
  const [relH, relV, rotDeg] = [edge('horizontal'), edge('vertical'), vmlRotationDeg(style)]
  return {
    dataUrl: `data:image/svg+xml,${encodeURIComponent(svg)}`,
    widthPx: width,
    heightPx: height,
    wrap: /z-index:\s*-/.test(style) ? 'behind' : 'front',
    offsetXEmu: Math.round(left * EMU_PER_PX),
    offsetYEmu: Math.round(top * EMU_PER_PX),
    ...(relH ? { relH } : {}),
    ...(relV ? { relV } : {}),
    ...(rotDeg ? { rotDeg } : {}),
  }
}

/** every w:pict of the paragraph is a line its run can show */
export function vmlLinesOnly(xml: string): boolean {
  const picts = xml.match(PICT) ?? []
  const isLine = (p: string) => vmlLinePicture((xmlParser.parse(p) as XNode[])[0]!) !== null
  return picts.length > 0 && picts.every(isLine)
}
