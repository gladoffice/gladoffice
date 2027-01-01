// SPDX-License-Identifier: Apache-2.0
// A mind map's and a flowchart's children (docs/spec/diagrams.md): shapes with text boxes on them,
// connectors glued to the shapes and the links' labels, in the document's theme.
import {
  boxColors,
  layoutGraph,
  linkColor,
  OFFICE_PALETTE,
  type Diagram,
  type DiagramPalette,
  type GraphBox,
  type GraphLink,
} from '@gladoffice/diagram-core'
import type { ArtboardDocument, CanvasElement, LineElement } from '../types'
import { rtlParagraphs } from '@gladoffice/platform/text-direction'
import { safeImageSrc } from '../export/safe-image-src'
import { mapFont } from '../map/layout'
import { colorKey, contrastRatio, firstColour, parseColor } from '../utils/color'
import { connectionSites, connectorBox } from '../utils/connectors'
import { createImage, createLine, createShape, createText } from '../utils/factory'
import { ACCENT_SLOTS, themeOf } from '../utils/theme'

/** the theme a mind map or flowchart is drawn in */
export interface GraphLook {
  palette: DiagramPalette
  font: string
}

export const OFFICE_LOOK: GraphLook = { palette: OFFICE_PALETTE, font: 'Inter' }

/** the document's theme on a page of the ground colour `paper` */
export function graphLook(doc: ArtboardDocument, page: number): GraphLook {
  const { colors } = themeOf(doc)
  const ground = firstColour(doc.pages[page]?.background)
  const paper = (parseColor(ground)?.a ? colorKey(ground) : null) ?? OFFICE_PALETTE.paper
  const [dark, light] = [
    colorKey(colors.dk1) ?? OFFICE_PALETTE.ink,
    colorKey(colors.lt1) ?? '#ffffff',
  ]
  return {
    palette: {
      accents: ACCENT_SLOTS.map((s, i) => colorKey(colors[s]) ?? OFFICE_PALETTE.accents[i]!),
      paper,
      ink: contrastRatio(dark, paper) >= contrastRatio(light, paper) ? dark : light,
    },
    font: mapFont(doc),
  }
}

const SHAPES: Record<GraphBox['geometry'], string> = {
  rect: 'rect',
  'rounded-rect': 'rounded-rect',
  terminator: 'prst:flowChartTerminator',
  diamond: 'prst:flowChartDecision',
}

/** a link between the drawn shapes: its ends are their connection sites, so it stays glued */
function connector(link: GraphLink, shapes: ReadonlyMap<string, CanvasElement>, look: GraphLook) {
  const [from, to] = [shapes.get(link.from)!, shapes.get(link.to)!]
  const start = connectionSites(from)[link.fromSide]!
  const end = connectionSites(to)[link.toSide]!
  let bend: number | undefined
  if (link.kind === 'elbow') {
    const axis = link.vertical ? 'y' : 'x'
    const lane = link.points[1]![link.vertical ? 1 : 0]
    // a share needs some way to be a share of
    if (Math.abs(end[axis] - start[axis]) < 1) end[axis] = start[axis] + 1
    bend = Math.round(((lane - start[axis]) / (end[axis] - start[axis])) * 1e4) / 1e4
  }
  const { flipH, flipV, ...box } = connectorBox(start, end)
  const stroke = linkColor(link, look.palette)
  const line: Partial<LineElement> = {
    ...box,
    stroke,
    strokeWidth: Math.round(link.width * 10) / 10,
    ...(link.arrow ? { endCap: 'triangle' as const } : {}),
    connector: {
      kind: link.kind,
      ...(link.vertical ? { vertical: true } : {}),
      ...(bend !== undefined && bend !== 0.5 ? { bend } : {}),
      ...(flipH ? { flipH } : {}),
      ...(flipV ? { flipV } : {}),
      start: { id: from.id, site: link.fromSide },
      end: { id: to.id, site: link.toSide },
    },
  }
  return createLine(line)
}

/** a text and, right to left, its paragraphs' direction: the question mark goes to its left */
export const written = (text: string) => {
  const lines = text.split('\n')
  const rtl = rtlParagraphs(lines)
  if (!rtl.includes(true)) return { text }
  const paragraphs = lines.map((line, i) => ({
    runs: [{ text: line }],
    ...(rtl[i] ? { rtl: true } : {}),
  }))
  return { text, paragraphs }
}

/**
 * The children in drawing order, each with what it draws (`diagramParts`): links lie under the
 * shapes. `idOf` gives a part the id it had.
 */
export function graphChildren(
  diagram: Diagram,
  width: number,
  height: number,
  look: GraphLook,
  idOf: (part: string, type: CanvasElement['type']) => string | undefined,
): { el: CanvasElement; part: string }[] {
  const graph = layoutGraph(diagram, width, height)
  const out: { el: CanvasElement; part: string }[] = []
  const shapes = new Map<string, CanvasElement>()
  const add = (el: CanvasElement, part: string) => {
    el.id = idOf(part, el.type) ?? el.id
    out.push({ el, part })
    return el
  }
  const text = { fontFamily: look.font, verticalAlign: 'middle' as const, autoHeight: false }
  for (const box of graph.boxes) {
    const part = box.node.id
    const colors = boxColors(box, look.palette)
    // whole px, as every element on a page
    const [x, y] = [Math.round(box.x), Math.round(box.y)]
    const [w, h] = [box.width, box.height].map((v) => Math.max(1, Math.round(v))) as [
      number,
      number,
    ]
    shapes.set(
      part,
      add(
        createShape({
          shapeId: SHAPES[box.geometry],
          fill: colors.fill,
          stroke: colors.stroke,
          strokeWidth: Math.max(1, Math.round(box.font * 0.08)),
          x,
          y,
          width: w,
          height: h,
        }),
        part,
      ),
    )
    const inBox = (r: typeof box.text) => ({
      x: x + Math.round(r.x),
      y: y + Math.round(r.y),
      width: Math.max(1, Math.round(r.width)),
      height: Math.max(1, Math.round(r.height)),
    })
    add(
      createText({
        ...text,
        ...inBox(box.text),
        ...written(box.node.text),
        color: colors.text,
        align: 'center',
        fontSize: Math.max(1, Math.round(box.font)),
      }),
      part,
    )
    const { picture } = box.node
    if (box.picture && safeImageSrc(picture))
      add(createImage({ ...inBox(box.picture), src: picture! }), part)
  }
  for (const label of graph.labels)
    add(
      createText({
        ...text,
        x: Math.round(label.x),
        y: Math.round(label.y),
        width: Math.ceil(label.width),
        height: Math.ceil(label.height),
        ...written(label.text),
        color: look.palette.ink,
        align: label.align,
        fontSize: Math.max(1, Math.round(label.fontSize)),
      }),
      label.id,
    )
  return [
    ...graph.links.map((link) => {
      const el = connector(link, shapes, look)
      el.id = idOf(link.id, 'line') ?? el.id
      return { el, part: link.id }
    }),
    ...out,
  ]
}
