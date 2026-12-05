// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { loadClipper } from '../engine/region'
import { arePathDataCompatible } from '../engine/interpolate'
import { pathDataToCubicPaths } from '../engine/path'
import type { GroupNode, PathNode, Project, SceneNode, Vec2 } from '../model/types'
import { importLottie } from './lottie-import'

type Json = Record<string, unknown>

const still = (k: unknown) => ({ a: 0, k })
/** Linear keys at frames (10 fps: frame 10 is 1000 ms). */
const keys = (...entries: Array<[number, number | number[]]>) => ({
  a: 1,
  k: entries.map(([t, value]) => ({ t, s: Array.isArray(value) ? value : [value] })),
})
const fill = { ty: 'fl', c: still([1, 0, 0, 1]), o: still(100) }
const stroke = { ty: 'st', c: still([0, 0, 1, 1]), o: still(100), w: still(2) }
const line = (from: number[], to: number[]) => ({
  ty: 'sh',
  ks: still({
    v: [from, to],
    i: [
      [0, 0],
      [0, 0],
    ],
    o: [
      [0, 0],
      [0, 0],
    ],
    c: false,
  }),
})
const square = (size = 100, at = [0, 0]) => ({
  ty: 'sh',
  ks: still({
    v: [at, [at[0] + size, at[1]], [at[0] + size, at[1] + size], [at[0], at[1] + size]],
    i: [
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ],
    o: [
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ],
    c: true,
  }),
})

function lottie(shapes: Json[]): Json {
  return {
    v: '5.7.4',
    fr: 10,
    ip: 0,
    op: 20,
    w: 200,
    h: 200,
    layers: [{ ty: 4, nm: 'Layer', ind: 1, ip: 0, op: 20, st: 0, ks: {}, shapes }],
  }
}

function only(project: Project): SceneNode {
  return project.nodes[project.rootIds[0]]
}

function children(project: Project, node: SceneNode): SceneNode[] {
  return (node as GroupNode).children.map((id) => project.nodes[id])
}

function trackOf(project: Project, node: SceneNode, property: string) {
  return project.tracks.find((track) => track.nodeId === node.id && track.property === property)
}

/** The vertices of each subpath of path data. */
function vertices(d: string): Vec2[][] {
  return (pathDataToCubicPaths(d) ?? []).map((path) =>
    path.vertices.map((point) => ({ x: round(point.x), y: round(point.y) })),
  )
}

const round = (value: number) => Math.round(value * 1000) / 1000 + 0

describe('Lottie import shapes', () => {
  it('an animated rectangle and ellipse become paths with a path track', () => {
    const rect = importLottie(
      lottie([
        {
          ty: 'rc',
          p: keys([0, [50, 50]], [10, [100, 50]]),
          s: still([20, 10]),
          r: still(0),
        },
        fill,
      ]),
    )
    const node = only(rect.project) as PathNode
    expect(node.type).toBe('path')
    // players start a rectangle at its top-right corner and run clockwise
    expect(vertices(node.d)).toEqual([
      [
        { x: 60, y: 45 },
        { x: 60, y: 55 },
        { x: 40, y: 55 },
        { x: 40, y: 45 },
      ],
    ])
    const track = trackOf(rect.project, node, 'pathD')!
    expect(track.keyframes.map((key) => key.time)).toEqual([0, 1000])
    expect(vertices(track.keyframes[1].value as string)[0][0]).toEqual({ x: 110, y: 45 })
    expect(arePathDataCompatible(track.keyframes.map((key) => key.value as string))).toBe(true)
    expect(rect.warnings).toEqual([])

    const ellipse = importLottie(
      lottie([{ ty: 'el', p: still([0, 0]), s: keys([0, [20, 20]], [10, [40, 20]]) }, fill]),
    )
    const oval = only(ellipse.project) as PathNode
    expect(oval.type).toBe('path')
    expect(vertices(oval.d)[0].slice(0, 2)).toEqual([
      { x: 0, y: -10 },
      { x: 10, y: 0 },
    ])
    expect(trackOf(ellipse.project, oval, 'pathD')!.keyframes).toHaveLength(2)

    // an animated radius is not a straight line: one key per frame, one path structure
    const rounded = importLottie(
      lottie([{ ty: 'rc', p: still([0, 0]), s: still([40, 40]), r: keys([0, 0], [10, 10]) }]),
    )
    const roundedTrack = trackOf(rounded.project, only(rounded.project), 'pathD')!
    expect(roundedTrack.keyframes).toHaveLength(11)
    expect(arePathDataCompatible(roundedTrack.keyframes.map((key) => key.value as string))).toBe(
      true,
    )
    // a still rectangle stays a rectangle
    const plain = importLottie(lottie([{ ty: 'rc', p: still([0, 0]), s: still([4, 2]) }]))
    expect(only(plain.project).type).toBe('rect')
  })

  it('a polystar imports as a star or polygon path', () => {
    const star = importLottie(
      lottie([
        {
          ty: 'sr',
          sy: 1,
          pt: still(5),
          p: still([100, 100]),
          r: still(0),
          or: still(50),
          ir: still(20),
          os: still(0),
          is: still(0),
        },
        fill,
      ]),
    )
    const node = only(star.project) as PathNode
    expect(node.type).toBe('path')
    const [points] = vertices(node.d)
    expect(points).toHaveLength(10)
    expect(points[0]).toEqual({ x: 100, y: 50 })
    const angle = (-54 * Math.PI) / 180
    expect(points[1]).toEqual({
      x: round(100 + 20 * Math.cos(angle)),
      y: round(100 + 20 * Math.sin(angle)),
    })

    const polygon = importLottie(
      lottie([
        {
          ty: 'sr',
          sy: 2,
          pt: still(4),
          p: still([0, 0]),
          r: keys([0, 0], [10, 90]),
          or: still(10),
          os: still(0),
        },
        fill,
      ]),
    )
    const shape = only(polygon.project) as PathNode
    expect(vertices(shape.d)).toEqual([
      [
        { x: 0, y: -10 },
        { x: 10, y: 0 },
        { x: 0, y: 10 },
        { x: -10, y: 0 },
      ],
    ])
    // a turning polygon is sampled at every frame
    expect(trackOf(polygon.project, shape, 'pathD')!.keyframes).toHaveLength(11)
    expect(polygon.warnings).toEqual([])
  })

  it('rounded corners round the sharp corners before them', () => {
    const rect = importLottie(
      lottie([
        { ty: 'rc', p: still([0, 0]), s: still([40, 20]), r: still(0) },
        { ty: 'rd', r: still(5) },
        fill,
      ]),
    )
    const node = only(rect.project)
    expect(node.type).toBe('rect')
    expect(node.type === 'rect' && node.rx).toBe(5)

    // a corner becomes two vertices half an edge (at most the radius) along its edges
    const path = importLottie(
      lottie([{ ty: 'gr', it: [square(), { ty: 'tr' }] }, { ty: 'rd', r: still(10) }, fill]),
    )
    const rounded = children(path.project, only(path.project))[0] as PathNode
    expect(vertices(rounded.d)[0].slice(0, 4)).toEqual([
      { x: 0, y: 10 },
      { x: 10, y: 0 },
      { x: 90, y: 0 },
      { x: 100, y: 10 },
    ])
    const [first] = pathDataToCubicPaths(rounded.d)!
    expect(round(first.outTangents[0].y)).toBe(round(-10 * 0.5519))

    const animated = importLottie(lottie([square(), { ty: 'rd', r: keys([0, 0], [10, 10]) }]))
    expect(animated.warningMessages.map((message) => message.key)).toContain(
      'io.lottie.animatedRoundCorners',
    )
  })

  it('trim paths become a dash or a trimmed path', () => {
    const half = importLottie(
      lottie([
        line([0, 0], [100, 0]),
        { ty: 'tm', s: still(0), e: still(50), o: still(0), m: 1 },
        stroke,
      ]),
    )
    const dashed = only(half.project)
    expect(dashed.stroke?.dash).toEqual([50, 50])
    expect(dashed.stroke?.dashOffset).toBe(0)

    const drawOn = importLottie(
      lottie([
        line([0, 0], [100, 0]),
        { ty: 'tm', s: still(0), e: keys([0, 0], [10, 100]), o: still(0) },
        stroke,
      ]),
    )
    const drawn = only(drawOn.project)
    expect(drawn.stroke?.dash).toEqual([100, 100])
    expect(
      trackOf(drawOn.project, drawn, 'dashOffset')!.keyframes.map((key) => [key.time, key.value]),
    ).toEqual([
      [0, 100],
      [1000, 0],
    ])
    const fromStart = importLottie(
      lottie([
        line([0, 0], [100, 0]),
        { ty: 'tm', s: keys([0, 0], [10, 100]), e: still(100), o: still(0) },
        stroke,
      ]),
    )
    expect(
      trackOf(fromStart.project, only(fromStart.project), 'dashOffset')!.keyframes.map(
        (key) => key.value,
      ),
    ).toEqual([200, 100])

    // with a fill, the trimmed part is the path
    const filled = importLottie(
      lottie([line([0, 0], [100, 0]), { ty: 'tm', s: still(80), e: still(20), o: still(0) }, fill]),
    )
    expect(vertices((only(filled.project) as PathNode).d)).toEqual([
      [
        { x: 20, y: 0 },
        { x: 80, y: 0 },
      ],
    ])
    // past the end of a closed path the trimmed part runs on from its start
    const wrapped = importLottie(
      lottie([square(), { ty: 'tm', s: still(0), e: still(50), o: still(270) }, fill]),
    )
    expect(vertices((only(wrapped.project) as PathNode).d)).toEqual([
      [
        { x: 0, y: 100 },
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
    ])
    // both ends moving: baked at every frame
    const both = importLottie(
      lottie([
        line([0, 0], [100, 0]),
        { ty: 'tm', s: keys([0, 0], [10, 50]), e: keys([0, 50], [10, 100]), o: still(0), m: 2 },
        stroke,
      ]),
    )
    const bothNode = only(both.project)
    const track = trackOf(both.project, bothNode, 'pathD')!
    expect(track.keyframes).toHaveLength(11)
    expect(vertices(track.keyframes[5].value as string)).toEqual([
      [
        { x: 25, y: 0 },
        { x: 75, y: 0 },
      ],
    ])
    expect(both.warningMessages.map((message) => message.key)).toContain(
      'io.lottie.trimIndividually',
    )
  })

  it('a repeater imports as its copies', () => {
    const repeater = (m: number, offset = 0) =>
      lottie([
        { ty: 'rc', p: still([0, 0]), s: still([10, 10]), r: still(0) },
        fill,
        {
          ty: 'rp',
          c: still(3),
          o: still(offset),
          m,
          tr: {
            ty: 'tr',
            p: still([20, 0]),
            a: still([0, 0]),
            s: still([100, 100]),
            r: still(30),
            so: still(100),
            eo: still(40),
          },
        },
      ])
    const above = importLottie(repeater(1))
    const copies = children(above.project, only(above.project))
    expect(copies.map((copy) => round(copy.opacity))).toEqual([1, 0.7, 0.4])
    expect(copies.map((copy) => round(copy.transform.rotation))).toEqual([0, 30, 60])
    expect(copies.map((copy) => round(copy.transform.x))).toEqual([0, 20, 40])
    expect(children(above.project, copies[2])[0].type).toBe('rect')

    const below = importLottie(repeater(2, 1))
    const reversed = children(below.project, only(below.project))
    expect(reversed.map((copy) => round(copy.opacity))).toEqual([0.4, 0.7, 1])
    expect(reversed.map((copy) => round(copy.transform.rotation))).toEqual([90, 60, 30])
    expect(below.warnings).toEqual([])
  })

  it('merge paths join or combine the shapes before them', async () => {
    const shapes = (mode: number) => [
      square(10, [0, 0]),
      square(10, [5, 0]),
      { ty: 'mm', mm: mode },
      { ...fill, r: 2 },
    ]
    const joined = importLottie(lottie(shapes(1)))
    const merged = only(joined.project) as PathNode
    expect(merged.type).toBe('path')
    expect(vertices(merged.d)).toHaveLength(2)
    expect(merged.attrs?.['fill-rule']).toBe('evenodd')

    const clipper = await loadClipper()
    const added = only(importLottie(lottie(shapes(2)), { clipper }).project) as PathNode
    const xs = (d: string) =>
      vertices(d)
        .flat()
        .map((point) => point.x)
    expect(vertices(added.d)).toHaveLength(1)
    expect([Math.min(...xs(added.d)), Math.max(...xs(added.d))]).toEqual([0, 15])
    // the bottom shape minus those above it
    const subtracted = only(importLottie(lottie(shapes(3)), { clipper }).project) as PathNode
    expect([Math.min(...xs(subtracted.d)), Math.max(...xs(subtracted.d))]).toEqual([10, 15])
    const intersected = only(importLottie(lottie(shapes(4)), { clipper }).project) as PathNode
    expect([Math.min(...xs(intersected.d)), Math.max(...xs(intersected.d))]).toEqual([5, 10])

    // without the boolean ops the shapes stay as they are, as lottie-web draws them
    const separate = importLottie(lottie(shapes(2)))
    expect(children(separate.project, only(separate.project))).toHaveLength(2)
    expect(separate.warningMessages.map((message) => message.key)).toEqual([
      'io.lottie.mergeSeparate',
    ])
  })

  it('offset path, pucker and bloat, twist and zig zag are left out with a warning', () => {
    const result = importLottie(
      lottie([
        square(),
        { ty: 'op' },
        { ty: 'pb' },
        { ty: 'tw' },
        { ty: 'zz' },
        { ty: 'rd', r: still(1) },
        { ty: 'tm', s: still(0), e: still(100), o: still(0) },
        fill,
      ]),
    )
    expect(result.warningMessages.map((message) => message.vars?.type)).toEqual([
      'op',
      'pb',
      'tw',
      'zz',
    ])
  })

  describe('one even-odd fill over several contours', () => {
    const box = (size: number, at: number) => square(size, [at, at]).ks.k
    /** a square of `size` keyed from frame `from` to `to`, growing by 10 */
    const growing = (size: number, at: number, from: number, to: number) => ({
      ty: 'sh',
      ks: {
        a: 1,
        k: [
          { t: from, s: [box(size, at)] },
          { t: to, s: [box(size + 10, at)] },
        ],
      },
    })

    it('a still compound shape under a visible even-odd fill is one path with its hole', () => {
      const result = importLottie(lottie([square(100), square(50, [25, 25]), { ...fill, r: 2 }]))
      const ring = only(result.project) as PathNode
      expect(ring.type).toBe('path')
      expect(vertices(ring.d)).toHaveLength(2)
      expect(ring.attrs?.['fill-rule']).toBe('evenodd')
      // a gradient fill counts the same
      const gradient = {
        ty: 'gf',
        r: 2,
        o: still(100),
        s: still([0, 0]),
        e: still([100, 0]),
        t: 1,
        g: { p: 2, k: still([0, 1, 0, 0, 1, 0, 0, 1]) },
      }
      const graded = only(
        importLottie(lottie([square(100), square(50, [25, 25]), gradient])).project,
      ) as PathNode
      expect(graded.attrs?.['fill-rule']).toBe('evenodd')
      expect(vertices(graded.d)).toHaveLength(2)
    })

    it('a hidden even-odd fill does not make a compound path', () => {
      const result = importLottie(
        lottie([square(100), square(50, [25, 25]), { ...fill, r: 2, hd: true }, { ...fill, r: 1 }]),
      )
      const parts = children(result.project, only(result.project))
      expect(parts).toHaveLength(2)
      expect(parts.every((part) => part.attrs?.['fill-rule'] === undefined)).toBe(true)
    })

    it('contours keyed at the same times keep their keys; at other times they stay separate', () => {
      const shared = importLottie(lottie([square(100), growing(50, 25, 0, 20), { ...fill, r: 2 }]))
      const ring = only(shared.project) as PathNode
      expect(ring.attrs?.['fill-rule']).toBe('evenodd')
      // the two source keys, never one key per frame
      expect(trackOf(shared.project, ring, 'pathD')?.keyframes).toHaveLength(2)

      const apart = importLottie(
        lottie([growing(100, 0, 0, 10), growing(50, 25, 5, 20), { ...fill, r: 2 }]),
      )
      expect(children(apart.project, only(apart.project))).toHaveLength(2)
      expect(apart.warningMessages.map((message) => message.key)).toContain(
        'io.lottie.mergeSeparate',
      )
    })
  })
})
