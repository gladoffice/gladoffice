// SPDX-License-Identifier: Apache-2.0
// The SmartArt outline (docs/spec/smartart.md, Model).
import { firstStrongDir } from '@gladoffice/platform/text-direction'

/** mind maps and flowcharts: nodes joined by links (docs/spec/diagrams.md) */
export const GRAPH_LAYOUTS = ['mind-map', 'flowchart-down', 'flowchart-right'] as const
export const isGraphLayout = (layout: DiagramLayout) =>
  GRAPH_LAYOUTS.includes(layout as (typeof GRAPH_LAYOUTS)[number])
export const isFlowchart = (layout: DiagramLayout) =>
  layout === 'flowchart-down' || layout === 'flowchart-right'

/** PowerPoint's own layouts */
export const OFFICE_LAYOUTS = [
  'basic-list',
  'vertical-bullet-list',
  'basic-process',
  'chevron-process',
  'basic-cycle',
  'org-chart',
  'basic-pyramid',
  'basic-matrix',
  'basic-venn',
  'radial',
] as const
export type OfficeLayout = (typeof OFFICE_LAYOUTS)[number]
export const DIAGRAM_LAYOUTS = [...OFFICE_LAYOUTS, ...GRAPH_LAYOUTS] as const

export type DiagramLayout = (typeof DIAGRAM_LAYOUTS)[number]

/** what an op or an outline cannot do, in a sentence for its caller */
export class DiagramOpError extends Error {}

/** Office's names of the layouts, in English: each app's dictionary translates them */
export const DIAGRAM_LAYOUT_NAMES: Record<DiagramLayout, string> = {
  'basic-list': 'Basic Block List',
  'vertical-bullet-list': 'Vertical Bullet List',
  'basic-process': 'Basic Process',
  'chevron-process': 'Basic Chevron Process',
  'basic-cycle': 'Basic Cycle',
  'org-chart': 'Organization Chart',
  'basic-pyramid': 'Basic Pyramid',
  'basic-matrix': 'Basic Matrix',
  'basic-venn': 'Basic Venn',
  radial: 'Basic Radial',
  'mind-map': 'Mind map',
  'flowchart-down': 'Flowchart',
  'flowchart-right': 'Flowchart, left to right',
}

const WORD_PICTURE = /^data:(image\/(?:png|jpeg|gif));base64,([A-Za-z0-9+/]+={0,2})$/

/** a node picture as bytes Word and PowerPoint hold (PNG, JPEG or GIF in a data URL), else null */
export function pictureBytes(
  src: string,
): { mime: 'image/png' | 'image/jpeg' | 'image/gif'; base64: string } | null {
  const m = WORD_PICTURE.exec(src)
  return m ? { mime: m[1] as 'image/png' | 'image/jpeg' | 'image/gif', base64: m[2]! } : null
}

/** limits a diagram keeps (normalizeDiagram, the ops): a crafted file only needs to fail safely */
export const MAX_DIAGRAM_NODES = 500
export const MAX_DIAGRAM_LEVEL = 32
export const MAX_NODE_LINKS = 20

export const NODE_KINDS = ['step', 'start', 'decision', 'end'] as const
export type NodeKind = (typeof NODE_KINDS)[number]

export interface NodeLink {
  to: string
  label?: string
}

export interface DiagramNode {
  id: string
  text: string
  /** 0 is a top-level node; the parent is the nearest earlier node one level up */
  level: number
  picture?: string
  /** a flowchart's node (docs/spec/diagrams.md, Model); absent: a step */
  kind?: Exclude<NodeKind, 'step'>
  /** the text on the link that reaches it from the node before it */
  label?: string
  links?: NodeLink[]
  /** what is below it is not drawn (docs/spec/diagrams.md, Collapsing a branch) */
  collapsed?: true
}

export interface Diagram {
  layout: DiagramLayout
  nodes: DiagramNode[]
  /** the way it runs whatever its text says (a file's, a right-to-left table's); absent: as its
   * text does */
  rtl?: boolean
}

export const isRightToLeft = ({ rtl, nodes }: Diagram): boolean =>
  rtl ?? firstStrongDir(nodes.map((n) => n.text).join('\n')) === 'rtl'

/** the index after `i`'s subtree */
export function subtreeEnd(nodes: readonly DiagramNode[], i: number): number {
  const level = nodes[i]!.level
  let j = i + 1
  while (j < nodes.length && nodes[j]!.level > level) j++
  return j
}

/** the indexes of `i`'s direct children, or of the top-level nodes when `i` is -1 */
export function childIndexes(nodes: readonly DiagramNode[], i: number): number[] {
  const level = i < 0 ? 0 : nodes[i]!.level + 1
  const end = i < 0 ? nodes.length : subtreeEnd(nodes, i)
  const out: number[] = []
  for (let j = i + 1; j < end; j++) if (nodes[j]!.level === level) out.push(j)
  return out
}

/** drops each link to no node, to its own node or named twice; in place on `nodes` */
export function tidyLinks(nodes: DiagramNode[]): void {
  const ids = new Set(nodes.map((n) => n.id))
  nodes.forEach((n, i) => {
    if (!n.links) return
    const to = new Set([n.id])
    const links: NodeLink[] = []
    for (const l of n.links) {
      if (!l || !ids.has(l.to) || to.has(l.to) || links.length >= MAX_NODE_LINKS) continue
      to.add(l.to)
      links.push({
        to: l.to,
        ...(typeof l.label === 'string' && l.label ? { label: l.label } : {}),
      })
    }
    const { links: _had, ...rest } = n
    nodes[i] = links.length ? { ...rest, links } : rest
  })
}

/** a drawn link; `of`: the hidden node it goes to */
export type ShownLink = NodeLink & { of?: string }

/** the nodes that are drawn, a link to a hidden one going to the node that hides it, and how many
 * nodes each collapsed one hides */
export function shownNodes(all: readonly DiagramNode[]) {
  const nodes: DiagramNode[] = []
  const hides = new Map<string, number>()
  const standsIn = new Map<string, string>()
  for (let i = 0; i < all.length;) {
    const node = all[i]!
    nodes.push(node)
    const end = node.collapsed ? subtreeEnd(all, i) : i + 1
    if (end > i + 1) hides.set(node.id, end - i - 1)
    while (++i < end) standsIn.set(all[i]!.id, node.id)
  }
  nodes.forEach((n, i) => {
    if (!n.links?.some((l) => standsIn.has(l.to))) return
    const reached = new Set([n.id])
    const links = n.links.flatMap((l): ShownLink[] => {
      const to = standsIn.get(l.to) ?? l.to
      if (reached.has(to)) return []
      reached.add(to)
      return [{ ...l, to, of: l.to }]
    })
    nodes[i] = { ...n, links }
  })
  return { nodes, hides }
}

/** a fresh id: `n` and one more than the largest number among the ids */
export function nextNodeId(nodes: readonly DiagramNode[]): string {
  let max = 0
  for (const n of nodes) {
    const m = /^n(\d+)$/.exec(n.id)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `n${max + 1}`
}

/** a diagram from labels and levels, ids n1, n2, … */
export function createDiagram(
  layout: DiagramLayout,
  labels: readonly string[],
  levels: readonly number[] = [],
): Diagram {
  return normalizeDiagram({
    layout,
    nodes: labels.map((text, i) => ({ id: `n${i + 1}`, text, level: levels[i] ?? 0 })),
  })
}

/** the outline each layout is inserted with (docs/spec/smartart.md, Element and editor) */
export function sampleDiagram(layout: DiagramLayout, text: string): Diagram {
  if (isFlowchart(layout)) {
    const d = createDiagram(layout, [text, text, text, text, text, text], [0, 0, 0, 1, 1, 0])
    d.nodes[0]!.kind = 'start'
    d.nodes[2]!.kind = 'decision'
    d.nodes[5]!.kind = 'end'
    return d
  }
  const levels =
    layout === 'org-chart'
      ? [0, 1, 1, 1]
      : layout === 'radial'
        ? [0, 1, 1, 1, 1]
        : layout === 'mind-map'
          ? [0, 1, 2, 2, 1, 1, 1]
          : [0, 0, 0]
  return createDiagram(
    layout,
    levels.map(() => text),
    levels,
  )
}

/**
 * Restores the outline invariants on anything read from a file: at least one node, the
 * first at level 0, no level more than one deeper than the one before, unique ids.
 */
export function normalizeDiagram(value: unknown): Diagram {
  const v = (value ?? {}) as Partial<Diagram>
  const layout = DIAGRAM_LAYOUTS.includes(v.layout as DiagramLayout)
    ? (v.layout as DiagramLayout)
    : 'basic-list'
  const nodes: DiagramNode[] = []
  const seen = new Set<string>()
  for (const raw of Array.isArray(v.nodes) ? v.nodes : []) {
    if (nodes.length >= MAX_DIAGRAM_NODES) break
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Partial<DiagramNode>
    const prev = nodes.length ? nodes[nodes.length - 1]!.level + 1 : 0
    const level = Number.isInteger(r.level)
      ? Math.max(0, Math.min(prev, MAX_DIAGRAM_LEVEL, r.level!))
      : 0
    const node: DiagramNode = {
      id: typeof r.id === 'string' && r.id && !seen.has(r.id) ? r.id : '',
      text: typeof r.text === 'string' ? r.text : '',
      level,
    }
    if (typeof r.picture === 'string' && r.picture) node.picture = r.picture
    if (r.kind && NODE_KINDS.includes(r.kind) && (r.kind as NodeKind) !== 'step') node.kind = r.kind
    if (typeof r.label === 'string' && r.label) node.label = r.label
    if (Array.isArray(r.links)) node.links = r.links
    if (r.collapsed === true) node.collapsed = true
    if (node.id) seen.add(node.id)
    nodes.push(node)
  }
  for (const n of nodes)
    if (!n.id) {
      n.id = nextNodeId(nodes)
      seen.add(n.id)
    }
  if (!nodes.length) nodes.push({ id: 'n1', text: '', level: 0 })
  tidyLinks(nodes)
  return { layout, nodes, ...(typeof v.rtl === 'boolean' ? { rtl: v.rtl } : {}) }
}
