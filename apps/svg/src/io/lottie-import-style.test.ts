// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseColor } from '@gladoffice/ui/color'
import type { Paint, Project, SceneNode } from '../model/types'
import { exportLottie } from './lottie-export'
import { importLottie } from './lottie-import'

type Json = Record<string, unknown>

function fixture(name: string): Json {
  const file = resolve(process.cwd(), `src/io/__fixtures__/lottie/${name}.json`)
  return JSON.parse(readFileSync(file, 'utf8')) as Json
}

function nodeOfType(project: Project, type: SceneNode['type']): SceneNode {
  const node = Object.values(project.nodes).find((candidate) => candidate.type === type)
  if (!node) throw new Error(`no ${type} node`)
  return node
}

/** A one-layer document whose shape group holds `items` (and a transform). */
function shapeDocument(items: Json[]): Json {
  return {
    v: '5.7.4',
    fr: 30,
    ip: 0,
    op: 30,
    w: 100,
    h: 100,
    layers: [
      {
        ind: 1,
        ty: 4,
        nm: 'Layer',
        ks: {},
        ip: 0,
        op: 30,
        st: 0,
        shapes: [{ ty: 'gr', nm: 'Shape', it: [...items, { ty: 'tr' }] }],
      },
    ],
  }
}

const rect = { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [20, 20] }, r: { a: 0, k: 0 } }

function linearFill(colours: number[], extra: Json = {}): Json {
  return {
    ty: 'gf',
    o: { a: 0, k: 100 },
    t: 1,
    s: { a: 0, k: [-10, 0] },
    e: { a: 0, k: [10, 0] },
    g: { p: 2, k: { a: 0, k: colours } },
    ...extra,
  }
}

function alphaOf(colour: string): number {
  return parseColor(colour)!.a
}

/** Every number in `actual` within 1e-6 of `expected`'s. */
function expectClose(actual: unknown, expected: unknown): void {
  if (typeof expected === 'number') {
    expect(actual).toBeCloseTo(expected, 6)
    return
  }
  if (expected && typeof expected === 'object') {
    expect(Object.keys(actual as object).sort()).toEqual(Object.keys(expected).sort())
    for (const [key, value] of Object.entries(expected))
      expectClose((actual as Record<string, unknown>)[key], value)
    return
  }
  expect(actual).toEqual(expected)
}

describe('Lottie import: style', () => {
  it("an animated fill and stroke opacity become the colour's alpha", () => {
    const { project, warningMessages } = importLottie(fixture('animated-opacity'))
    expect(warningMessages).toEqual([])
    const card = nodeOfType(project, 'rect')
    const fill = project.tracks.find(
      (track) => track.nodeId === card.id && track.property === 'fillColor',
    )!
    // static colour, animated opacity: the opacity's own keys carry the alpha
    expect(fill.keyframes.map((key) => [key.time, key.value])).toEqual([
      [0, 'rgba(255,0,0,0)'],
      [1000, '#ff0000'],
    ])
    expect(fill.keyframes[0].easing.kind).toBe('bezier')
    expect(card.fill).toEqual({ kind: 'solid', color: 'rgba(255,0,0,0)' })

    // colour and opacity both animated: baked once per frame
    const stroke = project.tracks.find(
      (track) => track.nodeId === card.id && track.property === 'strokeColor',
    )!
    expect(stroke.keyframes).toHaveLength(31)
    expect(stroke.keyframes[0].value).toBe('#ff0000')
    expect(stroke.keyframes.at(-1)!.value).toBe('rgba(0,0,255,0.5)')
    const middle = stroke.keyframes[15]
    expect(middle.time).toBeCloseTo(500, 6)
    expect(alphaOf(middle.value as string)).toBeCloseTo(0.75, 2)
  })

  it("a static opacity under an animated colour keeps the colour's own keys", () => {
    const { project, warningMessages } = importLottie(
      shapeDocument([
        rect,
        {
          ty: 'fl',
          c: {
            a: 1,
            k: [
              { t: 0, s: [1, 0, 0, 1], h: 1 },
              { t: 15, s: [0, 0, 1, 1] },
            ],
          },
          o: { a: 0, k: 50 },
        },
      ]),
    )
    expect(warningMessages).toEqual([])
    const track = project.tracks.find((candidate) => candidate.property === 'fillColor')!
    expect(track.keyframes.map((key) => [key.time, key.value, key.easing.kind])).toEqual([
      [0, 'rgba(255,0,0,0.5)', 'hold'],
      [500, 'rgba(0,0,255,0.5)', 'linear'],
    ])
  })

  it('gradient fills and strokes import as linear and radial gradients', () => {
    const fill = importLottie(fixture('gradient-fill'))
    expect(fill.warningMessages).toEqual([])
    // the rectangle's own origin is its top-left corner (20, 20)
    expectClose(nodeOfType(fill.project, 'rect').fill, {
      kind: 'linear-gradient',
      from: { x: 0, y: 20 },
      to: { x: 60, y: 20 },
      stops: [
        { offset: 0, color: '#ff0000', opacity: 1 },
        { offset: 1, color: '#0000ff', opacity: 0.5 },
      ],
    })
    // the ellipse's own origin is its centre (50, 50); the highlight is half the radius at
    // 90° from the start-to-end direction; the opacity stops fold in, times `o` 50
    expectClose(nodeOfType(fill.project, 'ellipse').fill, {
      kind: 'radial-gradient',
      center: { x: 0, y: 0 },
      radius: 20,
      focal: { x: 0, y: 10 },
      stops: [
        { offset: 0, color: '#ffffff', opacity: 0.5 },
        { offset: 0.5, color: '#00ff00', opacity: 0.25 },
        { offset: 1, color: '#000000', opacity: 0 },
      ],
    })

    const stroke = importLottie(fixture('gradient-stroke'))
    expect(stroke.warningMessages).toEqual([])
    const zigzag = nodeOfType(stroke.project, 'path')
    expectClose(zigzag.stroke, {
      paint: {
        kind: 'linear-gradient',
        from: { x: 10, y: 10 },
        to: { x: 90, y: 90 },
        stops: [
          { offset: 0, color: '#ff8000', opacity: 1 },
          { offset: 1, color: '#0080ff', opacity: 1 },
        ],
      },
      width: 4,
      cap: 'round',
      join: 'round',
      dash: [5, 3],
      dashOffset: 0,
    })
    expect(zigzag.fill).toEqual({ kind: 'none' })
  })

  it('opacity stops at other offsets than the colour stops add stops', () => {
    const { project } = importLottie(
      shapeDocument([rect, linearFill([0, 1, 1, 1, 1, 0, 0, 0, 0, 1, 0.5, 0, 1, 1])]),
    )
    expectClose((nodeOfType(project, 'rect').fill as Extract<Paint, { stops: unknown }>).stops, [
      { offset: 0, color: '#ffffff', opacity: 1 },
      { offset: 0.5, color: '#808080', opacity: 0 },
      { offset: 1, color: '#000000', opacity: 1 },
    ])
  })

  it('the first fill and the first stroke in a list win, solid or gradient', () => {
    const { project, warningMessages } = importLottie(
      shapeDocument([
        rect,
        linearFill([0, 1, 0, 0, 1, 0, 0, 1]),
        { ty: 'fl', c: { a: 0, k: [0, 1, 0, 1] }, o: { a: 0, k: 100 } },
        { ty: 'st', c: { a: 0, k: [0, 1, 0, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 2 } },
        { ...linearFill([0, 1, 0, 0, 1, 0, 0, 1]), ty: 'gs', w: { a: 0, k: 3 } },
      ]),
    )
    const node = nodeOfType(project, 'rect')
    expect(node.fill.kind).toBe('linear-gradient')
    expect(node.stroke?.paint).toEqual({ kind: 'solid', color: '#00ff00' })
    expect(warningMessages.map((message) => message.key)).toEqual([
      'io.lottie.multipleFills',
      'io.lottie.multipleStrokes',
    ])
  })

  it('an animated gradient keeps its first value with a warning', () => {
    const { project, warningMessages } = importLottie(
      shapeDocument([
        rect,
        linearFill([0, 1, 0, 0, 1, 0, 0, 1], {
          e: {
            a: 1,
            k: [
              { t: 0, s: [10, 0] },
              { t: 30, s: [20, 0] },
            ],
          },
        }),
      ]),
    )
    // the first `e` (10, 0), in the rectangle's own coordinates (its corner at (-10, -10))
    expect((nodeOfType(project, 'rect').fill as { to: unknown }).to).toEqual({ x: 20, y: 10 })
    expect(warningMessages).toEqual([
      { key: 'io.lottie.animatedGradient', vars: { path: 'lottie.layers[0].shapes[0].it[1]' } },
    ])
  })

  it('a gradient exports as a Lottie gradient and imports back', () => {
    for (const name of ['gradient-fill', 'gradient-stroke']) {
      const first = importLottie(fixture(name))
      const exported = exportLottie(first.project)
      expect(exported.warningMessages).toEqual([])
      const second = importLottie(exported.lottie)
      const paints = (project: Project) =>
        Object.values(project.nodes)
          .filter((node) => node.type !== 'group')
          .map((node) => [node.fill, node.stroke?.paint ?? null])
      expectClose(paints(second.project), paints(first.project))
    }
  })
})
