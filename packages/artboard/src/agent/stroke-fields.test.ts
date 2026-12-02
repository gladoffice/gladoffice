// SPDX-License-Identifier: Apache-2.0
// The design ops write a line's two ends, an arc's angles and a stroke's end fade
// (docs/spec/agent-editors.md, Fields).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, LineElement, ShapeElement } from '../types'
import { createDocument, createLine, createShape } from '../utils/factory'
import { connectorEnds } from '../utils/connectors'
import { applyDesignOps, describeDesign, designGuideTopics } from './design-ops'
import { checkDesign } from './validate'

function doc(): ArtboardDocument {
  const d = createDocument({ width: 800, height: 600 })
  d.pages[0]!.elements.push(
    createLine({ id: 'rule', x: 100, y: 200, width: 200, height: 20 }),
    createShape({ id: 'box' }),
  )
  return d
}

const run = (d: ArtboardDocument, ops: unknown[]) => {
  const out = applyDesignOps(d, ops)
  if ('failure' in out) throw new Error(out.failure.error)
  return out.doc
}
const fails = (d: ArtboardDocument, ops: unknown[]) => {
  const out = applyDesignOps(d, ops)
  return 'failure' in out ? out.failure.error : ''
}
const el = <T>(d: ArtboardDocument, id: string) =>
  d.pages[0]!.elements.find((e) => e.id === id)! as T

describe("a line's ends in the design ops", () => {
  it('addElement takes a line between two points', () => {
    const d = run(doc(), [
      {
        op: 'addElement',
        page: 0,
        element: { type: 'line', id: 'ray', x1: 100, y1: 100, x2: 500, y2: 400, strokeWidth: 6 },
      },
      // up and to the left: the box is the same, the line flipped
      {
        op: 'addElement',
        page: 0,
        element: { type: 'line', id: 'back', x1: 500, y1: 400, x2: 100, y2: 100 },
      },
    ])
    const ray = el<LineElement>(d, 'ray')
    expect(ray).toMatchObject({
      x: 100,
      y: 100,
      width: 400,
      height: 300,
      rotation: 0,
      strokeWidth: 6,
    })
    expect(ray.connector).toEqual({ kind: 'straight' })
    expect(connectorEnds(ray)).toEqual({ start: { x: 100, y: 100 }, end: { x: 500, y: 400 } })
    const back = el<LineElement>(d, 'back')
    expect(back.connector).toEqual({ kind: 'straight', flipH: true, flipV: true })
    expect(connectorEnds(back)).toEqual({ start: { x: 500, y: 400 }, end: { x: 100, y: 100 } })
    // design_read shows the ends as addElement takes them
    const read = describeDesign(d).pages[0]!.elements.find((e) => e.id === 'ray')!
    expect(read.ends).toEqual({ x1: 100, y1: 100, x2: 500, y2: 400 })
  })

  it('a level line between two points is a valid design (its box 0 high)', () => {
    const d = run(doc(), [
      {
        op: 'addElement',
        page: 0,
        element: { type: 'line', id: 'sun', x1: 0, y1: 300, x2: 500, y2: 300 },
      },
      {
        op: 'addElement',
        page: 0,
        element: { type: 'shape', id: 'bow', shapeId: 'arc', startAngle: 180, endAngle: 0 },
      },
    ])
    expect(el<LineElement>(d, 'sun').height).toBe(0)
    expect(checkDesign(d).errors).toEqual([])
  })

  it('updateElement moves one end of a line', () => {
    // a plain line turned 90° about its centre (200, 210): its ends are (200, 110) and (200, 310)
    let d = run(doc(), [{ op: 'updateElement', id: 'rule', set: { rotation: 90 } }])
    d = run(d, [{ op: 'updateElement', id: 'rule', set: { x2: 400, y2: 310 } }])
    const { start, end } = connectorEnds(el<LineElement>(d, 'rule'))
    expect(start.x).toBeCloseTo(200)
    expect(start.y).toBeCloseTo(110)
    expect(end).toEqual({ x: 400, y: 310 })
    expect(el<LineElement>(d, 'rule').rotation).toBe(0)
  })

  it("a line's ends cannot come with its box", () => {
    expect(fails(doc(), [{ op: 'updateElement', id: 'rule', set: { x1: 0, width: 50 } }])).toMatch(
      /cannot come with width/,
    )
    expect(
      fails(doc(), [{ op: 'addElement', page: 0, element: { type: 'line', x: 0, x1: 0, x2: 10 } }]),
    ).toMatch(/cannot come with x/)
    // a shape has no ends
    expect(fails(doc(), [{ op: 'updateElement', id: 'box', set: { x1: 0 } }])).toMatch(
      /shape element takes no x1/,
    )
  })
})

describe("an arc's angles and a stroke's fade in the design ops", () => {
  it('an arc takes its start and end angles', () => {
    const d = run(doc(), [
      {
        op: 'addElement',
        page: 0,
        element: { type: 'shape', id: 'bow', shapeId: 'arc', startAngle: 180, endAngle: -360 },
      },
      { op: 'updateElement', id: 'bow', set: { endAngle: 90 } },
    ])
    const bow = el<ShapeElement>(d, 'bow')
    expect(bow.shapeId).toBe('prst:arc')
    // PowerPoint's 1/60000 degree, clockwise from 3 o'clock
    expect(bow.adjust).toEqual({ adj1: 10800000, adj2: 5400000 })
    // drawn with no fill, as Insert gives an arc
    expect(bow.fill).toBe('transparent')
    expect(fails(doc(), [{ op: 'updateElement', id: 'box', set: { startAngle: 10 } }])).toMatch(
      /only an arc, blockArc, pie or chord takes angles/,
    )
  })

  it('strokeFade sets and 0 removes the fade', () => {
    let d = run(doc(), [{ op: 'updateElement', id: 'box', set: { strokeFade: 0.3 } }])
    expect(el<ShapeElement>(d, 'box').strokeFade).toBe(0.3)
    d = run(d, [{ op: 'updateElement', id: 'box', set: { strokeFade: 0 } }])
    expect(el<ShapeElement>(d, 'box').strokeFade).toBeUndefined()
    expect(fails(doc(), [{ op: 'updateElement', id: 'box', set: { strokeFade: 2 } }])).toMatch(
      /strokeFade/,
    )
  })

  it('updateElement sets and removes fillSketch, strokeKind and strokePasses', () => {
    let d = run(doc(), [
      {
        op: 'updateElement',
        id: 'box',
        set: {
          fill: '#e4572e',
          fillSketch: { style: 'cross-hatch', gap: 12 },
          strokeKind: 'hand-drawn',
          strokePasses: 2,
        },
      },
      { op: 'updateElement', id: 'rule', set: { strokeKind: 'chalk', strokePasses: 2 } },
    ])
    const box = el<ShapeElement>(d, 'box')
    // the fill stays: it is the strokes' colour
    expect(box).toMatchObject({
      fill: '#e4572e',
      fillSketch: { style: 'cross-hatch', gap: 12 },
      strokeKind: 'hand-drawn',
      strokePasses: 2,
    })
    // only a hand-drawn line takes passes
    expect(el<LineElement>(d, 'rule').strokeKind).toBe('chalk')
    expect('strokePasses' in el<LineElement>(d, 'rule')).toBe(false)
    // a new colour keeps the hand-drawn fill
    d = run(d, [{ op: 'updateElement', id: 'box', set: { fill: '#123456' } }])
    expect(el<ShapeElement>(d, 'box').fillSketch).toEqual({ style: 'cross-hatch', gap: 12 })
    d = run(d, [
      {
        op: 'updateElement',
        id: 'box',
        set: { fillSketch: null, strokeKind: null, strokePasses: 1 },
      },
    ])
    for (const k of ['fillSketch', 'strokeKind', 'strokeParams', 'strokePasses'])
      expect(k in el<ShapeElement>(d, 'box')).toBe(false)
    expect(
      fails(doc(), [{ op: 'updateElement', id: 'box', set: { fillSketch: { style: 'swirl' } } }]),
    ).toMatch(/fillSketch/)
    expect(fails(doc(), [{ op: 'updateElement', id: 'rule', set: { fillSketch: null } }])).toMatch(
      /line element takes no fillSketch/,
    )
    // addElement takes them too
    d = run(doc(), [
      {
        op: 'addElement',
        page: 0,
        element: { type: 'shape', id: 'dots', fill: '#000', fillSketch: { style: 'dots' } },
      },
    ])
    expect(el<ShapeElement>(d, 'dots').fillSketch).toEqual({ style: 'dots' })
  })

  it('the elements guide names the fields with an example', () => {
    const elements = designGuideTopics().find((t) => t.name === 'elements')!
    const text = elements.text()
    expect(text).toContain('x1, y1, x2, y2')
    expect(text).toContain('startAngle')
    expect(text).toContain('strokeFade')
    expect(text).toContain('fillSketch')
    expect(text).toContain('strokePasses')
  })
})

describe("a line's glow", () => {
  it('setEffects gives a line a glow, null removes it, nothing else', () => {
    let d = run(doc(), [{ op: 'setEffects', id: 'rule', glow: { color: '#ff3b3b', size: 12 } }])
    expect(el<LineElement>(d, 'rule').glow).toEqual({ color: '#ff3b3b', size: 12 })
    d = run(d, [{ op: 'setEffects', id: 'rule', glow: null }])
    expect(el<LineElement>(d, 'rule').glow).toBeUndefined()
    expect(
      fails(doc(), [{ op: 'setEffects', id: 'rule', shadow: { preset: 'outer-br' } }]),
    ).toMatch(/a line takes a glow only/)
  })
})
