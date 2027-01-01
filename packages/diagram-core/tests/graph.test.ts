// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  applyDiagramOp,
  createDiagram,
  diagramFromText,
  GRAPH_LAYOUTS,
  type Diagram,
  type DiagramLayout,
  type GraphBox,
  type Rect,
} from '../src'
import { checkGraph, meets } from './check'

type Outline = { labels: string[]; levels: number[] }
const many = (
  n: number,
  level: (i: number) => number,
  text = (i: number) => `Item ${i}`,
): Outline => ({
  labels: Array.from({ length: n }, (_, i) => text(i)),
  levels: Array.from({ length: n }, (_, i) => level(i)),
})
const of = (layout: DiagramLayout, o: Outline) => createDiagram(layout, o.labels, o.levels)
const flow = (text: string, right = false) =>
  diagramFromText(right ? 'flowchart-right' : 'flowchart-down', text)
const find = (d: Diagram, boxes: readonly GraphBox[], text: string) =>
  boxes.find((b) => b.node.id === d.nodes.find((n) => n.text === text)!.id)!
const middle = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })

const LONG = 'A step whose text says all there is to say about it, at length. '.repeat(8).trim()

describe('mind maps and flowcharts', () => {
  it('a collapsed branch is a number beside its node', () => {
    const fold = (d: Diagram, ...ids: string[]) =>
      ids.reduce((was, id) => applyDiagramOp(was, { op: 'collapse', id }).diagram, d)
    const map = fold(
      diagramFromText('mind-map', 'Root\n  A\n    a1\n      x\n    a2\n  B\n    b1\n  C'),
      'n2',
      'n6',
    )
    const drawn = checkGraph(map, 960, 540)
    expect(drawn.boxes.map((b) => b.node.text)).toEqual(['Root', 'A', 'B', 'C'])
    expect(drawn.labels.map((l) => [l.id, l.text])).toEqual([
      ['more:n2', '+3'],
      ['more:n6', '+1'],
    ])
    for (const l of drawn.labels) {
      const [box, root] = [drawn.boxes.find((b) => l.id === `more:${b.node.id}`)!, drawn.boxes[0]!]
      // on the side away from the root
      expect(Math.sign(middle(l).x - middle(box).x)).toBe(Math.sign(middle(box).x - middle(root).x))
    }
    // a link to a hidden step goes to the one that hides it
    for (const right of [false, true]) {
      const d = fold(
        flow('(Start)\nPack\n  Weigh\n  Label\nGood? -> [No] Weigh\n(End)', right),
        'n2',
      )
      const out = checkGraph(d, 900, 700)
      expect(out.boxes.map((b) => b.node.text)).toEqual(['Start', 'Pack', 'Good?', 'End'])
      expect(out.links.map((l) => `${l.from}>${l.to}`).sort()).toEqual([
        'n1>n2',
        'n2>n5',
        'n5>n2',
        'n5>n6',
      ])
      expect(out.labels.map((l) => l.text).sort()).toEqual(['+2', 'No'])
      expect(out.links.map((l) => l.id).sort()).toEqual([
        'line:n2',
        'line:n5',
        'line:n5>n3',
        'line:n6',
      ])
    }
  })

  it('one node, a hundred nodes, long, deep and lopsided outlines fit the box and overlap nothing', () => {
    const outlines = [
      many(1, () => 0),
      many(100, (i) => (i === 0 ? 0 : i % 5 === 1 ? 1 : 2)),
      many(100, () => 0),
      many(
        6,
        (i) => Math.min(i, 1),
        (i) => (i === 3 ? LONG : `Item ${i}`),
      ),
      many(33, (i) => i),
      many(30, (i) => (i < 4 ? i : i < 25 ? 4 : 1)),
      many(
        3,
        () => 0,
        () => '',
      ),
      many(
        2,
        () => 0,
        () => 'Donaudampfschifffahrtsgesellschaft'.repeat(4),
      ),
    ]
    for (const layout of GRAPH_LAYOUTS)
      for (const o of outlines)
        for (const [w, h] of [
          [960, 540],
          [400, 800],
          [1600, 300],
        ] as const)
          checkGraph(of(layout, o), w, h)
  })

  it('a mind map has its root in the middle and branches on both sides in outline order', () => {
    const d = diagramFromText('mind-map', 'Root\n  A\n    a1\n    a2\n  B\n  C\n  D')
    const { boxes, links } = checkGraph(d, 960, 540)
    const x = (t: string) => middle(find(d, boxes, t)).x
    const y = (t: string) => middle(find(d, boxes, t)).y
    expect(x('A')).toBeGreaterThan(x('Root'))
    expect(x('a1')).toBeGreaterThan(x('A'))
    expect(x('D')).toBeLessThan(x('Root'))
    expect(y('a1')).toBeLessThan(y('a2'))
    expect(y('A')).toBeCloseTo((y('a1') + y('a2')) / 2)
    expect(y('C')).toBeLessThan(y('D'))
    expect(links).toHaveLength(6)
    expect(links.every((l) => l.kind === 'curved')).toBe(true)
  })

  it('a mind map draws later top-level nodes as branches', () => {
    const d = createDiagram('mind-map', ['Root', 'A', 'B', 'b1'], [0, 1, 0, 1])
    const { links } = checkGraph(d, 960, 540)
    expect(links.map((l) => [l.from, l.to])).toEqual([
      ['n1', 'n2'],
      ['n1', 'n3'],
      ['n3', 'n4'],
    ])
  })

  it("a decision's branches lie side by side and meet at the next step", () => {
    const text = '(Start)\nOpen?\n  [Yes] Go in\n  [No] Wait\n(End)'
    for (const right of [false, true]) {
      const d = flow(text, right)
      const { boxes, links, labels } = checkGraph(d, 960, 540)
      const [a, b] = [middle(find(d, boxes, 'Go in')), middle(find(d, boxes, 'Wait'))]
      const along = right ? 'x' : 'y'
      const across = right ? 'y' : 'x'
      expect(b[across]).toBeGreaterThan(a[across])
      expect(middle(find(d, boxes, 'End'))[along]).toBeGreaterThan(Math.max(a[along], b[along]))
      expect(links.map((l) => [l.from, l.to]).sort()).toEqual([
        ['n1', 'n2'],
        ['n2', 'n3'],
        ['n2', 'n4'],
        ['n3', 'n5'],
        ['n4', 'n5'],
      ])
      expect(labels.map((l) => [l.id, l.text])).toEqual([
        ['label:n3', 'Yes'],
        ['label:n4', 'No'],
      ])
    }
  })

  it('a label on the step where branches meet is shown once', () => {
    const { labels } = checkGraph(flow('Open?\n  [Yes] A\n  [No] B\n[Done] C'), 960, 540)
    expect(labels.map((l) => l.text)).toEqual(['Yes', 'No', 'Done'])
  })

  it('a decision with one branch goes on to the next step too', () => {
    const d = flow('Check\nBroken?\n  [Yes] Mend\nShip')
    const { links } = checkGraph(d, 960, 540)
    expect(links.map((l) => [l.from, l.to]).sort()).toEqual([
      ['n1', 'n2'],
      ['n2', 'n3'],
      ['n2', 'n4'],
      ['n3', 'n4'],
    ])
  })

  it('an end and a step with links go nowhere else', () => {
    const d = flow('Ask\nRight?\n  [Yes] (Done)\n  [No] Mend -> Ask\nLater')
    const { links } = checkGraph(d, 960, 540)
    expect(links.filter((l) => l.to === 'n5')).toEqual([])
    expect(links.filter((l) => l.from === 'n4').map((l) => l.to)).toEqual(['n1'])
  })

  it('links forward and back go round the boxes', () => {
    const text =
      '(Start)\nWrite\nGood? -> [No] Write\nTest\nPasses? -> [No] Write\nShip? -> [Later] Test\n(End)'
    for (const right of [false, true]) checkGraph(flow(text, right), 960, 540)
  })

  it('crossing links keep apart', () => {
    const d = flow('A? -> [far] F -> [near] C\nB -> E\nC -> F\nD -> B\nE -> A?\nF')
    const { links } = checkGraph(d, 960, 540)
    const segments = links.flatMap((l) =>
      l.points.slice(1).map((p, i) => ({ to: l.to, from: l.from, a: l.points[i]!, b: p })),
    )
    const box = ({ a, b }: (typeof segments)[number]) => ({
      x: Math.min(a[0], b[0]) - 0.5,
      y: Math.min(a[1], b[1]) - 0.5,
      width: Math.abs(a[0] - b[0]) + 1,
      height: Math.abs(a[1] - b[1]) + 1,
    })
    const ends = (s: (typeof segments)[number]) => [s.from, s.to]
    const upright = ({ a, b }: (typeof segments)[number]) =>
      Math.abs(a[0] - b[0]) < Math.abs(a[1] - b[1])
    // links never run along each other, except beside a step they share: it has only four sides
    for (const s of segments)
      for (const t of segments)
        if (!ends(s).some((id) => ends(t).includes(id)) && upright(s) === upright(t))
          expect(meets(box(s), box(t)), `${s.from}>${s.to} on ${t.from}>${t.to}`).toBe(false)
  })

  it('a long flow turns into columns when that is easier to read', () => {
    const text = Array.from({ length: 24 }, (_, i) => `Step ${i + 1}`).join('\n')
    const { boxes, links } = checkGraph(flow(text), 1200, 675)
    const columns = (b: readonly GraphBox[]) => new Set(b.map((x) => Math.round(middle(x).x))).size
    expect(columns(boxes)).toBeGreaterThan(1)
    expect(boxes[0]!.font).toBeGreaterThan(12)
    expect(links).toHaveLength(23)
    // a short one stays one column
    expect(columns(checkGraph(flow('A\nB\nC'), 1200, 675).boxes)).toBe(1)
  })

  it('right-to-left text mirrors the drawing', () => {
    const d = diagramFromText('mind-map', 'שורש\n  אחד\n  שניים')
    const map = checkGraph(d, 960, 540)
    expect(middle(find(d, map.boxes, 'אחד')).x).toBeLessThan(middle(find(d, map.boxes, 'שורש')).x)
    const { boxes } = checkGraph(flow('بداية\nنهاية', true), 960, 540)
    expect(boxes[1]!.x).toBeLessThan(boxes[0]!.x)
  })
})
