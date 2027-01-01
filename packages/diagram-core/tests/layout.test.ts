// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  createDiagram,
  OFFICE_LAYOUTS,
  sampleDiagram,
  type Diagram,
  type DiagramLayout,
  type DiagramLayoutResult,
  type Rect,
} from '../src'
import { checkLayout } from './check'

const EPS = 1e-6

const shapes = (out: DiagramLayoutResult) => out.nodes.filter((n) => n.shape).map((n) => n.shape!)

const OUTLINES: [string[], number[]][] = [
  [['A'], [0]],
  [
    ['A', 'B', 'C'],
    [0, 0, 0],
  ],
  [
    ['A', 'a1', 'a2', 'B', 'b1', 'C', 'D', 'E'],
    [0, 1, 1, 0, 1, 0, 0, 0],
  ],
  [
    ['A', 'a', 'aa', 'b', 'B'],
    [0, 1, 2, 1, 0],
  ],
]

describe('diagram layouts', () => {
  it('every layout fits its box and gives each drawn node one text box', () => {
    for (const layout of OFFICE_LAYOUTS)
      for (const [labels, levels] of OUTLINES)
        for (const [W, H] of [
          [800, 450],
          [300, 600],
          [1200, 300],
        ] as const) {
          const out = checkLayout(createDiagram(layout, labels, levels), W, H)
          expect(out.nodes.length, layout).toBeGreaterThan(0)
        }
  })

  it('a right-to-left outline lays out as the mirror image, its arrows pointing left', () => {
    for (const layout of OFFICE_LAYOUTS)
      for (const [labels, levels] of OUTLINES) {
        const d = createDiagram(layout, labels, levels)
        const [ltr, rtl] = [checkLayout(d, 800, 450), checkLayout({ ...d, rtl: true }, 800, 450)]
        expect(rtl.nodes.map((n) => n.nodeId)).toEqual(ltr.nodes.map((n) => n.nodeId))
        rtl.nodes.forEach(({ text, shape }, i) => {
          const was = ltr.nodes[i]!
          expect(text.x, layout).toBeCloseTo(800 - was.text.x - was.text.width)
          expect(text.align).toBe(was.text.align === 'left' ? 'right' : was.text.align)
          if (shape) expect(shape.x).toBeCloseTo(800 - was.shape!.x - was.shape!.width)
        })
      }
    const process = checkLayout(createDiagram('basic-process', ['أول', 'ثان']), 800, 450)
    expect(shapes(process)[0]!.x).toBeGreaterThan(shapes(process)[1]!.x)
    expect(process.connectors).toMatchObject([{ kind: 'arrow', rotation: 180 }])
    const chevrons = checkLayout(createDiagram('chevron-process', ['2024', 'שני']), 800, 450)
    expect(shapes(chevrons).map((s) => s.rotation)).toEqual([180, 180])
    // what the diagram says of itself counts before its text
    const said = { ...createDiagram('basic-process', ['أول', 'ثان']), rtl: false }
    expect(checkLayout(said, 800, 450).connectors).toMatchObject([{ rotation: 0 }])
  })

  it('basic list grid is near 3:2 and in reading order', () => {
    const out = checkLayout(createDiagram('basic-list', ['1', '2', '3', '4', '5', '6']), 900, 400)
    const s = shapes(out)
    expect(s).toHaveLength(6)
    expect(new Set(s.map((r) => r.y)).size).toBe(2)
    for (let k = 1; k < 3; k++) expect(s[k]!.x).toBeGreaterThan(s[k - 1]!.x)
    expect(s[3]!.y).toBeGreaterThan(s[0]!.y)
    const r = s[0]!.width / s[0]!.height
    expect(r).toBeGreaterThan(1)
    expect(r).toBeLessThan(2.5)
  })

  it('vertical bullet list draws children as text under their bar', () => {
    const out = checkLayout(
      createDiagram('vertical-bullet-list', ['A', 'a1', 'a2', 'B'], [0, 1, 1, 0]),
      600,
      400,
    )
    const [a, a1, a2, b] = out.nodes
    expect(a!.shape!.width).toBe(600)
    expect(a1!.shape).toBeUndefined()
    expect(a1!.text.y).toBeGreaterThanOrEqual(a!.shape!.y + a!.shape!.height - EPS)
    expect(a2!.text.y).toBeGreaterThan(a1!.text.y)
    expect(a1!.text.align).toBe('left')
    expect(b!.shape!.y).toBeGreaterThan(a2!.text.y)
  })

  it('basic process alternates boxes and arrows left to right', () => {
    const out = checkLayout(createDiagram('basic-process', ['1', '2', '3', '4']), 1000, 300)
    const s = shapes(out)
    const arrows = out.connectors.filter((c) => c.kind === 'arrow')
    expect(arrows).toHaveLength(3)
    arrows.forEach((a, k) => {
      if (a.kind !== 'arrow') return
      expect(a.x).toBeGreaterThan(s[k]!.x + s[k]!.width)
      expect(a.x + a.width).toBeLessThan(s[k + 1]!.x)
    })
  })

  it('chevron process chevrons overlap by a fifth', () => {
    const s = shapes(checkLayout(createDiagram('chevron-process', ['1', '2', '3']), 900, 200))
    expect(s.map((r) => r.geometry)).toEqual(['pentagon-arrow', 'chevron', 'chevron'])
    expect(s[0]!.x + s[0]!.width - s[1]!.x).toBeCloseTo(s[0]!.width / 5)
    expect(s[2]!.x + s[2]!.width).toBeCloseTo(900)
  })

  it('basic cycle places nodes clockwise from the top with one arrow each', () => {
    const out = checkLayout(createDiagram('basic-cycle', ['1', '2', '3', '4', '5']), 600, 600)
    const s = shapes(out)
    const centre = (r: Rect) => [r.x + r.width / 2, r.y + r.height / 2] as const
    expect(centre(s[0]!)[0]).toBeCloseTo(300)
    expect(centre(s[0]!)[1]).toBeLessThan(300)
    expect(centre(s[1]!)[0]).toBeGreaterThan(300)
    expect(out.connectors.filter((c) => c.kind === 'arrow')).toHaveLength(5)
    for (let k = 0; k < 5; k++) {
      const [x1, y1] = centre(s[k]!)
      const [x2, y2] = centre(s[(k + 1) % 5]!)
      expect(Math.hypot(x2 - x1, y2 - y1)).toBeGreaterThan(s[0]!.width)
    }
  })

  it('org chart centres a parent over its children and joins them with elbow lines', () => {
    const out = checkLayout(
      createDiagram('org-chart', ['CEO', 'A', 'a1', 'a2', 'B', 'C'], [0, 1, 2, 2, 1, 1]),
      900,
      500,
    )
    const box = Object.fromEntries(out.nodes.map((n) => [n.nodeId, n.shape!]))
    const cx = (id: string) => box[id]!.x + box[id]!.width / 2
    expect(cx('n1')).toBeCloseTo((cx('n2') + cx('n6')) / 2)
    expect(cx('n2')).toBeCloseTo((cx('n3') + cx('n4')) / 2)
    expect(box.n2!.y).toBeGreaterThan(box.n1!.y + box.n1!.height)
    expect(box.n3!.y).toBeGreaterThan(box.n2!.y + box.n2!.height)
    const xs = out.nodes.filter((n) => n.level === 2).map((n) => n.shape!)
    expect(xs[0]!.x + xs[0]!.width).toBeLessThanOrEqual(xs[1]!.x)
    const lines = out.connectors.filter((c) => c.kind === 'line')
    // CEO: drop, bar, three drops; A: drop, bar, two drops
    expect(lines).toHaveLength(9)
    for (const l of lines) if (l.kind === 'line') expect(l.x1 === l.x2 || l.y1 === l.y2).toBe(true)
  })

  it('basic pyramid bands make one triangle', () => {
    const s = shapes(checkLayout(createDiagram('basic-pyramid', ['1', '2', '3']), 900, 600))
    expect(s.map((b) => b.width)).toEqual([300, 600, 900])
    expect(s[0]!.points).toEqual([
      [0.5, 0],
      [0.5, 0],
      [1, 1],
      [0, 1],
    ])
    expect(s[2]!.y + s[2]!.height).toBeCloseTo(600)
  })

  it('basic matrix draws the first four top-level nodes', () => {
    const out = checkLayout(createDiagram('basic-matrix', ['1', '2', '3', '4', '5']), 600, 600)
    expect(out.nodes.map((n) => n.nodeId)).toEqual(['n1', 'n2', 'n3', 'n4'])
    expect(shapes(out).map((s) => s.accent)).toEqual([0, 1, 2, 3])
  })

  it('basic venn circles overlap and are half transparent', () => {
    for (const n of [2, 3, 4]) {
      const s = shapes(
        checkLayout(
          createDiagram(
            'basic-venn',
            Array.from({ length: n }, (_, k) => `${k}`),
          ),
          700,
          500,
        ),
      )
      for (const c of s) {
        expect(c.opacity).toBe(0.5)
        expect(c.width).toBe(c.height)
      }
      const [a, b] = s
      const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      expect(dist).toBeLessThan(a!.width)
    }
  })

  it('radial draws the first node in the centre and its children round it', () => {
    const out = checkLayout(
      createDiagram('radial', ['C', '1', '2', '3', '4', 'Other'], [0, 1, 1, 1, 1, 0]),
      600,
      600,
    )
    expect(out.nodes.map((n) => n.nodeId)).toEqual(['n1', 'n2', 'n3', 'n4', 'n5'])
    const c = out.nodes[0]!.shape!
    expect(c.x + c.width / 2).toBeCloseTo(300)
    expect(c.y + c.height / 2).toBeCloseTo(300)
    expect(out.connectors.filter((k) => k.kind === 'line')).toHaveLength(4)
    for (const n of out.nodes.slice(1)) {
      const s = n.shape!
      const d = Math.hypot(s.x + s.width / 2 - 300, s.y + s.height / 2 - 300)
      expect(d).toBeGreaterThan((c.width + s.width) / 2)
    }
  })

  it('a node picture gets a box beside its text', () => {
    const d: Diagram = createDiagram('basic-process', ['A', 'B'])
    d.nodes[0]!.picture = 'data:image/png;base64,AA=='
    const out = checkLayout(d, 800, 300)
    const [a, b] = out.nodes
    expect(a!.picture).toBeDefined()
    expect(a!.text.x).toBeGreaterThanOrEqual(a!.picture!.x + a!.picture!.width)
    expect(b!.picture).toBeUndefined()
  })

  it('many nodes still fit with boxes of their own', () => {
    const labels = Array.from({ length: 60 }, (_, k) => `${k}`)
    for (const layout of OFFICE_LAYOUTS) {
      const out = checkLayout(createDiagram(layout, labels), 900, 500)
      for (const n of out.nodes) if (n.shape) expect(n.shape.width, layout).toBeGreaterThan(0)
    }
  })

  it('every sample outline lays out', () => {
    for (const layout of OFFICE_LAYOUTS as readonly DiagramLayout[])
      expect(
        checkLayout(sampleDiagram(layout, 'Text'), 700, 400).nodes.length,
      ).toBeGreaterThanOrEqual(3)
  })
})
