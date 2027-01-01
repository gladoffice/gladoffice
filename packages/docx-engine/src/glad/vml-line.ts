// SPDX-License-Identifier: Apache-2.0
// A v:line (the rules older Word files set beside their words). A floating one is drawn as a
// picture of its run so that the words stay an editable paragraph, one in a VML group as a shape
// of the group (docs/spec/docs-word-fidelity.md, 7).
import {
  vmlColorHex,
  vmlFloatAnchor,
  vmlLengthPx,
  vmlRotationDeg,
  vmlStyleProp,
  type VmlGroupScale,
  type VmlOrigin,
} from '../parse-vml'
import { EMU_PER_PX } from '../parse-xml-text'
import type { HfImage, Run } from '../types'
import { attrsOf, childrenOf, findChild, nameOf, xmlParser, type XNode } from '../xml-utils'
import { vmlDashArray } from './vml-dash'

type Picture = Partial<NonNullable<Run['image']>>

const PICT = /<w:pict[\s>][\s\S]*?<\/w:pict>/g
const off = (value: string | undefined) => /^(?:f|false|0)$/.test(value ?? '')

/** a line, or the straight connector Word 2007 writes for one (shape type 32) */
export const isVmlLine = (node: XNode): boolean =>
  nameOf(node) === 'v:line' ||
  (nameOf(node) === 'v:shape' && attrsOf(node)['type'] === '#_x0000_t32')

/** the one shape of a w:pict when it is a line */
function onlyLine(pict: XNode): XNode | undefined {
  const shapes = childrenOf(pict).filter((c) => /^v:(?!shapetype)/.test(nameOf(c) ?? ''))
  return shapes.length === 1 && isVmlLine(shapes[0]!) ? shapes[0] : undefined
}

/** both ends as the file writes them: points of a line, the box of a connector */
function lineEnds(line: XNode, style: string, inGroup: boolean): (string | undefined)[] {
  const attrs = attrsOf(line)
  if (nameOf(line) === 'v:line')
    return [attrs['from'], attrs['to']].flatMap((at) => {
      const [x, y] = (at ?? '').split(',')
      return [x, y]
    })
  const value = (key: string) => vmlStyleProp(style, key) ?? '0'
  const [left, top] = inGroup ? ['left', 'top'] : ['margin-left', 'margin-top']
  return [value(left), value(top), value('width'), value('height')]
}

const round = (v: number) => Math.round(v * 100) / 100
const ARROWS = new Set(['block', 'classic', 'open'])

/** the drawing of a line and its box, in px; a line of a group runs in the group's own units */
export function vmlLineShape(line: XNode, group?: { scale: VmlGroupScale; origin: VmlOrigin }) {
  const attrs = attrsOf(line)
  const strokeNode = findChild(line, 'v:stroke')
  const stroke = strokeNode ? attrsOf(strokeNode) : {}
  const style = attrs['style'] ?? ''
  if (/visibility:\s*hidden/.test(style)) return null
  if (off(attrs['stroked']) || off(stroke['on'])) return null
  const ends = lineEnds(line, style, !!group).map((v, i) => {
    if (!group) return vmlLengthPx(v) ?? NaN
    const { scale, origin } = group
    // a connector's last two are its size, which no origin moves
    const from = i > 1 && nameOf(line) !== 'v:line' ? 0 : i % 2 ? origin.y : origin.x
    return from + parseFloat(v!) * (i % 2 ? scale.sy : scale.sx)
  })
  if (!ends.every(Number.isFinite)) return null
  const [x1, y1, a, b] = ends as [number, number, number, number]
  const [x2, y2] = nameOf(line) === 'v:line' ? [a, b] : [x1 + a, y1 + b]

  const weight = vmlLengthPx(attrs['strokeweight']) ?? 1
  const heads = [stroke['startarrow'], stroke['endarrow']].map((a) => ARROWS.has(a ?? ''))
  // Word's medium arrowhead is three line widths long and wide, a thin line's no smaller than this
  const head = 4 + 3 * weight
  const pad = heads.includes(true) ? head / 2 : weight / 2
  const [width, height] = [Math.abs(x2 - x1), Math.abs(y2 - y1)]
  const [widthPx, heightPx] = [width + 2 * pad, height + 2 * pad]
  const flip = vmlStyleProp(style, 'flip') ?? ''
  const right = x1 <= x2 !== flip.includes('x')
  const down = y1 <= y2 !== flip.includes('y')
  const start = [right ? pad : pad + width, down ? pad : pad + height] as const
  const end = [right ? pad + width : pad, down ? pad + height : pad] as const
  const color = vmlColorHex(attrs['strokecolor']) ?? '000000'
  const angle = (Math.atan2(end[1] - start[1], end[0] - start[0]) * 180) / Math.PI
  const arrow = ([x, y]: readonly [number, number], turn: number) =>
    `<path d="M0 0L${-head} ${-head / 2}V${head / 2}Z" fill="#${color}"` +
    ` transform="translate(${x} ${y})rotate(${angle + turn})"/>`
  // the stroke ends inside a head: a wide one going on to the tip would show beside it
  const inset = (at: boolean) => (at ? (head * 0.8) / (Math.hypot(width, height) || 1) : 0)
  const along = (t: number) =>
    [0, 1].map((i) => round(start[i]! + (end[i]! - start[i]!) * t)).join(' ')
  const dash = vmlDashArray(stroke['dashstyle'], weight)
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${widthPx} ${heightPx}">` +
    `<path d="M${along(inset(heads[0]!))}L${along(1 - inset(heads[1]!))}" fill="none"` +
    ` stroke="#${color}" stroke-width="${weight}"` +
    `${dash ? ` stroke-dasharray="${dash}"` : ''}/>` +
    `${heads[0] ? arrow(start, 180) : ''}${heads[1] ? arrow(end, 0) : ''}</svg>`
  const rotDeg = vmlRotationDeg(style)
  return {
    dataUrl: `data:image/svg+xml,${encodeURIComponent(svg)}`,
    widthPx,
    heightPx,
    offsetXEmu: Math.round((Math.min(x1, x2) - pad) * EMU_PER_PX),
    offsetYEmu: Math.round((Math.min(y1, y2) - pad) * EMU_PER_PX),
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
  const edge = (axis: string): 'page' | 'margin' | undefined => {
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

/** the same of a header or footer, as a picture of the part (spec 12) */
export function hfVmlLine(xml: string): HfImage | null {
  if (!/<v:line\b|#_x0000_t32\b/.test(xml)) return null
  const line = onlyLine((xmlParser.parse(xml) as XNode[])[0]!)
  const style = line ? (attrsOf(line)['style'] ?? '') : ''
  const shape = vmlStyleProp(style, 'position') === 'absolute' && line ? vmlLineShape(line) : null
  if (!shape) return null
  const { dataUrl, widthPx, heightPx, offsetXEmu, offsetYEmu, rotDeg } = shape
  const image: HfImage = { dataUrl, widthPx, heightPx, floating: true }
  vmlFloatAnchor(style, image)
  if (image.posXPx !== undefined) image.posXPx = offsetXEmu / EMU_PER_PX
  if (image.posYPx !== undefined) image.posYPx = offsetYEmu / EMU_PER_PX
  if (/z-index:\s*-/.test(style)) image.behind = true
  if (rotDeg) image.rotationDeg = rotDeg
  return image
}

/** every w:pict of the paragraph is a line its run can show */
export function vmlLinesOnly(xml: string): boolean {
  const picts = xml.match(PICT) ?? []
  const isLine = (p: string) => vmlLinePicture((xmlParser.parse(p) as XNode[])[0]!) !== null
  return picts.length > 0 && picts.every(isLine)
}
