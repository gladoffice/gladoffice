// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  applyDiagramOp,
  checkDiagramOp,
  createDiagram,
  OFFICE_LAYOUTS,
  diagramFromText,
  DiagramOpError,
  outlineText,
  MAX_DIAGRAM_LEVEL,
  MAX_DIAGRAM_NODES,
  normalizeDiagram,
  type Diagram,
  type DiagramOp,
} from '../src'
import { checkLayout } from './check'

const outline = (d: Diagram) => d.nodes.map((n) => `${'-'.repeat(n.level)}${n.text}`)
// A
// -a1
// -a2
// --x
// B
const sample = () => createDiagram('basic-list', ['A', 'a1', 'a2', 'x', 'B'], [0, 1, 1, 2, 0])
const run = (d: Diagram, op: DiagramOp) => applyDiagramOp(d, op)

it('a branch moves under another node with all below it', () => {
  const d = diagramFromText('mind-map', 'Root\n  A\n    a1\n  B\n    b1\n  C')
  const move = (id: string, to: string) => {
    const { diagram, nodeId } = applyDiagramOp(d, checkDiagramOp({ op: 'move', id, to }))
    expect(nodeId).toBe(id)
    return outlineText(diagram)
  }
  expect(move('n2', 'n5')).toBe('Root\n  B\n    b1\n      A\n        a1\n  C')
  expect(move('n4', 'n2')).toBe('Root\n  A\n    a1\n    B\n      b1\n  C')
  expect(move('n3', 'n1')).toBe('Root\n  A\n  B\n    b1\n  C\n  a1')
  // already there, onto itself, onto a node of its own branch
  for (const [id, to] of [
    ['n6', 'n1'],
    ['n2', 'n2'],
    ['n2', 'n3'],
    ['n1', 'n4'],
    ['n2', 'none'],
  ])
    expect(() => move(id!, to!)).toThrow(DiagramOpError)
  // the first of several top-level nodes leaves the next one first
  const two = diagramFromText('flowchart-down', 'A\n  a1\nB')
  expect(outlineText(applyDiagramOp(two, { op: 'move', id: 'n1', to: 'n3' }).diagram)).toBe(
    'B\n  A\n    a1',
  )
})

describe('diagram ops', () => {
  it('add puts a node after the subtree or as a last child', () => {
    const d = sample()
    const r = run(d, { op: 'add', after: 'n2', text: 'new' })
    expect(r.nodeId).toBe('n6')
    expect(outline(r.diagram)).toEqual(['A', '-a1', '-new', '-a2', '--x', 'B'])
    expect(outline(run(d, { op: 'add', after: 'n3', text: 'new' }).diagram)).toEqual([
      'A',
      '-a1',
      '-a2',
      '--x',
      '-new',
      'B',
    ])
    expect(outline(run(d, { op: 'add', after: 'n1', text: 'c', child: true }).diagram)).toEqual([
      'A',
      '-a1',
      '-a2',
      '--x',
      '-c',
      'B',
    ])
    expect(outline(run(d, { op: 'add', text: 'end' }).diagram)).toEqual([
      'A',
      '-a1',
      '-a2',
      '--x',
      'B',
      'end',
    ])
  })

  it('remove takes the subtree and keeps the last top-level node', () => {
    expect(outline(run(sample(), { op: 'remove', id: 'n3' }).diagram)).toEqual(['A', '-a1', 'B'])
    const one = createDiagram('basic-list', ['A', 'a'], [0, 1])
    expect(() => run(one, { op: 'remove', id: 'n1' })).toThrow(DiagramOpError)
    expect(outline(run(one, { op: 'remove', id: 'n2' }).diagram)).toEqual(['A'])
  })

  it('promote and demote move the subtree one level', () => {
    const d = sample()
    expect(outline(run(d, { op: 'promote', id: 'n3' }).diagram)).toEqual([
      'A',
      '-a1',
      'a2',
      '-x',
      'B',
    ])
    expect(outline(run(d, { op: 'demote', id: 'n3' }).diagram)).toEqual([
      'A',
      '-a1',
      '--a2',
      '---x',
      'B',
    ])
    expect(outline(run(d, { op: 'demote', id: 'n5' }).diagram)).toEqual([
      'A',
      '-a1',
      '-a2',
      '--x',
      '-B',
    ])
    expect(() => run(d, { op: 'promote', id: 'n1' })).toThrow(DiagramOpError)
    expect(() => run(d, { op: 'demote', id: 'n2' })).toThrow(DiagramOpError)
    expect(() => run(d, { op: 'demote', id: 'n1' })).toThrow(DiagramOpError)
  })

  it('move up and down swap sibling subtrees', () => {
    const d = sample()
    expect(outline(run(d, { op: 'moveUp', id: 'n5' }).diagram)).toEqual([
      'B',
      'A',
      '-a1',
      '-a2',
      '--x',
    ])
    expect(outline(run(d, { op: 'moveDown', id: 'n2' }).diagram)).toEqual([
      'A',
      '-a2',
      '--x',
      '-a1',
      'B',
    ])
    expect(() => run(d, { op: 'moveUp', id: 'n2' })).toThrow(DiagramOpError)
    expect(() => run(d, { op: 'moveDown', id: 'n3' })).toThrow(DiagramOpError)
    expect(() => run(d, { op: 'moveDown', id: 'n5' })).toThrow(DiagramOpError)
  })

  it('set layout keeps the outline', () => {
    const r = run(sample(), { op: 'setLayout', layout: 'radial' })
    expect(r.diagram.layout).toBe('radial')
    expect(r.diagram.nodes).toEqual(sample().nodes)
  })

  it('set text and picture change one node', () => {
    const d = run(sample(), { op: 'setText', id: 'n4', text: 'y' }).diagram
    expect(outline(d)[3]).toBe('--y')
    const p = run(d, { op: 'setPicture', id: 'n1', picture: 'data:x' }).diagram
    expect(p.nodes[0]!.picture).toBe('data:x')
    expect(
      'picture' in run(p, { op: 'setPicture', id: 'n1', picture: null }).diagram.nodes[0]!,
    ).toBe(false)
  })

  it('ops never change their input and refuse what cannot apply', () => {
    const d = sample()
    const before = JSON.stringify(d)
    for (const op of ['remove', 'promote', 'demote', 'moveUp', 'moveDown'] as const)
      for (const n of d.nodes) {
        try {
          run(d, { op, id: n.id })
        } catch (e) {
          expect(e).toBeInstanceOf(DiagramOpError)
        }
      }
    expect(JSON.stringify(d)).toBe(before)
    expect(() => run(d, { op: 'setText', id: 'nope', text: '' })).toThrow(/no node "nope"/)
  })

  it('a diagram keeps its node and depth limits', () => {
    const many = normalizeDiagram({
      layout: 'basic-list',
      nodes: Array.from({ length: MAX_DIAGRAM_NODES + 10 }, (_, k) => ({
        id: `n${k + 1}`,
        text: '',
        level: k,
      })),
    })
    expect(many.nodes).toHaveLength(MAX_DIAGRAM_NODES)
    expect(Math.max(...many.nodes.map((n) => n.level))).toBe(MAX_DIAGRAM_LEVEL)
    expect(() => run(many, { op: 'add' })).toThrow(DiagramOpError)
    const deep = normalizeDiagram({ ...many, nodes: many.nodes.slice(0, MAX_DIAGRAM_LEVEL + 2) })
    const last = deep.nodes[deep.nodes.length - 1]!
    expect(() => run(deep, { op: 'add', after: last.id, child: true })).toThrow(/levels deep/)
  })

  it('normalize restores the outline invariants', () => {
    const d = normalizeDiagram({
      layout: 'unknown',
      nodes: [
        { id: 'a', text: 'A', level: 2 },
        null,
        { id: 'a', text: 'B', level: 5 },
        { text: 7 },
      ],
    })
    expect(d.layout).toBe('basic-list')
    expect(d.nodes.map((n) => n.level)).toEqual([0, 1, 0])
    expect(new Set(d.nodes.map((n) => n.id)).size).toBe(3)
    expect(d.nodes[2]!.text).toBe('')
    expect(normalizeDiagram(undefined).nodes).toHaveLength(1)
  })

  it('every op re-lays out inside the box', () => {
    const ops: DiagramOp[] = [
      { op: 'add', after: 'n1', child: true, text: 'c' },
      { op: 'demote', id: 'n5' },
      { op: 'moveUp', id: 'n3' },
      { op: 'promote', id: 'n4' },
      { op: 'remove', id: 'n2' },
      { op: 'add', text: 'z' },
    ]
    for (const layout of OFFICE_LAYOUTS) {
      let d: Diagram = { ...sample(), layout }
      for (const op of ops) {
        d = run(d, op).diagram
        expect(normalizeDiagram(d)).toEqual(d)
        checkLayout(d, 640, 360)
      }
    }
  })
})

it('a branch collapses, and opens for what goes into it', () => {
  let d = diagramFromText('mind-map', 'Root\n  A\n    a1\n  B')
  const run = (op: unknown) => (d = applyDiagramOp(d, checkDiagramOp(op)).diagram)
  const collapsed = () => d.nodes.flatMap((n) => (n.collapsed ? [n.id] : []))
  run({ op: 'collapse', id: 'n2' })
  expect(collapsed()).toEqual(['n2'])
  expect(normalizeDiagram(JSON.parse(JSON.stringify(d)))).toEqual(d)
  // the outline's text has all nodes, and an edit of it leaves the branch as it is
  run({ op: 'setOutline', text: outlineText(d).replace('a1', 'a2') })
  expect(collapsed()).toEqual(['n2'])
  for (const op of [
    { op: 'add', after: 'n2', child: true },
    { op: 'demote', id: 'n4' },
    { op: 'move', id: 'n4', to: 'n2' },
    { op: 'expand', id: 'n2' },
    // B goes under A, now a node of its own
    { op: 'promote', id: 'n2' },
  ]) {
    const { diagram } = applyDiagramOp(d, checkDiagramOp(op))
    expect(diagram.nodes.some((n) => n.collapsed)).toBe(false)
  }
  for (const op of [
    { op: 'collapse', id: 'n2' },
    { op: 'collapse', id: 'n4' },
    { op: 'expand', id: 'n1' },
  ])
    expect(() => run(op)).toThrow(DiagramOpError)
  const list = createDiagram('org-chart', ['A', 'B'], [0, 1])
  expect(() => applyDiagramOp(list, { op: 'collapse', id: 'n1' })).toThrow(DiagramOpError)
})

describe('checkDiagramOp', () => {
  it('an op from outside is checked field by field with a sentence that says what is wrong', () => {
    const bad = (op: unknown) => {
      try {
        checkDiagramOp(op)
      } catch (e) {
        expect(e).toBeInstanceOf(DiagramOpError)
        return (e as Error).message
      }
      return null
    }
    expect(bad({ op: 'setLayout', layout: 'process' })).toMatch(/layout must be one of basic-list/)
    expect(bad({ op: 'setLayout', layout: 'constructor' })).toMatch(/layout must be one of/)
    expect(bad({ op: 'explode', id: 'n1' })).toMatch(/op must be one of add/)
    expect(bad({ op: 'setText', id: 'n1', text: 3 })).toMatch(/text must be a string/)
    expect(bad({ op: 'remove' })).toMatch(/id must be a string/)
    expect(bad({ op: 'add', child: 'yes' })).toMatch(/child must be true or false/)
    expect(bad({ op: 'setPicture', id: 'n1', picture: 5 })).toMatch(/picture must be/)
    expect(bad(null)).toMatch(/op must be one of/)
    expect(checkDiagramOp({ op: 'setText', id: 'n1', text: 'A' })).toEqual({
      op: 'setText',
      id: 'n1',
      text: 'A',
    })
    expect(bad({ op: 'add', after: 'n1', text: 'A' })).toBeNull()
  })
})

describe('mind map and flowchart ops', () => {
  it('kinds, labels and links are ops, and remove drops links to what is gone', () => {
    let d = createDiagram('flowchart-down', ['A', 'B', 'C'])
    const run = (op: unknown) => (d = applyDiagramOp(d, checkDiagramOp(op)).diagram)
    run({ op: 'setKind', id: 'n2', kind: 'decision' })
    run({ op: 'setLabel', id: 'n3', text: 'Yes' })
    run({ op: 'link', id: 'n2', to: 'n1' })
    run({ op: 'link', id: 'n2', to: 'n1', text: 'No' })
    run({ op: 'link', id: 'n3', to: 'n1' })
    expect(d.nodes).toEqual([
      { id: 'n1', text: 'A', level: 0 },
      { id: 'n2', text: 'B', level: 0, kind: 'decision', links: [{ to: 'n1', label: 'No' }] },
      { id: 'n3', text: 'C', level: 0, label: 'Yes', links: [{ to: 'n1' }] },
    ])
    run({ op: 'unlink', id: 'n3', to: 'n1' })
    run({ op: 'setLabel', id: 'n3', text: '' })
    run({ op: 'setKind', id: 'n2', kind: 'step' })
    expect(d.nodes[2]).toEqual({ id: 'n3', text: 'C', level: 0 })
    run({ op: 'remove', id: 'n1' })
    expect(d.nodes).toEqual([
      { id: 'n2', text: 'B', level: 0 },
      { id: 'n3', text: 'C', level: 0 },
    ])
    run({ op: 'setOutline', text: 'B\n  C\nD' })
    expect(d.nodes.map((n) => [n.id, n.text, n.level])).toEqual([
      ['n2', 'B', 0],
      ['n3', 'C', 1],
      ['n4', 'D', 0],
    ])
    for (const bad of [
      { op: 'link', id: 'n2', to: 'n2' },
      { op: 'link', id: 'n2', to: 'n9' },
      { op: 'unlink', id: 'n2', to: 'n3' },
      { op: 'setKind', id: 'n2', kind: 'box' },
    ])
      expect(() => run(bad)).toThrow(DiagramOpError)
  })
})
