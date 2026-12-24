// SPDX-License-Identifier: Apache-2.0
// A SmartArt diagram as a group (docs/spec/smartart.md, Element and editor): the group keeps
// the outline in `diagram` and which child draws which node in `diagramParts`; its children
// are drawn from @gladoffice/diagram-core's layout, in PowerPoint's default look (Office
// accents, white text and outlines), and keep the user's own look through node ops.
import {
  applyDiagramOp,
  DIAGRAM_COLORS,
  DIAGRAM_LAYOUT_NAMES,
  DIAGRAM_LAYOUTS,
  layoutDiagram,
  type Diagram,
  type DiagramLayout,
  type DiagramOp,
  type NodeGeometry,
} from '@gladoffice/diagram-core'
import type { CanvasElement, GroupElement, ImageElement, ShapeElement, TextElement } from '../types'
import { uid } from '../utils/id'
import { createImage, createLine, createShape, createText } from '../utils/factory'
import { setPlainText } from '../text/runs'
import { safeImageSrc } from '../export/safe-image-src'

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

export type DiagramGroup = GroupElement & { diagram: Diagram }
type Parts = { shape?: ShapeElement; text?: TextElement; picture?: ImageElement }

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
    out.set(node, p)
  }
  return out
}

/**
 * The diagram's children laid out in a `width` × `height` box and the node each draws.
 * A node's children from `previous` keep their ids and their own look (text runs, colours,
 * outline); a new layout (`restyle`) gives them its colours again.
 */
function draw(
  diagram: Diagram,
  width: number,
  height: number,
  previous = new Map<string, Parts>(),
  restyle = false,
): { children: CanvasElement[]; parts: Record<string, string> } {
  const out = layoutDiagram(diagram, width, height)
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
        fill: ACCENT[s.accent % ACCENT.length]!,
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
        rotation: 0,
        opacity: s.opacity,
        shapeId: SHAPE_IDS[s.geometry],
      }
      if (path) shape.path = path
      else delete shape.path
      add(shape, item.nodeId)
    }
    const t = item.text
    const defaults = {
      color: t.dark || !s ? INK : WHITE,
      align: t.align,
      verticalAlign: s ? ('middle' as const) : ('top' as const),
      autoHeight: false,
    }
    const text: TextElement = {
      ...createText({ ...defaults, text: node.text }),
      ...(old?.text ?? {}),
      ...(restyle || !old?.text ? defaults : {}),
      x: t.x,
      y: t.y,
      width: t.width,
      height: t.height,
      rotation: 0,
      fontSize: Math.round(t.fontSize),
    }
    if (text.text !== node.text) setPlainText(text, node.text)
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
          stroke: ACCENT[0]!,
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
  }
  return { children, parts }
}

/** a new diagram group in a `width` × `height` box at 0, 0 (the caller places it) */
export function diagramGroup(diagram: Diagram, width: number, height: number): GroupElement {
  const { children, parts } = draw(diagram, width, height)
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
 * whose text box is gone keeps its own text.
 */
export function syncDiagramText(group: DiagramGroup): Diagram {
  const parts = partsOf(group)
  return {
    ...group.diagram,
    nodes: group.diagram.nodes.map((n) => {
      const text = parts.get(n.id)?.text?.text
      return text !== undefined && text !== n.text ? { ...n, text } : n
    }),
  }
}

/**
 * One core op on a diagram group, in place: the typed text read back first, then the
 * children laid out again in the group's box, what else is in the group kept below or above. Returns the node the op made or moved and the
 * id of that node's text box. Throws DiagramOpError when the op cannot apply.
 */
export function editDiagram(group: DiagramGroup, op: DiagramOp) {
  const previous = partsOf(group)
  const { diagram, nodeId } = applyDiagramOp(syncDiagramText(group), op)
  if (op.op === 'setLayout') group.name = nameOf(op.layout)
  const { children, parts } = draw(
    diagram,
    group.width,
    group.height,
    previous,
    op.op === 'setLayout',
  )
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
  return { nodeId, textId: nodeId ? nodeTextIds(group)[nodeId] : undefined }
}

/** each drawn node's text box id */
export function nodeTextIds(group: DiagramGroup): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [node, p] of partsOf(group)) if (p.text) out[node] = p.text.id
  return out
}

/** the node a child of a diagram group draws, if any */
export function nodeOfChild(group: DiagramGroup, childId: string): string | undefined {
  const parts = group.diagramParts ?? {}
  return Object.hasOwn(parts, childId) ? parts[childId] : undefined
}

const linesOf = (text: string) =>
  text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)

/**
 * Whether a file's own drawing still says what its outline says. A diagram from a file shows
 * that drawing until its first node op draws ours in its place, so text typed into the
 * drawing would be lost: from then on the group is plain shapes.
 */
function drawingMatches(group: DiagramGroup): boolean {
  const known = new Set(group.diagram.nodes.flatMap((n) => linesOf(n.text)))
  const says = (els: readonly CanvasElement[]): boolean =>
    els.every((el) =>
      el.type === 'group'
        ? says(el.children)
        : !('text' in el) ||
          typeof el.text !== 'string' ||
          linesOf(el.text).every((line) => known.has(line)),
    )
  return says(group.children)
}

export const isDiagram = (el: CanvasElement | undefined): el is DiagramGroup =>
  el?.type === 'group' &&
  !!el.diagram &&
  !el.autoLayout &&
  (!!el.diagramParts || drawingMatches(el as DiagramGroup))
