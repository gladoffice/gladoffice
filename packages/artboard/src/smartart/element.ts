// SPDX-License-Identifier: Apache-2.0
// A SmartArt diagram as a group (docs/spec/smartart.md, Element and editor): the group keeps
// the outline in `diagram` and which child draws which node in `diagramParts`; its children
// are drawn from @gladoffice/diagram-core's layout, in PowerPoint's default look (Office
// accents, white text and outlines), and keep the user's own look through node ops.
import {
  applyDiagramOp,
  boxColors,
  DIAGRAM_COLORS,
  DIAGRAM_LAYOUT_NAMES,
  DIAGRAM_LAYOUTS,
  isGraphLayout,
  isRightToLeft,
  layoutDiagram,
  OFFICE_PALETTE,
  type Diagram,
  type DiagramLayout,
  type DiagramOp,
  type NodeGeometry,
} from '@gladoffice/diagram-core'
import { firstStrongDir, rtlParagraphs } from '@gladoffice/platform/text-direction'
import type {
  CanvasElement,
  GroupElement,
  ImageElement,
  LineElement,
  ShapeElement,
  TextElement,
} from '../types'
import { colorKey } from '../utils/color'
import { isNeutral } from '../utils/recolor'
import { uid } from '../utils/id'
import { createImage, createLine, createShape, createText } from '../utils/factory'
import { directed, replaceRange, setParagraphs, textParagraphs } from '../text/runs'
import { safeImageSrc } from '../export/safe-image-src'
import type { DiagramGroup } from './find'
import { graphChildren, OFFICE_LOOK, written, type GraphLook } from './graph'

/** PowerPoint's names for the layouts (UI strings), in the Insert › SmartArt order */
export const SMARTART_LAYOUTS: { id: DiagramLayout; label: string }[] = DIAGRAM_LAYOUTS.map(
  (id) => ({ id, label: DIAGRAM_LAYOUT_NAMES[id] }),
)

const nameOf = (layout: DiagramLayout) => DIAGRAM_LAYOUT_NAMES[layout]

const ACCENT = DIAGRAM_COLORS.accents
const LIGHT = DIAGRAM_COLORS.arrow
const WHITE = DIAGRAM_COLORS.outline
const INK = DIAGRAM_COLORS.ink

/** a polygon (fractions of its box) as a shape outline in the 0 0 100 100 viewBox */
const polygon = (points: [number, number][]) =>
  `M${points.map(([x, y]) => `${Math.round(x * 1000) / 10} ${Math.round(y * 1000) / 10}`).join('L')}Z`

const PENTAGON_ARROW = polygon([
  [0, 0],
  [0.8, 0],
  [1, 0.5],
  [0.8, 1],
  [0, 1],
])

/** our shape presets; the outlines of `pentagon-arrow` and `polygon` are paths on a rect */
const SHAPE_IDS: Record<NodeGeometry, string> = {
  rect: 'rect',
  'rounded-rect': 'rounded-rect',
  ellipse: 'circle',
  chevron: 'chevron-right',
  'pentagon-arrow': 'rect',
  polygon: 'rect',
}

type Parts = {
  shape?: ShapeElement
  text?: TextElement
  picture?: ImageElement
  line?: LineElement
}

/** each node's children, found by id through `diagramParts` (so z-order does not matter) */
function partsOf(group: DiagramGroup): Map<string, Parts> {
  const out = new Map<string, Parts>()
  const parts = group.diagramParts ?? {}
  for (const c of group.children) {
    const node = Object.hasOwn(parts, c.id) ? parts[c.id] : undefined
    if (!node) continue
    const p = out.get(node) ?? {}
    if (c.type === 'shape') p.shape = c
    else if (c.type === 'text') p.text = c
    else if (c.type === 'image') p.picture = c
    else if (c.type === 'line') p.line = c
    out.set(node, p)
  }
  return out
}

/** gives the box the text, its runs outside what differs as they are */
function retext(el: TextElement, text: string): void {
  const was = el.text
  if (was === text) return
  const shorter = Math.min(was.length, text.length)
  let start = 0
  while (start < shorter && was[start] === text[start]) start++
  let end = 0
  while (end < shorter - start && was.at(-1 - end) === text.at(-1 - end)) end++
  replaceRange(el, start, was.length - end, text.slice(start, text.length - end))
}

const SWAPPED = { left: 'right', right: 'left' } as const

/** gives a kept box its new text's direction; `turned`: the diagram runs the other way now */
function redirect(el: TextElement, turned: boolean): void {
  if (turned && el.align in SWAPPED) el.align = SWAPPED[el.align as keyof typeof SWAPPED]
  // a text without letters says nothing: it stays as it was
  if (!firstStrongDir(el.text)) return
  const now = textParagraphs(el)
  const rtl = rtlParagraphs(now.map((p) => p.runs.map((r) => r.text).join('')))
  // the box's own side is the layout's, so only a paragraph aligned on its own moves
  const next = now.map((p, i) => directed(p, rtl[i]!, { align: 'center' }))
  if (next.some((p, i) => p !== now[i])) setParagraphs(el, next)
}

/** what a node's place and kind say of its children; the rest of an element is its look */
const PLACED = new Set([
  'id',
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'text',
  'fontSize',
  'src',
  'connector',
])
/** what a new layout gives a child again */
const LAYOUT_LOOK = new Set([
  'shapeId',
  'path',
  'fill',
  'stroke',
  'strokeWidth',
  'endCap',
  'color',
  'align',
  'fontFamily',
  'verticalAlign',
  // a collapsed branch's: the new layout says again what it hides
  'hidden',
])

/**
 * What a mind map or a flowchart draws; and after it, hidden, what its collapsed branches will
 * draw, so that their own look is there when they open.
 */
function graphParts(
  diagram: Diagram,
  width: number,
  height: number,
  look: GraphLook,
  idOf: (part: string, type: CanvasElement['type']) => string | undefined,
): { el: CanvasElement; part: string }[] {
  const drawn = graphChildren(diagram, width, height, look, idOf)
  if (!diagram.nodes.some((n) => n.collapsed)) return drawn
  const nodes = diagram.nodes.map(({ collapsed: _was, ...n }) => n)
  const shown = new Map(drawn.map(({ el, part }) => [`${el.type} ${part}`, el.id]))
  const parts = new Set(drawn.map(({ part }) => part))
  const all = graphChildren(
    { ...diagram, nodes },
    width,
    height,
    look,
    (part, type) => shown.get(`${type} ${part}`) ?? idOf(part, type),
  )
  return [
    ...drawn,
    ...all
      .filter(({ part }) => part && !parts.has(part))
      .map(({ el, part }) => ({ el: { ...el, hidden: true }, part })),
  ]
}

/** a colour read from a file is in small letters, a theme's in capitals */
const spelled = (value: unknown) => JSON.stringify(value)?.toLowerCase()

/**
 * The accents a new node is drawn with: `accents`, or after a recolour what it made of them
 * (`drawn`: an accent and the colour a shape of it has now). One shape with an accent's own
 * colour says that the others were coloured by hand, which a new node does not follow.
 */
function accentsNow(accents: readonly string[], drawn: [string, unknown][]): readonly string[] {
  const usual = new Set(accents.map(spelled))
  const now = new Map<string | undefined, string>()
  for (const [accent, value] of drawn) {
    const color = typeof value === 'string' ? colorKey(value) : null
    // the recolour of the accents alone leaves a grey one
    if (!color || (usual.has(spelled(color)) && !isNeutral(color))) return accents
    if (!now.has(spelled(accent))) now.set(spelled(accent), color)
  }
  const moved = [...now.values()].filter((c) => !usual.has(spelled(c)))
  if (!moved.length) return accents
  return accents.map((a, i) => now.get(spelled(a)) ?? moved[i % moved.length]!)
}

/**
 * A mind map's or a flowchart's children (docs/spec/diagrams.md, Look): what the user changed
 * of a child, seen by drawing `was` (the diagram before the op) again, stays; without `was` the
 * layout is new and gives its look to all.
 */
function drawGraph(
  diagram: Diagram,
  width: number,
  height: number,
  look: GraphLook,
  previous: Map<string, Parts>,
  was?: Diagram,
): { children: CanvasElement[]; parts: Record<string, string> } {
  const partOf = (part: string, type: string) => {
    const p = previous.get(part)
    return p?.[type === 'image' ? 'picture' : (type as 'shape' | 'text' | 'line')]
  }
  const idOf = (part: string, type: string) => partOf(part, type)?.id
  const given = new Map(
    was ? graphParts(was, width, height, look, idOf).map(({ el }) => [el.id, el] as const) : [],
  )
  const pairs = [...previous.values()].flatMap(({ shape }): [string, unknown][] => {
    const first = shape && given.get(shape.id)
    return first?.type === 'shape' ? [[first.stroke, shape!.stroke]] : []
  })
  const accents = accentsNow(look.palette.accents, pairs)
  const now = { ...look, palette: { ...look.palette, accents } }
  const colors = new Map<string, Partial<ShapeElement & TextElement>>(
    accents === look.palette.accents
      ? []
      : graphParts(diagram, width, height, now, idOf).map(({ el, part }) => [
          `${el.type} ${part}`,
          Object.fromEntries(
            Object.entries(el).filter(([key]) => ['fill', 'stroke', 'color'].includes(key)),
          ),
        ]),
  )
  const parts: Record<string, string> = {}
  /** the widths the kept links have, by the layout's own for them */
  const widths = new Map<number, Set<number>>()
  const added: LineElement[] = []
  const children = graphParts(diagram, width, height, look, idOf).map(({ el, part }) => {
    parts[el.id] = part
    const old = partOf(part, el.type)
    if (!old) {
      if (el.type === 'line') added.push(el)
      return Object.assign(el, colors.get(`${el.type} ${part}`))
    }
    const usual = el.type === 'line' ? el.strokeWidth : 0
    const first = given.get(old.id) as unknown as Record<string, unknown> | undefined
    const own = Object.entries(old).filter(([key, value]) =>
      PLACED.has(key)
        ? false
        : was
          ? spelled(value) !== spelled(first?.[key])
          : !LAYOUT_LOOK.has(key),
    )
    const next = Object.assign(el, Object.fromEntries(own)) as CanvasElement
    // its own runs still say the old text
    if (next.type === 'text' && old.type === 'text' && own.some(([key]) => key === 'paragraphs')) {
      const { text } = next
      next.text = old.text
      retext(next, text)
      if (text !== old.text) redirect(next, false)
    }
    if (next.type === 'line')
      widths.set(usual, (widths.get(usual) ?? new Set()).add(next.strokeWidth))
    return next
  })
  // a group made larger or smaller keeps its lines' widths: a new link is as wide as the others
  for (const line of added) {
    const same = widths.get(line.strokeWidth)
    if (same?.size === 1) line.strokeWidth = [...same][0]!
  }
  return { children, parts }
}

/**
 * The diagram's children laid out in a `width` × `height` box and the node each draws.
 * A node's children from `previous` keep their ids and their own look (text runs, colours,
 * outline); a new layout (`restyle`) gives them its colours again. `turned`: they were drawn the
 * other way round.
 */
function draw(
  diagram: Diagram,
  width: number,
  height: number,
  previous = new Map<string, Parts>(),
  restyle = false,
  turned = false,
  was?: Diagram,
): { children: CanvasElement[]; parts: Record<string, string> } {
  const out = layoutDiagram(diagram, width, height)
  const pairs = (was ? layoutDiagram(was, width, height).nodes : []).flatMap(
    ({ nodeId, shape }): [string, unknown][] => {
      const kept = previous.get(nodeId)?.shape
      return shape && kept ? [[ACCENT[shape.accent % ACCENT.length]!, kept.fill]] : []
    },
  )
  const accents = accentsNow(ACCENT, pairs)
  const nodes = new Map(diagram.nodes.map((n) => [n.id, n]))
  const children: CanvasElement[] = []
  const parts: Record<string, string> = {}
  // a connector is of no node: ''
  const add = (el: CanvasElement, nodeId = '') => {
    children.push(el)
    parts[el.id] = nodeId
  }
  for (const item of out.nodes) {
    const old = previous.get(item.nodeId)
    const node = nodes.get(item.nodeId)!
    const s = item.shape
    if (s) {
      const path = s.points
        ? polygon(s.points)
        : s.geometry === 'pentagon-arrow'
          ? PENTAGON_ARROW
          : undefined
      const look = {
        fill: accents[s.accent % accents.length]!,
        stroke: WHITE,
        strokeWidth: 2,
      }
      const shape: ShapeElement = {
        ...createShape(look),
        ...(old?.shape ? (restyle ? { id: old.shape.id } : old.shape) : {}),
        x: s.x,
        y: s.y,
        width: s.width,
        height: s.height,
        rotation: s.rotation ?? 0,
        opacity: s.opacity,
        shapeId: SHAPE_IDS[s.geometry],
      }
      if (path) shape.path = path
      else delete shape.path
      add(shape, item.nodeId)
    }
    const t = item.text
    // Office writes white on all its accents; on another colour, what reads better
    const onShape = (accent: number) =>
      accents === ACCENT
        ? WHITE
        : boxColors({ accent, tone: 'solid' }, { ...OFFICE_PALETTE, accents }).text
    const defaults = {
      color: t.dark || !s ? INK : onShape(s.accent),
      align: t.align,
      verticalAlign: s ? ('middle' as const) : ('top' as const),
      autoHeight: false,
    }
    const text: TextElement = {
      ...createText({ ...defaults, ...(old?.text ? {} : written(node.text)) }),
      ...(old?.text ?? {}),
      ...(restyle || !old?.text ? defaults : {}),
      x: t.x,
      y: t.y,
      width: t.width,
      height: t.height,
      rotation: 0,
      fontSize: Math.round(t.fontSize),
    }
    if (old?.text && (turned || text.text !== node.text)) {
      retext(text, node.text)
      // a new layout has given the box its side
      redirect(text, turned && !restyle)
    }
    add(text, item.nodeId)
    if (item.picture && safeImageSrc(node.picture))
      add(
        {
          ...createImage(),
          ...(old?.picture ?? {}),
          ...item.picture,
          rotation: 0,
          src: node.picture!,
        },
        item.nodeId,
      )
  }
  for (const c of out.connectors) {
    if (c.kind === 'arrow')
      add(
        createShape({
          shapeId: 'arrow-right',
          x: c.x,
          y: c.y,
          width: c.width,
          height: c.height,
          rotation: Math.round(c.rotation),
          fill: LIGHT,
          strokeWidth: 0,
        }),
      )
    else {
      // a line runs through its box's middle, turned about the box's centre
      const length = Math.hypot(c.x2 - c.x1, c.y2 - c.y1)
      add(
        createLine({
          x: (c.x1 + c.x2) / 2 - length / 2,
          y: (c.y1 + c.y2) / 2 - 1,
          width: length,
          height: 2,
          rotation: Math.round((Math.atan2(c.y2 - c.y1, c.x2 - c.x1) * 180) / Math.PI),
          stroke: accents[0]!,
          strokeWidth: 2,
        }),
      )
    }
  }
  for (const el of children) {
    el.x = Math.round(el.x)
    el.y = Math.round(el.y)
    el.width = Math.max(1, Math.round(el.width))
    el.height = Math.max(1, Math.round(el.height))
    // a mind map's or a flowchart's collapsed branch: there is none here
    if (restyle) delete el.hidden
  }
  return { children, parts }
}

/** a new diagram group in a `width` × `height` box at 0, 0 (the caller places it) */
export function diagramGroup(
  diagram: Diagram,
  width: number,
  height: number,
  look: GraphLook = OFFICE_LOOK,
): GroupElement {
  const { children, parts } = isGraphLayout(diagram.layout)
    ? drawGraph(diagram, width, height, look, new Map())
    : draw(diagram, width, height)
  return {
    id: uid(),
    type: 'group',
    x: 0,
    y: 0,
    width: Math.round(width),
    height: Math.round(height),
    rotation: 0,
    opacity: 1,
    name: nameOf(diagram.layout),
    diagram,
    diagramParts: parts,
    children,
  }
}

/**
 * Reads the node texts typed into the group's text boxes back into its diagram. A node
 * whose text box is gone keeps its own text; a link whose label is gone has none.
 */
export function syncDiagramText(group: DiagramGroup): Diagram {
  const parts = partsOf(group)
  const drawn = new Set(Object.values(group.diagramParts ?? {}))
  const label = <T extends { label?: string }>(of: T, part: string): T => {
    if (!of.label || !drawn.has(part)) return of
    const text = parts.get(part)?.text?.text
    if (text === of.label) return of
    const { label: _was, ...rest } = of
    return (text ? { ...rest, label: text } : rest) as T
  }
  return {
    ...group.diagram,
    nodes: group.diagram.nodes.map((node) => {
      const n = label(node, `label:${node.id}`)
      const text = parts.get(n.id)?.text?.text
      const links = n.links?.map((l) => label(l, `link:${n.id}>${l.to}`))
      return {
        ...n,
        ...(text !== undefined ? { text } : {}),
        ...(links ? { links } : {}),
      }
    }),
  }
}

/**
 * One core op on a diagram group, in place: the typed text read back first, then the
 * children laid out again in the group's box, what else is in the group kept below or above. Returns the node the op made or moved and the
 * id of that node's text box. Throws DiagramOpError when the op cannot apply.
 */
export function editDiagram(group: DiagramGroup, op: DiagramOp, look: GraphLook = OFFICE_LOOK) {
  const was = syncDiagramText(group)
  const { diagram, nodeId } = applyDiagramOp(was, op)
  // an outline in Mermaid's text brings its layout
  redrawDiagram(group, diagram, look, op.op === 'setLayout' || diagram.layout !== was.layout)
  return { nodeId, textId: nodeId ? nodeTextIds(group)[nodeId] : undefined }
}

/** draws `diagram` in the group's place; `restyle`: its layout is new */
export function redrawDiagram(
  group: DiagramGroup,
  diagram: Diagram,
  look: GraphLook,
  restyle = false,
): void {
  const previous = partsOf(group)
  const was = syncDiagramText(group)
  if (restyle) group.name = nameOf(diagram.layout)
  const { width, height } = group
  // typed text may have another direction than what was drawn
  const turned = isRightToLeft(group.diagram) !== isRightToLeft(diagram)
  const { children, parts } = isGraphLayout(diagram.layout)
    ? drawGraph(diagram, width, height, look, previous, restyle ? undefined : was)
    : draw(diagram, width, height, previous, restyle, turned, restyle ? undefined : was)
  // without parts the children are a file's drawing, which ours takes the place of
  const drawn = group.diagramParts
  const first = group.children.findIndex((c) => drawn && Object.hasOwn(drawn, c.id))
  const kept = (c: CanvasElement) => drawn && !Object.hasOwn(drawn, c.id)
  group.children = [
    ...group.children.slice(0, Math.max(0, first)).filter(kept),
    ...children,
    ...group.children.slice(Math.max(0, first)).filter(kept),
  ]
  group.diagram = diagram
  group.diagramParts = parts
}

/** each drawn node's text box id */
export function nodeTextIds(group: DiagramGroup): Record<string, string> {
  const out: Record<string, string> = {}
  const parts = partsOf(group)
  for (const { id } of group.diagram.nodes) {
    const text = parts.get(id)?.text
    if (text) out[id] = text.id
  }
  return out
}
