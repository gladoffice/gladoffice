// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { boneAnimation } from '../bones/bake'
import { partMatrices } from '../bones/pose'
import { bone, boneTrack, group, makeProject, rect } from '../bones/testing'
import { sampleProject } from '../engine/sample'
import {
  applyMatrix,
  getNodeParentWorldMatrix,
  matrixForTransform,
  multiplyMatrices,
} from '../model/geometry'
import type { Matrix } from '../model/geometry'
import { createEllipse, createGroup, createPath, createRect } from '../model/factories'
import type { AnimTrack, Easing, Project, Transform } from '../model/types'
import fixture from './__fixtures__/inkscape-sample.svg?raw'
import { exportLottie } from './lottie-export'
import { importSvg } from './svg-import'

function keyframe(id: string, time: number, value: number | string, easing: Easing) {
  return { id, time, value, easing }
}

/** A bone-less project with groups, nested groups and eased tracks. */
function plainProject(): Project {
  const bezier: Easing = { kind: 'bezier', p1: { x: 0.2, y: 0.1 }, p2: { x: 0.8, y: 0.9 } }
  const card = createRect({
    id: 'card',
    name: 'Card',
    width: 120,
    height: 80,
    rx: 12,
    opacity: 0.75,
    transform: { x: 30, y: 40, rotation: 15, scaleX: 1.2, scaleY: 0.8, anchorX: 60, anchorY: 40 },
    stroke: {
      paint: { kind: 'solid', color: '#ff8800' },
      width: 4,
      cap: 'round',
      join: 'bevel',
      dash: [8, 3],
      dashOffset: 2,
    },
  })
  const dot = createEllipse({ id: 'dot', name: 'Dot', rx: 5, ry: 7, transform: { x: 3, y: 4 } })
  const curve = createPath({ id: 'curve', name: 'Curve', d: 'M0 0 L10 0 L10 10 Z' })
  const inner = createGroup({ id: 'inner', name: 'Inner', children: ['dot', 'curve'] })
  const outer = createGroup({
    id: 'outer',
    name: 'Outer',
    children: ['inner'],
    transform: { x: 10, y: 20, rotation: 30, skewX: 5 },
  })
  const tracks: AnimTrack[] = [
    {
      id: 'x',
      nodeId: 'card',
      property: 'x',
      keyframes: [keyframe('x0', 0, 0, bezier), keyframe('x1', 1000, 100, { kind: 'linear' })],
    },
    {
      id: 'r',
      nodeId: 'outer',
      property: 'rotation',
      keyframes: [
        keyframe('r0', 0, 0, { kind: 'preset', name: 'easeInOutCubic' }),
        keyframe('r1', 800, 90, { kind: 'hold' }),
        keyframe('r2', 1200, 45, { kind: 'linear' }),
      ],
    },
    {
      id: 'd',
      nodeId: 'curve',
      property: 'pathD',
      keyframes: [
        keyframe('d0', 0, 'M0 0 L10 0 L10 10 Z', bezier),
        keyframe('d1', 1000, 'M0 0 L20 0 L20 20 Z', { kind: 'linear' }),
      ],
    },
  ]
  return {
    version: 1,
    id: 'plain',
    name: 'Plain',
    width: 640,
    height: 360,
    background: '#ffffff',
    fps: 24,
    duration: 2500,
    nodes: Object.fromEntries([card, dot, curve, inner, outer].map((node) => [node.id, node])),
    rootIds: ['card', 'outer'],
    tracks,
  }
}

/** The exported JSON with node ids numbered in order of appearance (imports use random ids). */
function canonicalHash(lottie: unknown): string {
  const ids = new Map<string, string>()
  const text = JSON.stringify(lottie, (key, value: unknown) => {
    if (key !== 'smId' || typeof value !== 'string') return value
    if (!ids.has(value)) ids.set(value, `n${ids.size}`)
    return ids.get(value)
  })
  return createHash('sha256').update(text).digest('hex')
}

// A small Lottie evaluator, as players compute a layer's matrix.

interface LottieKey {
  t: number
  s: unknown
  e?: unknown
  h?: number
  o?: { x: number; y: number }
  i?: { x: number; y: number }
}
interface LottieProperty {
  a: number
  k: unknown
}
type Layer = Record<string, unknown> & { ind: number; ty: number; parent?: number }

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

function numbers(value: unknown): number[] {
  return Array.isArray(value) ? (value as number[]) : [value as number]
}

/** The cubic Bezier easing `(0,0) o i (1,1)` at `x`, solved by bisection. */
function bezierAt(o: { x: number; y: number }, i: { x: number; y: number }, x: number): number {
  const coordinate = (t: number, p1: number, p2: number) =>
    3 * (1 - t) * (1 - t) * t * p1 + 3 * (1 - t) * t * t * p2 + t * t * t
  let low = 0
  let high = 1
  for (let step = 0; step < 80; step += 1) {
    const middle = (low + high) / 2
    if (coordinate(middle, o.x, i.x) < x) low = middle
    else high = middle
  }
  return coordinate((low + high) / 2, o.y, i.y)
}

function valueAt(property: LottieProperty, frame: number): number[] {
  if (property.a !== 1) return numbers(property.k)
  const keys = property.k as LottieKey[]
  if (frame <= keys[0].t) return numbers(keys[0].s)
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index]
    const next = keys[index + 1]
    if (!next) return numbers(key.s)
    if (frame >= next.t) continue
    if (key.h === 1) return numbers(key.s)
    const eased = bezierAt(key.o!, key.i!, (frame - key.t) / (next.t - key.t))
    const start = numbers(key.s)
    const end = numbers(key.e ?? next.s)
    return start.map((value, axis) => value + (end[axis] - value) * eased)
  }
  return numbers(keys.at(-1)!.s)
}

/** `translate(p) · rotate(r) · skew(sk) · scale(s) · translate(-a)`, as Lottie players do. */
function layerMatrix(layer: Layer, frame: number): Matrix {
  const ks = layer.ks as Record<string, LottieProperty>
  expect(valueAt(ks.sa, frame)[0]).toBe(0)
  const [ax, ay] = valueAt(ks.a, frame)
  const [px, py] = valueAt(ks.p, frame)
  const [sx, sy] = valueAt(ks.s, frame)
  const radians = (valueAt(ks.r, frame)[0] * Math.PI) / 180
  const skew = (valueAt(ks.sk, frame)[0] * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const steps: Matrix[] = [
    { ...IDENTITY, e: px, f: py },
    { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 },
    { ...IDENTITY, c: -Math.tan(skew) },
    { ...IDENTITY, a: sx / 100, d: sy / 100 },
    { ...IDENTITY, e: -ax, f: -ay },
  ]
  return steps.reduce(multiplyMatrices)
}

function worldMatrix(layers: Layer[], layer: Layer, frame: number, depth = 0): Matrix {
  expect(depth).toBeLessThan(layers.length)
  const own = layerMatrix(layer, frame)
  if (layer.parent === undefined) return own
  const parent = layers.find((candidate) => candidate.ind === layer.parent)
  expect(parent).toBeDefined()
  return multiplyMatrices(worldMatrix(layers, parent!, frame, depth + 1), own)
}

/** What the editor draws: `P · partMatrix · N` at `timeMs`. */
function expectedMatrix(project: Project, nodeId: string, timeMs: number): Matrix {
  const overrides = sampleProject(project, timeMs).get(nodeId) ?? {}
  const node = project.nodes[nodeId]
  const transform: Transform = { ...node.transform }
  for (const key of ['x', 'y', 'rotation', 'scaleX', 'scaleY'] as const) {
    const value = overrides[key]
    if (typeof value === 'number') transform[key] = value
  }
  const part = partMatrices(project, timeMs).get(nodeId) ?? IDENTITY
  return multiplyMatrices(
    multiplyMatrices(getNodeParentWorldMatrix(project, nodeId), part),
    matrixForTransform(transform),
  )
}

const CORNERS = [
  { x: 0, y: 0 },
  { x: 40, y: 0 },
  { x: 40, y: 20 },
  { x: 0, y: 20 },
]

/** The largest distance between where the export and the editor put the part's corners. */
function partError(project: Project, layers: Layer[], nodeId: string, timeMs: number): number {
  const layer = layers.find((candidate) => candidate.ty === 4 && candidate.smId === nodeId)
  expect(layer).toBeDefined()
  const exported = worldMatrix(layers, layer!, (timeMs * project.fps) / 1000)
  const expected = expectedMatrix(project, nodeId, timeMs)
  return Math.max(
    ...CORNERS.map((corner) => {
      const a = applyMatrix(exported, corner)
      const b = applyMatrix(expected, corner)
      return Math.hypot(a.x - b.x, a.y - b.y)
    }),
  )
}

function exportedLayers(project: Project): Layer[] {
  const result = exportLottie(project)
  expect(result.warnings).toEqual([])
  const layers = result.lottie.layers as Layer[]
  const inds = layers.map((layer) => layer.ind)
  expect(new Set(inds).size).toBe(inds.length)
  for (const layer of layers) {
    if (layer.parent !== undefined) expect(inds).toContain(layer.parent)
  }
  return layers
}

function drawnOrder(layers: Layer[]): unknown[] {
  return layers.filter((layer) => layer.ty === 4).map((layer) => layer.smId)
}

/**
 * Parts pivot at their origin here: the exporter writes a node's anchor as Lottie's anchor
 * and its x/y as the position, which players read as where the anchor lands.
 */
const ORIGIN = { anchorX: 0, anchorY: 0 }

const TIMES = [0, 100, 250, 400, 500, 610, 733, 900, 1000]

function fkProject(): Project {
  const upperRotation = boneTrack('upper', 'rotation', [
    [0, 0],
    [500, 45],
    [1000, -30],
  ])
  upperRotation.keyframes[0].easing = { kind: 'bezier', p1: { x: 0.3, y: 0 }, p2: { x: 0.2, y: 1 } }
  upperRotation.keyframes[1].easing = { kind: 'preset', name: 'easeInOutCubic' }
  const lowerRotation = boneTrack('lower', 'rotation', [
    [0, 10],
    [1000, 100],
  ])
  lowerRotation.keyframes[0].easing = { kind: 'preset', name: 'easeOutQuad' }
  const armRotation: AnimTrack = {
    id: 'arm-rotation',
    nodeId: 'arm',
    property: 'rotation',
    keyframes: [
      keyframe('a0', 0, 0, { kind: 'linear' }),
      keyframe('a1', 1000, 20, { kind: 'linear' }),
    ],
  }
  return makeProject({
    bones: [bone('upper', null, 100, 100, 0, 60), bone('lower', 'upper', 60, 0, 10, 50)],
    nodes: [
      rect('arm', { x: 100, y: 90, ...ORIGIN }, 'upper'),
      rect('spacer', { x: 0, y: 0, ...ORIGIN }),
      rect('hand', { x: 160, y: 90, ...ORIGIN }, 'lower'),
    ],
    tracks: [
      upperRotation,
      boneTrack('upper', 'x', [
        [0, 100],
        [1000, 140],
      ]),
      boneTrack('upper', 'y', [
        [0, 100],
        [1000, 80],
      ]),
      lowerRotation,
      armRotation,
    ],
  })
}

function ikProject(): Project {
  const target = boneTrack('foot', 'x', [
    [0, 40],
    [1000, 160],
  ])
  target.keyframes[0].easing = { kind: 'preset', name: 'easeInOutCubic' }
  return makeProject({
    bones: [
      bone('hip', null, 100, 100, 0, 0),
      bone('thigh', 'hip', 0, 0, 90, 50),
      bone('shin', 'thigh', 50, 0, 0, 50),
      bone('foot', null, 40, 170),
    ],
    nodes: [
      rect('thigh-part', { x: 95, y: 100, ...ORIGIN }, 'thigh'),
      rect('shin-part', { x: 95, y: 150, ...ORIGIN }, 'shin'),
    ],
    tracks: [
      target,
      boneTrack('hip', 'rotation', [
        [0, 0],
        [1000, 20],
      ]),
    ],
    ik: [{ id: 'leg', name: 'leg', boneIds: ['thigh', 'shin'], targetId: 'foot', bend: 1 }],
  })
}

function groupProject(): Project {
  const spin = boneTrack('spine', 'rotation', [
    [0, 0],
    [1000, 60],
  ])
  spin.keyframes[0].easing = { kind: 'bezier', p1: { x: 0.4, y: 0.2 }, p2: { x: 0.6, y: 0.9 } }
  return makeProject({
    bones: [bone('spine', null, 200, 200, 0, 40)],
    nodes: [
      rect('back', { x: 0, y: 0, ...ORIGIN }),
      group('body', ['torso', 'belt'], { x: 20, y: 10, rotation: 15, scaleX: 1.5, scaleY: 1.5 }),
      rect('torso', { x: 120, y: 120, ...ORIGIN }, 'spine'),
      rect('belt', { x: 0, y: 30, ...ORIGIN }),
    ],
    rootIds: ['back', 'body'],
    tracks: [spin],
  })
}

describe('Lottie export with bones', () => {
  it("Lottie export parents part layers to bone null layers and matches the sampler's matrices", () => {
    // A two-bone FK chain with eased keys; the arm also has its own rotation track.
    const fk = fkProject()
    const fkLayers = exportedLayers(fk)
    expect(drawnOrder(fkLayers)).toEqual(['hand', 'spacer', 'arm'])
    const boneLayer = (name: string) =>
      fkLayers.find(
        (layer) => layer.ty === 3 && layer.mn === 'gladoffice:bone' && layer.nm === name,
      )!
    expect(boneLayer('upper').parent).toBeUndefined()
    expect(boneLayer('lower').parent).toBe(boneLayer('upper').ind)
    const arm = fkLayers.find((layer) => layer.smId === 'arm')!
    const bind = fkLayers.find((layer) => layer.ind === arm.parent)!
    expect(bind).toMatchObject({ ty: 3, parent: boneLayer('upper').ind })
    // The part's own transform and tracks are written as without bones.
    const { bones: _bones, ...withoutBones } = fk
    const plain = exportLottie({
      ...withoutBones,
      tracks: fk.tracks.filter((track) => track.boneId === undefined),
    }).lottie.layers as Layer[]
    expect(arm.ks).toEqual(plain.find((layer) => layer.smId === 'arm')!.ks)
    for (const time of TIMES) {
      for (const id of ['arm', 'hand', 'spacer']) {
        expect(partError(fk, fkLayers, id, time)).toBeLessThan(1e-3)
      }
    }

    // An IK-driven limb, baked: exact where both bones keep a sample, within the thinning
    // tolerance at every frame.
    const ik = ikProject()
    const ikLayers = exportedLayers(ik)
    const options = { fps: ik.fps, durationMs: ik.duration }
    const kept = ['thigh', 'shin'].map((id) => {
      const animation = boneAnimation(ik, id, options)
      expect(animation.kind).toBe('baked')
      return new Set(
        animation.kind === 'baked' ? animation.samples.map((sample) => sample.timeMs) : [],
      )
    })
    const exact = [...kept[0]].filter((time) => kept[1].has(time))
    expect(exact.length).toBeGreaterThanOrEqual(2)
    for (const time of exact) {
      for (const id of ['thigh-part', 'shin-part']) {
        expect(partError(ik, ikLayers, id, time)).toBeLessThan(1e-3)
      }
    }
    for (let frame = 0; frame <= 30; frame += 1) {
      for (const id of ['thigh-part', 'shin-part']) {
        expect(partError(ik, ikLayers, id, (frame * 1000) / 30)).toBeLessThan(0.2)
      }
    }

    // A part inside a transformed group, between an outside layer and a sibling.
    const grouped = groupProject()
    const groupLayers = exportedLayers(grouped)
    expect(drawnOrder(groupLayers)).toEqual(['belt', 'torso', 'back'])
    for (const time of TIMES) {
      for (const id of ['torso', 'belt', 'back']) {
        expect(partError(grouped, groupLayers, id, time)).toBeLessThan(1e-3)
      }
    }
  })

  it('a project without bones exports the same JSON as before', () => {
    const imported = importSvg(fixture).project
    const plain = plainProject()
    const hashes = [imported, plain].map((project) => canonicalHash(exportLottie(project).lottie))
    // Hashes of the output before bones were exported.
    expect(hashes).toEqual([
      'c7851330a745296fc573825155e2bffc8a8e72080db669b2c8f938b55eee570f',
      'c700545ef44f269aebde1fad5cb84fba10e68d4c5983d1973545bcf5c5bdd105',
    ])
    // Empty bone fields change nothing either.
    const empty: Project = { ...plain, bones: {}, boneOrder: [], ik: [] }
    expect(canonicalHash(exportLottie(empty).lottie)).toBe(hashes[1])
  })
})
