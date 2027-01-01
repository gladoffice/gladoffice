// SPDX-License-Identifier: Apache-2.0
// Node operations (docs/spec/smartart.md, Operations): each returns a new diagram.
import {
  DIAGRAM_LAYOUTS,
  DiagramOpError,
  isGraphLayout,
  MAX_DIAGRAM_LEVEL,
  MAX_DIAGRAM_NODES,
  MAX_NODE_LINKS,
  nextNodeId,
  NODE_KINDS,
  subtreeEnd,
  tidyLinks,
  type Diagram,
  type DiagramLayout,
  type DiagramNode,
  type NodeKind,
} from './model'
import { diagramFromText } from './outline-text'

const DEEPEST = `a diagram goes at most ${MAX_DIAGRAM_LEVEL} levels deep`

export type DiagramOp =
  | { op: 'add'; after?: string; text?: string; child?: boolean }
  | { op: 'remove'; id: string }
  | { op: 'promote'; id: string }
  | { op: 'demote'; id: string }
  | { op: 'moveUp'; id: string }
  | { op: 'moveDown'; id: string }
  | { op: 'move'; id: string; to: string }
  | { op: 'collapse'; id: string }
  | { op: 'expand'; id: string }
  | { op: 'setLayout'; layout: DiagramLayout }
  | { op: 'setText'; id: string; text: string }
  | { op: 'setPicture'; id: string; picture: string | null }
  // docs/spec/diagrams.md, Operations
  | { op: 'setKind'; id: string; kind: NodeKind }
  | { op: 'setLabel'; id: string; text: string }
  | { op: 'link'; id: string; to: string; text?: string }
  | { op: 'unlink'; id: string; to: string }
  | { op: 'setOutline'; text: string }

const indexOf = (nodes: readonly DiagramNode[], id: string): number => {
  const i = nodes.findIndex((n) => n.id === id)
  if (i < 0) throw new DiagramOpError(`there is no node "${id}"`)
  return i
}

/** the index where the previous sibling's subtree starts, or -1 for a first child */
function previousSibling(nodes: readonly DiagramNode[], i: number): number {
  const level = nodes[i]!.level
  for (let j = i - 1; j >= 0; j--) {
    if (nodes[j]!.level === level) return j
    if (nodes[j]!.level < level) return -1
  }
  return -1
}

const shift = (nodes: DiagramNode[], from: number, to: number, by: number) => {
  for (let j = from; j < to; j++) nodes[j] = { ...nodes[j]!, level: nodes[j]!.level + by }
}

/** shows what is below nodes[i]: a node that goes there must not vanish */
const open = (nodes: DiagramNode[], i: number) => {
  const { collapsed: _was, ...rest } = nodes[i]!
  nodes[i] = rest
}

/** swaps the adjacent ranges [a, b) and [b, c) */
const swap = (nodes: DiagramNode[], a: number, b: number, c: number) =>
  nodes.splice(a, c - a, ...nodes.slice(b, c), ...nodes.slice(a, b))

export function applyDiagramOp(
  diagram: Diagram,
  op: DiagramOp,
): { diagram: Diagram; nodeId?: string } {
  const nodes = diagram.nodes.slice()
  const done = (nodeId?: string) => ({ diagram: { ...diagram, nodes }, nodeId })
  switch (op.op) {
    case 'add': {
      if (nodes.length >= MAX_DIAGRAM_NODES)
        throw new DiagramOpError(`a diagram holds at most ${MAX_DIAGRAM_NODES} nodes`)
      const node: DiagramNode = { id: nextNodeId(nodes), text: op.text ?? '', level: 0 }
      if (op.after === undefined) {
        if (op.child) throw new DiagramOpError('a child needs the node it goes under')
        nodes.push(node)
        return done(node.id)
      }
      const i = indexOf(nodes, op.after)
      node.level = nodes[i]!.level + (op.child ? 1 : 0)
      if (node.level > MAX_DIAGRAM_LEVEL) throw new DiagramOpError(DEEPEST)
      if (op.child) open(nodes, i)
      nodes.splice(subtreeEnd(nodes, i), 0, node)
      return done(node.id)
    }
    case 'remove': {
      const i = indexOf(nodes, op.id)
      if (nodes[i]!.level === 0 && nodes.filter((n) => n.level === 0).length === 1)
        throw new DiagramOpError('the only top-level node cannot be removed')
      nodes.splice(i, subtreeEnd(nodes, i) - i)
      tidyLinks(nodes)
      return done()
    }
    case 'promote': {
      const i = indexOf(nodes, op.id)
      if (nodes[i]!.level === 0) throw new DiagramOpError('a top-level node cannot be promoted')
      const end = subtreeEnd(nodes, i)
      // the nodes after it under its old parent go under it
      if (nodes[end]?.level === nodes[i]!.level) open(nodes, i)
      shift(nodes, i, end, -1)
      return done(op.id)
    }
    case 'demote': {
      const i = indexOf(nodes, op.id)
      const under = previousSibling(nodes, i)
      if (under < 0)
        throw new DiagramOpError('a first child cannot be demoted: it has no node to go under')
      const end = subtreeEnd(nodes, i)
      if (nodes.slice(i, end).some((n) => n.level >= MAX_DIAGRAM_LEVEL))
        throw new DiagramOpError(DEEPEST)
      shift(nodes, i, subtreeEnd(nodes, i), 1)
      open(nodes, under)
      return done(op.id)
    }
    case 'moveUp': {
      const i = indexOf(nodes, op.id)
      const p = previousSibling(nodes, i)
      if (p < 0) throw new DiagramOpError('the first child cannot move up')
      swap(nodes, p, i, subtreeEnd(nodes, i))
      return done(op.id)
    }
    case 'moveDown': {
      const i = indexOf(nodes, op.id)
      const end = subtreeEnd(nodes, i)
      if (end >= nodes.length || nodes[end]!.level !== nodes[i]!.level)
        throw new DiagramOpError('the last child cannot move down')
      swap(nodes, i, end, subtreeEnd(nodes, end))
      return done(op.id)
    }
    case 'move': {
      const i = indexOf(nodes, op.id)
      const end = subtreeEnd(nodes, i)
      const at = indexOf(nodes, op.to)
      if (at >= i && at < end)
        throw new DiagramOpError('a node cannot go under itself or a node below it')
      const by = nodes[at]!.level + 1 - nodes[i]!.level
      shift(nodes, i, end, by)
      if (nodes.slice(i, end).some((n) => n.level > MAX_DIAGRAM_LEVEL))
        throw new DiagramOpError(DEEPEST)
      const branch = nodes.splice(i, end - i)
      const under = indexOf(nodes, op.to)
      const into = subtreeEnd(nodes, under)
      if (into === i && !by) throw new DiagramOpError('it is the last node there already')
      nodes.splice(into, 0, ...branch)
      open(nodes, under)
      return done(op.id)
    }
    case 'collapse':
    case 'expand': {
      const i = indexOf(nodes, op.id)
      const collapse = op.op === 'collapse'
      if (!isGraphLayout(diagram.layout))
        throw new DiagramOpError('only a mind map or a flowchart has branches to collapse')
      if (subtreeEnd(nodes, i) === i + 1 || collapse === !!nodes[i]!.collapsed)
        throw new DiagramOpError(`node "${op.id}" has nothing to ${op.op}`)
      open(nodes, i)
      if (collapse) nodes[i] = { ...nodes[i]!, collapsed: true }
      return done(op.id)
    }
    case 'setLayout':
      return { diagram: { ...diagram, layout: op.layout, nodes } }
    case 'setText': {
      const i = indexOf(nodes, op.id)
      nodes[i] = { ...nodes[i]!, text: op.text }
      return done(op.id)
    }
    case 'setPicture': {
      const i = indexOf(nodes, op.id)
      const { picture: _drop, ...rest } = nodes[i]!
      nodes[i] = op.picture ? { ...rest, picture: op.picture } : rest
      return done(op.id)
    }
    case 'setKind': {
      const i = indexOf(nodes, op.id)
      const { kind: _drop, ...rest } = nodes[i]!
      nodes[i] = op.kind === 'step' ? rest : { ...rest, kind: op.kind }
      return done(op.id)
    }
    case 'setLabel': {
      const i = indexOf(nodes, op.id)
      const { label: _drop, ...rest } = nodes[i]!
      nodes[i] = op.text ? { ...rest, label: op.text } : rest
      return done(op.id)
    }
    case 'link': {
      const i = indexOf(nodes, op.id)
      indexOf(nodes, op.to)
      if (op.id === op.to) throw new DiagramOpError('a node cannot link to itself')
      const links = nodes[i]!.links ?? []
      const link = { to: op.to, ...(op.text ? { label: op.text } : {}) }
      const at = links.findIndex((l) => l.to === op.to)
      if (at < 0 && links.length >= MAX_NODE_LINKS)
        throw new DiagramOpError(`a node holds at most ${MAX_NODE_LINKS} links`)
      nodes[i] = {
        ...nodes[i]!,
        links: at < 0 ? [...links, link] : links.map((l, k) => (k === at ? link : l)),
      }
      return done(op.id)
    }
    case 'unlink': {
      const i = indexOf(nodes, op.id)
      const links = nodes[i]!.links ?? []
      if (!links.some((l) => l.to === op.to))
        throw new DiagramOpError(`node "${op.id}" has no link to "${op.to}"`)
      nodes[i] = { ...nodes[i]!, links: links.filter((l) => l.to !== op.to) }
      tidyLinks(nodes)
      return done(op.id)
    }
    case 'setOutline':
      return { diagram: { ...diagram, ...diagramFromText(diagram.layout, op.text, diagram) } }
  }
}

const isText = (x: unknown) => typeof x === 'string'
const FIELD_KINDS = {
  id: [isText, 'a string'],
  text: [isText, 'a string'],
  flag: [(x: unknown) => typeof x === 'boolean', 'true or false'],
  layout: [
    (x: unknown) => DIAGRAM_LAYOUTS.includes(x as DiagramLayout),
    `one of ${DIAGRAM_LAYOUTS.join('/')}`,
  ],
  picture: [(x: unknown) => x === null || isText(x), 'a data:image URL or null'],
  kind: [(x: unknown) => NODE_KINDS.includes(x as NodeKind), `one of ${NODE_KINDS.join('/')}`],
} as const
type FieldKind = keyof typeof FIELD_KINDS

// each op's fields and whether it may leave them out
const OP_FIELDS: Record<DiagramOp['op'], Record<string, [FieldKind, boolean?]>> = {
  add: { after: ['id', true], text: ['text', true], child: ['flag', true] },
  remove: { id: ['id'] },
  promote: { id: ['id'] },
  demote: { id: ['id'] },
  moveUp: { id: ['id'] },
  moveDown: { id: ['id'] },
  move: { id: ['id'], to: ['id'] },
  collapse: { id: ['id'] },
  expand: { id: ['id'] },
  setLayout: { layout: ['layout'] },
  setText: { id: ['id'], text: ['text'] },
  setPicture: { id: ['id'], picture: ['picture'] },
  setKind: { id: ['id'], kind: ['kind'] },
  setLabel: { id: ['id'], text: ['text'] },
  link: { id: ['id'], to: ['id'], text: ['text', true] },
  unlink: { id: ['id'], to: ['id'] },
  setOutline: { text: ['text'] },
}

/** an op from an agent or a script, checked field by field (applyDiagramOp trusts its input) */
export function checkDiagramOp(value: unknown): DiagramOp {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  if (typeof v.op !== 'string' || !Object.hasOwn(OP_FIELDS, v.op))
    throw new DiagramOpError(`op must be one of ${Object.keys(OP_FIELDS).join('/')}`)
  const op: Record<string, unknown> = { op: v.op }
  for (const [field, [kind, optional]] of Object.entries(OP_FIELDS[v.op as DiagramOp['op']])) {
    if (v[field] === undefined && optional) continue
    const [ok, what] = FIELD_KINDS[kind]
    if (!ok(v[field])) throw new DiagramOpError(`${field} must be ${what}`)
    op[field] = v[field]
  }
  return op as DiagramOp
}

/** a node panel button (Slides, the design editors and Docs) on the node acted on */
export type DiagramAction =
  | 'add'
  | 'addChild'
  | 'remove'
  | 'promote'
  | 'demote'
  | 'moveUp'
  | 'moveDown'
  | 'collapse'
  | 'expand'
  | { layout: DiagramLayout }
  | { picture: string | null }
  | { kind: NodeKind }
  | { moveTo: string }
  | { outline: string }

/** the op a node panel action is on node `id` */
export function actionOp(action: DiagramAction, id: string): DiagramOp {
  if (typeof action === 'string')
    return action === 'add' || action === 'addChild'
      ? { op: 'add', after: id, child: action === 'addChild' }
      : { op: action, id }
  if ('layout' in action) return { op: 'setLayout', layout: action.layout }
  if ('kind' in action) return { op: 'setKind', id, kind: action.kind }
  if ('moveTo' in action) return { op: 'move', id, to: action.moveTo }
  if ('outline' in action) return { op: 'setOutline', text: action.outline }
  return { op: 'setPicture', id, picture: action.picture }
}

/** whether the action applies to the node */
export function canApplyAction(diagram: Diagram, nodeId: string, action: DiagramAction): boolean {
  try {
    applyDiagramOp(diagram, actionOp(action, nodeId))
    return true
  } catch (e) {
    if (e instanceof DiagramOpError) return false
    throw e
  }
}
