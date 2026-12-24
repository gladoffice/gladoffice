// SPDX-License-Identifier: Apache-2.0
// Node operations (docs/spec/smartart.md, Operations): each returns a new diagram.
import {
  DIAGRAM_LAYOUTS,
  MAX_DIAGRAM_LEVEL,
  MAX_DIAGRAM_NODES,
  nextNodeId,
  subtreeEnd,
  type Diagram,
  type DiagramLayout,
  type DiagramNode,
} from './model'

const DEEPEST = `a diagram goes at most ${MAX_DIAGRAM_LEVEL} levels deep`

export type DiagramOp =
  | { op: 'add'; after?: string; text?: string; child?: boolean }
  | { op: 'remove'; id: string }
  | { op: 'promote'; id: string }
  | { op: 'demote'; id: string }
  | { op: 'moveUp'; id: string }
  | { op: 'moveDown'; id: string }
  | { op: 'setLayout'; layout: DiagramLayout }
  | { op: 'setText'; id: string; text: string }
  | { op: 'setPicture'; id: string; picture: string | null }

export class DiagramOpError extends Error {}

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
      nodes.splice(subtreeEnd(nodes, i), 0, node)
      return done(node.id)
    }
    case 'remove': {
      const i = indexOf(nodes, op.id)
      if (nodes[i]!.level === 0 && nodes.filter((n) => n.level === 0).length === 1)
        throw new DiagramOpError('the only top-level node cannot be removed')
      nodes.splice(i, subtreeEnd(nodes, i) - i)
      return done()
    }
    case 'promote': {
      const i = indexOf(nodes, op.id)
      if (nodes[i]!.level === 0) throw new DiagramOpError('a top-level node cannot be promoted')
      shift(nodes, i, subtreeEnd(nodes, i), -1)
      return done(op.id)
    }
    case 'demote': {
      const i = indexOf(nodes, op.id)
      if (previousSibling(nodes, i) < 0)
        throw new DiagramOpError('a first child cannot be demoted: it has no node to go under')
      const end = subtreeEnd(nodes, i)
      if (nodes.slice(i, end).some((n) => n.level >= MAX_DIAGRAM_LEVEL))
        throw new DiagramOpError(DEEPEST)
      shift(nodes, i, subtreeEnd(nodes, i), 1)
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
    case 'setLayout':
      return { diagram: { layout: op.layout, nodes } }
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
  setLayout: { layout: ['layout'] },
  setText: { id: ['id'], text: ['text'] },
  setPicture: { id: ['id'], picture: ['picture'] },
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
  | { layout: DiagramLayout }
  | { picture: string | null }

/** the op a node panel action is on node `id` */
export const actionOp = (action: DiagramAction, id: string): DiagramOp =>
  typeof action === 'object'
    ? 'layout' in action
      ? { op: 'setLayout', layout: action.layout }
      : { op: 'setPicture', id, picture: action.picture }
    : action === 'add' || action === 'addChild'
      ? { op: 'add', after: id, child: action === 'addChild' }
      : { op: action, id }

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
