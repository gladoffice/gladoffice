// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import {
  createEllipse,
  createGroup,
  createLine,
  createPath,
  createPolygon,
  createRect,
} from '../model/factories'
import { applyMatrix, findParentId, matrixForTransform, multiplyMatrices } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { AnimTrack, Project, SceneNode } from '../model/types'
import { exportLottie } from './lottie-export'
import { importLottie } from './lottie-import'

function keyframes(values: Array<[number, number | string]>): AnimTrack['keyframes'] {
  return values.map(([time, value], index) => ({
    id: `key-${index}`,
    time,
    value,
    easing:
      index === 0
        ? { kind: 'bezier', p1: { x: 0.25, y: 0.1 }, p2: { x: 0.75, y: 0.9 } }
        : { kind: 'hold' },
  }))
}

type Json = Record<string, unknown>

/** A static Lottie transform as players compose it: `translate(p) · rotate(r) · skew(sk) · scale(s) · translate(-a)`. */
function playerMatrix(ks: Json): Matrix {
  const value = (key: string, fallback: number[]): number[] => {
    const property = ks[key] as { k: number | number[] } | undefined
    if (!property) return fallback
    return Array.isArray(property.k) ? property.k : [property.k]
  }
  const [ax, ay] = value('a', [0, 0])
  const [px, py] = value('p', [0, 0])
  const [sx, sy] = value('s', [100, 100])
  const radians = (value('r', [0])[0] * Math.PI) / 180
  const skew = (value('sk', [0])[0] * Math.PI) / 180
  const identity: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  return [
    { ...identity, e: px, f: py },
    {
      a: Math.cos(radians),
      b: Math.sin(radians),
      c: -Math.sin(radians),
      d: Math.cos(radians),
      e: 0,
      f: 0,
    },
    { ...identity, c: -Math.tan(skew) },
    { ...identity, a: sx / 100, d: sy / 100 },
    { ...identity, e: -ax, f: -ay },
  ].reduce(multiplyMatrices)
}

/** The node's world matrix and opacity in the imported project. */
function editorWorld(project: Project, id: string): { matrix: Matrix; opacity: number } {
  let matrix = matrixForTransform(project.nodes[id].transform)
  let opacity = project.nodes[id].opacity
  for (let parent = findParentId(project, id); parent; parent = findParentId(project, parent)) {
    matrix = multiplyMatrices(matrixForTransform(project.nodes[parent].transform), matrix)
    opacity *= project.nodes[parent].opacity
  }
  return { matrix, opacity }
}

describe('importLottie', () => {
  it('a Lottie file from another tool imports where a player draws it', () => {
    const fill = { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 } }
    const rectangle = (p: number[], s: number[]) => ({
      ty: 'rc',
      p: { a: 0, k: p },
      s: { a: 0, k: s },
      r: { a: 0, k: 0 },
    })
    const shoulder: Json = {
      a: { a: 0, k: [10, 5, 0] },
      p: { a: 0, k: [100, 50, 0] },
      r: { a: 0, k: 30 },
      s: { a: 0, k: [200, 100, 100] },
      o: { a: 0, k: 30 },
    }
    const arm: Json = {
      a: { a: 0, k: [20, 10, 0] },
      p: { a: 0, k: [5, 5, 0] },
      r: { a: 0, k: -15 },
      s: { a: 0, k: [100, 100, 100] },
      o: { a: 0, k: 50 },
    }
    const armGroup: Json = {
      ty: 'tr',
      a: { a: 0, k: [3, 4] },
      p: { a: 0, k: [6, 7] },
      r: { a: 0, k: 10 },
      s: { a: 0, k: [100, 150] },
      o: { a: 0, k: 100 },
    }
    const hand: Json = {
      a: { a: 0, k: [8, 4, 0] },
      p: { a: 0, k: [60, 10, 0] },
      r: { a: 0, k: 20 },
      s: { a: 0, k: [100, 100, 100] },
      o: { a: 0, k: 40 },
    }
    const skewed: Json = {
      a: { a: 0, k: [5, 5, 0] },
      p: { a: 0, k: [50, 150, 0] },
      r: { a: 0, k: 15 },
      s: { a: 0, k: [150, 80, 100] },
      o: { a: 0, k: 100 },
      sk: { a: 0, k: 25 },
      sa: { a: 0, k: 0 },
    }
    const result = importLottie({
      v: '5.7.0',
      fr: 30,
      ip: 0,
      op: 30,
      w: 400,
      h: 300,
      nm: 'Other tool',
      layers: [
        {
          ind: 3,
          ty: 4,
          nm: 'Hand',
          parent: 2,
          ks: hand,
          shapes: [rectangle([0, 0], [16, 8]), fill],
        },
        {
          ind: 2,
          ty: 4,
          nm: 'Arm',
          parent: 1,
          ks: arm,
          shapes: [
            { ty: 'gr', nm: 'Arm shape', it: [rectangle([20, 10], [40, 20]), fill, armGroup] },
          ],
        },
        { ind: 1, ty: 3, nm: 'Shoulder', ks: shoulder },
        { ind: 4, ty: 4, nm: 'Skewed', ks: skewed, shapes: [rectangle([10, 0], [30, 12]), fill] },
      ],
    })
    expect(result.warnings).toEqual([])
    const project = result.project
    // The null layer draws nothing: three drawn layers.
    expect(project.rootIds).toHaveLength(3)
    const rectOf = (width: number) =>
      Object.values(project.nodes).find((node) => node.type === 'rect' && node.width === width)!
    const cases: Array<{
      width: number
      height: number
      center: number[]
      player: Matrix
      opacity: number
    }> = [
      {
        width: 16,
        height: 8,
        center: [0, 0],
        player: [shoulder, arm, hand].map(playerMatrix).reduce(multiplyMatrices),
        // Parents do not pass their opacity down.
        opacity: 0.4,
      },
      {
        width: 40,
        height: 20,
        center: [20, 10],
        player: [shoulder, arm, armGroup].map(playerMatrix).reduce(multiplyMatrices),
        opacity: 0.5,
      },
      { width: 30, height: 12, center: [10, 0], player: playerMatrix(skewed), opacity: 1 },
    ]
    for (const { width, height, center, player, opacity } of cases) {
      const node = rectOf(width)
      expect(node).toBeDefined()
      const editor = editorWorld(project, node.id)
      expect(editor.opacity).toBeCloseTo(opacity, 9)
      for (const [u, v] of [
        [0, 0],
        [width, 0],
        [width, height],
        [0, height],
      ]) {
        const drawn = applyMatrix(editor.matrix, { x: u, y: v })
        const expected = applyMatrix(player, {
          x: center[0] - width / 2 + u,
          y: center[1] - height / 2 + v,
        })
        expect(Math.hypot(drawn.x - expected.x, drawn.y - expected.y)).toBeLessThan(1e-6)
      }
    }
  })

  it('round-trips node types, hierarchy, transforms, colors, and animation values', () => {
    const rect = createRect({
      id: 'rect',
      name: 'Rectangle',
      width: 80,
      height: 50,
      rx: 7,
      transform: { x: 12, y: 18, rotation: 8, scaleX: 1.1, scaleY: 0.9, anchorX: 40, anchorY: 25 },
      fill: { kind: 'solid', color: '#336699' },
      stroke: {
        paint: { kind: 'solid', color: '#aa5500' },
        width: 3,
        cap: 'square',
        join: 'round',
        dash: [5, 2],
        dashOffset: 1,
      },
    })
    const ellipse = createEllipse({
      id: 'ellipse',
      name: 'Ellipse',
      rx: 20,
      ry: 12,
      fill: { kind: 'solid', color: '#00aa44' },
    })
    const line = createLine({ id: 'line', name: 'Line', x2: 25, y2: 15 })
    const polygon = createPolygon({
      id: 'polygon',
      name: 'Polygon',
      points: [
        { x: 1, y: 2 },
        { x: 20, y: 3 },
        { x: 10, y: 18 },
      ],
      closed: true,
    })
    const path = createPath({
      id: 'path',
      name: 'Path',
      d: 'M0 0 C5 0 10 5 10 10 Z',
      fill: { kind: 'solid', color: '#ff00aa' },
    })
    const group = createGroup({
      id: 'group',
      name: 'Group',
      children: [rect.id, ellipse.id, line.id, polygon.id, path.id],
      transform: { x: 4, y: 6, rotation: -3, scaleX: 1, scaleY: 1, anchorX: 2, anchorY: 3 },
    })
    const nodes: SceneNode[] = [group, rect, ellipse, line, polygon, path]
    const tracks: AnimTrack[] = [
      {
        id: 'x',
        nodeId: rect.id,
        property: 'x',
        keyframes: keyframes([
          [0, 12],
          [750, 90],
        ]),
      },
      {
        id: 'y',
        nodeId: rect.id,
        property: 'y',
        keyframes: keyframes([
          [0, 18],
          [750, 45],
        ]),
      },
      {
        id: 'rotation',
        nodeId: rect.id,
        property: 'rotation',
        keyframes: keyframes([
          [0, 8],
          [750, 40],
        ]),
      },
      {
        id: 'scale-x',
        nodeId: rect.id,
        property: 'scaleX',
        keyframes: keyframes([
          [0, 1.1],
          [750, 1.5],
        ]),
      },
      {
        id: 'scale-y',
        nodeId: rect.id,
        property: 'scaleY',
        keyframes: keyframes([
          [0, 0.9],
          [750, 0.5],
        ]),
      },
      {
        id: 'opacity',
        nodeId: rect.id,
        property: 'opacity',
        keyframes: keyframes([
          [0, 1],
          [750, 0.25],
        ]),
      },
      {
        id: 'fill',
        nodeId: rect.id,
        property: 'fillColor',
        keyframes: keyframes([
          [0, '#336699'],
          [750, '#ff0000'],
        ]),
      },
      {
        id: 'stroke',
        nodeId: rect.id,
        property: 'strokeColor',
        keyframes: keyframes([
          [0, '#aa5500'],
          [750, '#ffffff'],
        ]),
      },
      {
        id: 'width',
        nodeId: rect.id,
        property: 'strokeWidth',
        keyframes: keyframes([
          [0, 3],
          [750, 9],
        ]),
      },
      {
        id: 'dash',
        nodeId: rect.id,
        property: 'dashOffset',
        keyframes: keyframes([
          [0, 1],
          [750, 12],
        ]),
      },
      {
        id: 'morph',
        nodeId: path.id,
        property: 'pathD',
        keyframes: keyframes([
          [0, path.d],
          [750, 'M0 0 C8 0 18 8 18 18 Z'],
        ]),
      },
    ]
    const source: Project = {
      version: 1,
      id: 'round-trip',
      name: 'Round trip',
      width: 320,
      height: 180,
      background: '#ffffff',
      fps: 30,
      duration: 1500,
      nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
      rootIds: [group.id],
      tracks,
    }

    const exported = exportLottie(source)
    const imported = importLottie(exported.lottie)

    expect(imported.warnings).toEqual([])
    expect(imported.project.rootIds).toEqual(source.rootIds)
    expect(imported.project.nodes.group.type).toBe('group')
    expect((imported.project.nodes.group as ReturnType<typeof createGroup>).children).toEqual(
      group.children,
    )
    for (const node of nodes) {
      expect(imported.project.nodes[node.id].type).toBe(node.type)
      expect(imported.project.nodes[node.id].transform).toEqual(node.transform)
      if (node.type !== 'group') expect(imported.project.nodes[node.id].fill).toEqual(node.fill)
    }
    expect(imported.project.nodes.rect.stroke).toEqual(rect.stroke)
    const importedTracks = new Map(
      imported.project.tracks.map((track) => [`${track.nodeId}:${track.property}`, track]),
    )
    for (const track of tracks) {
      const roundTripped = importedTracks.get(`${track.nodeId}:${track.property}`)
      expect(roundTripped?.keyframes.map(({ time, value }) => ({ time, value }))).toEqual(
        track.keyframes.map(({ time, value }) => ({ time, value })),
      )
    }
    expect(importedTracks.get('rect:x')?.keyframes[0].easing).toEqual({
      kind: 'bezier',
      p1: { x: 0.25, y: 0.1 },
      p2: { x: 0.75, y: 0.9 },
    })
  })

  it('writes gladoffice: match names on export and reads them back on import', () => {
    const rect = createRect({ id: 'rect', name: 'Rectangle', width: 40, height: 20 })
    const ellipse = createEllipse({ id: 'ellipse', name: 'Ellipse', rx: 10, ry: 6 })
    const group = createGroup({ id: 'group', name: 'Group', children: [rect.id, ellipse.id] })
    const nodes: SceneNode[] = [group, rect, ellipse]
    const source: Project = {
      version: 1,
      id: 'markers',
      name: 'Markers',
      width: 100,
      height: 80,
      background: '#ffffff',
      fps: 30,
      duration: 1000,
      nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
      rootIds: [group.id],
      tracks: [],
    }

    const lottie = exportLottie(source).lottie
    expect(JSON.stringify(lottie)).toContain('gladoffice:rect')

    const imported = importLottie(lottie)
    expect(imported.warnings).toEqual([])
    expect(imported.project.rootIds).toEqual(source.rootIds)
    for (const node of nodes) {
      expect(imported.project.nodes[node.id].type).toBe(node.type)
    }
  })

  it('imports ordinary Lottie bezier paths and hold/bezier easing without editor metadata', () => {
    const shapeA = {
      i: [
        [0, 0],
        [-2, 0],
      ],
      o: [
        [2, 0],
        [0, 0],
      ],
      v: [
        [0, 0],
        [10, 10],
      ],
      c: false,
    }
    const shapeB = {
      i: [
        [0, 0],
        [-4, 0],
      ],
      o: [
        [4, 0],
        [0, 0],
      ],
      v: [
        [0, 0],
        [20, 20],
      ],
      c: false,
    }
    const result = importLottie({
      v: '5.7.0',
      fr: 30,
      ip: 0,
      op: 60,
      w: 100,
      h: 100,
      nm: 'External',
      assets: [],
      layers: [
        {
          ty: 4,
          nm: 'Curve',
          ks: {
            a: { a: 0, k: [0, 0, 0] },
            p: {
              a: 1,
              k: [
                {
                  t: 0,
                  s: [0, 5, 0],
                  e: [20, 25, 0],
                  o: { x: [0.2], y: [0.1] },
                  i: { x: [0.8], y: [0.9] },
                },
                { t: 30, s: [20, 25, 0], e: [40, 45, 0], h: 1 },
                { t: 60, s: [40, 45, 0] },
              ],
            },
            s: { a: 0, k: [100, 100, 100] },
            r: { a: 0, k: 0 },
            o: { a: 0, k: 100 },
          },
          shapes: [
            {
              ty: 'sh',
              nm: 'Curve path',
              ks: {
                a: 1,
                k: [
                  { t: 0, s: [shapeA], e: [shapeB], o: { x: 0, y: 0 }, i: { x: 1, y: 1 } },
                  { t: 30, s: [shapeB] },
                ],
              },
            },
            { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 } },
          ],
        },
      ],
    })

    const node = result.project.nodes[result.project.rootIds[0]]
    expect(node.type).toBe('path')
    expect((node as ReturnType<typeof createPath>).d).toContain('C2 0 8 10 10 10')
    const x = result.project.tracks.find((track) => track.property === 'x')!
    expect(x.keyframes.map((keyframe) => keyframe.time)).toEqual([0, 1000, 2000])
    expect(x.keyframes[0].easing).toEqual({
      kind: 'bezier',
      p1: { x: 0.2, y: 0.1 },
      p2: { x: 0.8, y: 0.9 },
    })
    expect(x.keyframes[1].easing).toEqual({ kind: 'hold' })
    const pathTrack = result.project.tracks.find((track) => track.property === 'pathD')!
    expect(pathTrack.keyframes.map((keyframe) => keyframe.time)).toEqual([0, 1000])
  })

  it('round-trips skew under an animated non-uniform scale and moves offset shapes with their keys', () => {
    const skewed = createRect({
      id: 'skewed',
      name: 'Skewed',
      width: 40,
      height: 20,
      transform: { x: 5, y: 6, rotation: 10, scaleX: 1, scaleY: 1, skewX: 25 },
    })
    const source: Project = {
      version: 1,
      id: 'skew-scale',
      name: 'Skew and scale',
      width: 100,
      height: 100,
      background: '#ffffff',
      fps: 30,
      duration: 1000,
      nodes: { [skewed.id]: skewed },
      rootIds: [skewed.id],
      tracks: (['scaleX', 'scaleY'] as const).map((property) => ({
        id: property,
        nodeId: skewed.id,
        property,
        keyframes: keyframes([
          [0, 1],
          [1000, property === 'scaleX' ? 2 : 0.5],
        ]),
      })),
    }
    const exported = exportLottie(source)
    const layer = (exported.lottie.layers as Array<Record<string, unknown>>)[0]
    // The player's `sk` follows `sx / sy`, baked per frame.
    expect(((layer.ks as Record<string, unknown>).sk as { a: number }).a).toBe(1)
    const imported = importLottie(exported.lottie)
    expect(imported.warnings).toEqual([])
    expect(imported.project.nodes.skewed.transform).toEqual(skewed.transform)

    // A rectangle off its layer's origin: the anchor stays the same point, x/y keys follow.
    const moved = importLottie({
      v: '5.7.0',
      fr: 30,
      ip: 0,
      op: 30,
      w: 100,
      h: 100,
      layers: [
        {
          ty: 4,
          nm: 'Moved',
          ks: {
            a: { a: 0, k: [5, 5, 0] },
            p: {
              a: 1,
              k: [
                { t: 0, s: [50, 150, 0], o: { x: 0, y: 0 }, i: { x: 1, y: 1 } },
                { t: 30, s: [80, 100, 0] },
              ],
            },
          },
          shapes: [
            { ty: 'rc', p: { a: 0, k: [10, 0] }, s: { a: 0, k: [30, 12] }, r: { a: 0, k: 0 } },
          ],
        },
      ],
    }).project
    const node = moved.nodes[moved.rootIds[0]]
    // The rectangle's corner sits at (-5, -6) in layer space: anchor (5, 5) is (10, 11) from it.
    expect(node.transform).toMatchObject({ x: 40, y: 139, anchorX: 10, anchorY: 11 })
    const values = (property: string) =>
      moved.tracks
        .find((track) => track.property === property)!
        .keyframes.map((keyframe) => keyframe.value)
    expect(values('x')).toEqual([40, 70])
    expect(values('y')).toEqual([139, 89])
  })

  it('round-trips skewX through sk and warns for a skew axis it cannot map', () => {
    const skewed = createRect({
      id: 'skewed',
      name: 'Skewed',
      width: 40,
      height: 20,
      transform: {
        x: 5,
        y: 6,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        anchorX: 0,
        anchorY: 0,
        skewX: 20,
      },
    })
    const source: Project = {
      version: 1,
      id: 'skew',
      name: 'Skew',
      width: 100,
      height: 100,
      background: '#ffffff',
      fps: 30,
      duration: 1000,
      nodes: { [skewed.id]: skewed },
      rootIds: [skewed.id],
      tracks: [],
    }

    const exported = exportLottie(source)
    const layer = (exported.lottie.layers as Array<Record<string, unknown>>)[0]
    // Players skew by `x' = x - tan(sk)·y`: the editor's +20° is Lottie's -20°.
    expect((layer.ks as Record<string, unknown>).sk).toEqual({ a: 0, k: -20 })
    const imported = importLottie(exported.lottie)
    expect(imported.warnings).toEqual([])
    expect(imported.project.nodes.skewed.transform).toEqual(skewed.transform)

    const axisSkew = importLottie({
      v: '5.7.0',
      fr: 30,
      ip: 0,
      op: 30,
      w: 100,
      h: 100,
      nm: 'Axis',
      assets: [],
      layers: [
        {
          ty: 4,
          nm: 'Axis skew',
          ks: {
            a: { a: 0, k: [0, 0, 0] },
            p: { a: 0, k: [0, 0, 0] },
            s: { a: 0, k: [100, 100, 100] },
            r: { a: 0, k: 0 },
            o: { a: 0, k: 100 },
            sk: { a: 0, k: 15 },
            sa: { a: 0, k: 45 },
          },
          shapes: [
            { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [10, 10] }, r: { a: 0, k: 0 } },
          ],
        },
      ],
    })
    expect(axisSkew.warnings.some((warning) => warning.includes('Skew'))).toBe(true)
    expect(axisSkew.project.nodes[axisSkew.project.rootIds[0]].transform.skewX ?? 0).toBe(0)
  })

  it('warns and continues past assets, unsupported layers, masks, mattes, gradients, and expressions', () => {
    const json: Record<string, unknown> = {
      v: '5.7.4',
      fr: 30,
      ip: 0,
      op: 60,
      w: 100,
      h: 100,
      nm: 'Warnings',
      assets: [
        { id: 'photo', p: 'photo.png' },
        { id: 'precomp', layers: [] },
      ],
      layers: [
        { ty: 5, nm: 'Text layer' },
        { ty: 2, nm: 'Image layer' },
        {
          ty: 4,
          nm: 'Supported remainder',
          hasMask: true,
          tt: 1,
          ks: {
            a: { a: 0, k: [0, 0, 0] },
            p: { a: 0, k: [0, 0, 0], x: 'wiggle(2, 10)' },
            s: { a: 0, k: [100, 100, 100] },
            r: { a: 0, k: 0 },
            o: { a: 0, k: 100 },
          },
          shapes: [
            { ty: 'gf', nm: 'Gradient fill' },
            { ty: 'rc', p: { a: 0, k: [10, 10] }, s: { a: 0, k: [20, 20] }, r: { a: 0, k: 0 } },
          ],
        },
      ],
    }

    const result = importLottie(json)

    expect(result.project.rootIds).toHaveLength(1)
    expect(result.warnings.some((warning) => warning.includes('image “photo”'))).toBe(true)
    expect(result.warnings.some((warning) => warning.includes('precomposition “precomp”'))).toBe(
      true,
    )
    expect(result.warnings.some((warning) => warning.includes('text layer'))).toBe(true)
    expect(result.warnings.some((warning) => warning.includes('Image layer'))).toBe(true)
    expect(result.warnings.some((warning) => warning.includes('Masks'))).toBe(true)
    expect(result.warnings.some((warning) => warning.includes('Matte'))).toBe(true)
    expect(result.warnings.some((warning) => warning.includes('Gradient shape'))).toBe(true)
    expect(result.warnings.some((warning) => warning.includes('Expression'))).toBe(true)
  })

  it('throws friendly errors for malformed input', () => {
    expect(() => importLottie({})).toThrowError(
      'Unable to import Lottie: lottie.v must be a string.',
    )
    expect(() => importLottie(null as unknown as Record<string, unknown>)).toThrowError(
      'Unable to import Lottie: lottie must be an object.',
    )
    expect(() =>
      importLottie({ v: '5.7.0', fr: 0, ip: 0, op: 1, w: 10, h: 10, layers: [] }),
    ).toThrowError('Unable to import Lottie: lottie.fr must be greater than zero.')
  })

  it("a Lottie group's first item imports on top", () => {
    const fill = (r: number) => ({ ty: 'fl', c: { a: 0, k: [r, 0, 0, 1] }, o: { a: 0, k: 100 } })
    const rect = (name: string, r: number) => ({
      ty: 'gr',
      nm: name,
      it: [
        { ty: 'rc', p: { a: 0, k: [5, 5] }, s: { a: 0, k: [10, 10] }, r: { a: 0, k: 0 } },
        fill(r),
        { ty: 'tr' },
      ],
    })
    const imported = importLottie({
      v: '5.7.0',
      fr: 30,
      ip: 0,
      op: 30,
      w: 100,
      h: 100,
      layers: [
        {
          ind: 1,
          ty: 4,
          nm: 'Stack',
          ks: {},
          shapes: [
            {
              ty: 'rc',
              nm: 'Front',
              p: { a: 0, k: [5, 5] },
              s: { a: 0, k: [4, 4] },
              r: { a: 0, k: 0 },
            },
            { ty: 'gr', nm: 'Pair', it: [rect('Top', 1), rect('Bottom', 0.5), { ty: 'tr' }] },
            rect('Back', 0.2),
            fill(0.8),
          ],
        },
      ],
    }).project
    const names = (ids: string[]) => ids.map((id) => imported.nodes[id].name)
    const layer = imported.nodes[imported.rootIds[0]]
    expect(layer.type).toBe('group')
    if (layer.type !== 'group') return
    expect(names(layer.children)).toEqual(['Back', 'Pair', 'Front'])
    const pair = imported.nodes[layer.children[1]]
    if (pair.type !== 'group') throw new Error('Pair is not a group')
    expect(names(pair.children)).toEqual(['Bottom', 'Top'])
  })

  it('export then import keeps the draw order and the stroke over the fill', () => {
    const stroke = {
      paint: { kind: 'solid' as const, color: '#000000' },
      width: 2,
      cap: 'butt' as const,
      join: 'miter' as const,
      dash: [],
      dashOffset: 0,
    }
    const a = createRect({ id: 'a', name: 'A', fill: { kind: 'solid', color: '#ff0000' }, stroke })
    const b = createEllipse({
      id: 'b',
      name: 'B',
      rx: 5,
      ry: 5,
      fill: { kind: 'solid', color: '#00ff00' },
    })
    const c = createRect({ id: 'c', name: 'C', fill: { kind: 'solid', color: '#0000ff' } })
    const inner = createGroup({ id: 'inner', name: 'Inner', children: [b.id, c.id] })
    const outer = createGroup({ id: 'outer', name: 'Outer', children: [a.id, inner.id] })
    const top = createRect({ id: 'top', name: 'Top', fill: { kind: 'solid', color: '#ffffff' } })
    const nodes: SceneNode[] = [outer, inner, a, b, c, top]
    const source: Project = {
      version: 1,
      id: 'order',
      name: 'Order',
      width: 100,
      height: 100,
      background: '#ffffff',
      fps: 30,
      duration: 1000,
      nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
      rootIds: [outer.id, top.id],
      tracks: [],
    }
    const imported = importLottie(exportLottie(source).lottie).project
    expect(imported.rootIds).toEqual(source.rootIds)
    for (const group of [outer, inner]) {
      const node = imported.nodes[group.id]
      expect(node.type === 'group' && node.children).toEqual(group.children)
    }
    expect(imported.nodes.a.fill).toEqual({ kind: 'solid', color: '#ff0000' })
    expect(imported.nodes.a.stroke).toMatchObject({ width: 2, paint: stroke.paint })
  })
})

describe('Lottie import safety', () => {
  // docs/spec/svg-editor.md, Import safety: expressions are After Effects JavaScript that
  // a full player runs with eval; the import keeps the static value and never runs them,
  // and loads no picture from an address
  it('never runs an expression and never loads a remote picture', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const host = globalThis as { __lottiePwned?: number }
    try {
      const result = importLottie({
        v: '5.7.4',
        fr: 30,
        ip: 0,
        op: 30,
        w: 100,
        h: 100,
        assets: [
          { id: 'remote', w: 10, h: 10, u: 'https://tracker.example/', p: 'pixel.png', e: 0 },
        ],
        layers: [
          { ty: 2, nm: 'Remote picture', refId: 'remote', ks: {} },
          {
            ty: 4,
            nm: 'Shape',
            ks: {
              p: { a: 0, k: [5, 5, 0], x: 'globalThis.__lottiePwned = 1; [0, 0]' },
              o: { a: 0, k: 100, x: "fetch('https://tracker.example/x')" },
            },
            shapes: [
              { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [10, 10] }, r: { a: 0, k: 0 } },
            ],
          },
        ],
      })
      expect(host.__lottiePwned).toBeUndefined()
      expect(fetchSpy).not.toHaveBeenCalled()
      const saved = JSON.stringify(result.project)
      expect(saved).not.toContain('tracker.example')
      expect(saved).not.toContain('__lottiePwned')
      // the static value stays, and the user is told
      expect(result.warnings.some((w) => w.includes('Expression'))).toBe(true)
      expect(result.warnings.some((w) => w.includes('remote'))).toBe(true)
    } finally {
      vi.unstubAllGlobals()
      delete host.__lottiePwned
    }
  })
})
