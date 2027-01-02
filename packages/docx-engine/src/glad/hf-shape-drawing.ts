// SPDX-License-Identifier: Apache-2.0
// The plain shapes of a header or footer, alone or in groups, as one picture
// (docs/spec/docs-word-fidelity.md, 12). One that holds a shape it cannot draw is not drawn at all.
import { parseCustGeom } from '@gladoffice/pptx-engine/custgeom'
import { colorNodeHex, gradFillApproxHex, solidFillAlpha } from '../parse-drawing-geometry'
import { EMU_PER_PX } from '../parse-xml-text'
import type { ThemeColors } from '../types'
import {
  attrsOf,
  childrenOf,
  findChild,
  nameOf,
  serializeXNode,
  xmlParser,
  type XNode,
} from '../xml-utils'

interface Box {
  x: number
  y: number
  w: number
  h: number
}

const at = (node: XNode, ...path: string[]): XNode =>
  path.reduce<XNode>((n, name) => findChild(n, name) ?? {}, node)
const px = (emu: number) => Math.round((emu / EMU_PER_PX) * 100) / 100

function boxOf(xfrm: XNode, off: string, ext: string): Box {
  const [o, e] = [attrsOf(at(xfrm, off)), attrsOf(at(xfrm, ext))]
  const [x, y, w, h] = [o['x'], o['y'], e['cx'], e['cy']].map((v) => Number(v) || 0)
  return { x: x!, y: y!, w: w!, h: h! }
}

function outline(shape: XNode, spPr: XNode, w: number, h: number): string | null {
  if (findChild(spPr, 'a:custGeom')) {
    const { w: cx, h: cy } = boxOf(at(spPr, 'a:xfrm'), 'a:off', 'a:ext')
    const own = parseCustGeom(serializeXNode(shape), cx, cy)
    let axis = 0
    // its points are parts of the box, x and y in turn
    return [own?.path, own?.fillPath]
      .filter(Boolean)
      .join(' ')
      .replace(/-?\d[\d.e-]*/g, (n) => String(Math.round(+n * (axis++ % 2 ? h : w) * 100) / 100))
  }
  const geometry = at(spPr, 'a:prstGeom')
  switch (attrsOf(geometry)['prst']) {
    case 'rect':
      return `M0 0H${w}V${h}H0Z`
    case 'line':
    case 'straightConnector1':
      return `M0 0L${w} ${h}`
    case 'ellipse':
      return `M0 ${h / 2}a${w / 2} ${h / 2} 0 0 1 ${w} 0a${w / 2} ${h / 2} 0 0 1 ${-w} 0Z`
    case 'roundRect': {
      const adjust = /^val (\d+)/.exec(attrsOf(at(geometry, 'a:avLst', 'a:gd'))['fmla'] ?? '')
      const r = px((Math.min(w, h) * EMU_PER_PX * Number(adjust?.[1] ?? 16667)) / 100000)
      const corner = (x: number, y: number) => `a${r} ${r} 0 0 1 ${x} ${y}`
      return (
        `M0 ${r}${corner(r, -r)}H${w - r}${corner(r, r)}V${h - r}${corner(-r, r)}H${r}` +
        `${corner(-r, -r)}Z`
      )
    }
    default:
      return null
  }
}

/** the fill and stroke attributes of a shape: its own, else the colours its style refers to */
function paintOf(shape: XNode, spPr: XNode, theme?: ThemeColors | null) {
  const styled = (name: string) => {
    const ref = at(shape, 'wps:style', name)
    const index = Number(attrsOf(ref)['idx']) || 0
    return index > 0 ? { index, hex: colorNodeHex(ref, theme) } : undefined
  }
  const solid = findChild(spPr, 'a:solidFill')
  const fill = findChild(spPr, 'a:noFill')
    ? undefined
    : (colorNodeHex(solid, theme) ?? gradFillApproxHex(spPr, theme) ?? styled('a:fillRef')?.hex)
  const alpha = solidFillAlpha(solid ?? at(spPr, 'a:gradFill', 'a:gsLst', 'a:gs'))
  const line = at(spPr, 'a:ln')
  const ref = styled('a:lnRef')
  const stroke = findChild(line, 'a:noFill')
    ? undefined
    : (colorNodeHex(findChild(line, 'a:solidFill'), theme) ?? ref?.hex)
  // the line widths of Office's own themes, 0.5, 1 and 1.5 pt
  const width = px(Number(attrsOf(line)['w']) || [9525, 6350, 12700, 19050][ref?.index ?? 0]!)
  return {
    width: stroke ? width : 0,
    css:
      `fill="${fill ? `#${fill}` : 'none'}"${fill && alpha !== undefined ? ` fill-opacity="${alpha}"` : ''}` +
      (stroke ? ` stroke="#${stroke}" stroke-width="${width}"` : ''),
  }
}

const GROUPS = new Set(['wpg:wgp', 'wpg:grpSp'])

/** the SVG of an a:graphicData without words or pictures, and the room its lines need around it */
export function hfShapeDrawing(
  drawing: string,
  theme?: ThemeColors | null,
): { dataUrl: string; pad: number } | null {
  const xml = /<a:graphicData\b[\s\S]*<\/a:graphicData>/.exec(drawing)?.[0]
  if (!xml || /<w:txbxContent|<a:blip\b|<wpc:wpc\b/.test(xml)) return null
  let pad = 0
  const draw = (node: XNode, place: (box: Box) => Box): string => {
    const name = nameOf(node) ?? ''
    const isGroup = GROUPS.has(name)
    if (!isGroup && name !== 'wps:wsp') return ''
    const properties = at(node, isGroup ? 'wpg:grpSpPr' : 'wps:spPr')
    const xfrm = at(properties, 'a:xfrm')
    const { x, y, w, h } = place(boxOf(xfrm, 'a:off', 'a:ext'))
    const { rot, flipH, flipV } = attrsOf(xfrm)
    const flip = [flipH, flipV].map((v) => (/^(1|true)$/.test(v ?? '') ? -1 : 1))
    let body: string
    if (isGroup) {
      const inner = boxOf(xfrm, 'a:chOff', 'a:chExt')
      const [sx, sy] = [inner.w ? w / inner.w : 1, inner.h ? h / inner.h : 1]
      const child = (b: Box): Box => ({
        x: (b.x - inner.x) * sx,
        y: (b.y - inner.y) * sy,
        w: b.w * sx,
        h: b.h * sy,
      })
      body = childrenOf(node)
        .map((c) => draw(c, child))
        .join('')
    } else {
      const d = outline(node, properties, px(w), px(h))
      if (!d) throw new Error('not drawn')
      const { css, width } = paintOf(node, properties, theme)
      pad = Math.max(pad, width / 2)
      body = `<path d="${d}" ${css}/>`
    }
    const turn =
      rot || flip.includes(-1)
        ? `translate(${px(w / 2)} ${px(h / 2)})rotate(${(Number(rot) || 0) / 60000})` +
          `scale(${flip.join(' ')})translate(${px(-w / 2)} ${px(-h / 2)})`
        : ''
    return `<g transform="translate(${px(x)} ${px(y)})${turn}">${body}</g>`
  }
  const extent = /<wp:extent\b[^>]*>/.exec(drawing)?.[0] ?? ''
  const [w, h] = ['cx', 'cy'].map((n) => Number(new RegExp(`\\b${n}="(\\d+)"`).exec(extent)?.[1]))
  if (w === undefined || h === undefined || !(w + h > 0)) return null
  let body: string
  try {
    const data = (xmlParser.parse(xml) as XNode[])[0]!
    // a shape alone stands at the corner of its drawing, whatever its a:off says, and is as large
    // as the drawing when it has no size of its own
    const alone = (b: Box): Box => ({ ...(b.w || b.h ? b : { w, h }), x: 0, y: 0 })
    body = childrenOf(data)
      .map((c) => draw(c, nameOf(c) === 'wps:wsp' ? alone : (b) => b))
      .join('')
  } catch {
    return null
  }
  if (!body) return null
  const view = `${-pad} ${-pad} ${px(w) + 2 * pad} ${px(h) + 2 * pad}`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}">${body}</svg>`
  return { dataUrl: `data:image/svg+xml,${encodeURIComponent(svg)}`, pad }
}
