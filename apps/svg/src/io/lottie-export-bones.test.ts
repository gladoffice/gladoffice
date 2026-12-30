// SPDX-License-Identifier: Apache-2.0
import { NO_BACKGROUND } from '../model/background'
import { describe, expect, it } from 'vitest'
import { boneAnimation } from '../bones/bake'
import { partMatrices } from '../bones/pose'
import { bone, boneTrack, group, makeProject, rect, stretchedArm } from '../bones/testing'
import { sampleProject } from '../engine/sample'
import { applyMatrix, findParentId, matrixForTransform, multiplyMatrices } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import { createEllipse, createGroup, createPath, createRect } from '../model/factories'
import type { AnimTrack, Easing, Project, Transform } from '../model/types'
import fixture from './__fixtures__/inkscape-sample.svg?raw'
import { type Drawn, type Layer, playerNode } from './export-testing'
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
    schema: 1,
    id: 'plain',
    name: 'Plain',
    width: 640,
    height: 360,
    background: NO_BACKGROUND,
    fps: 24,
    duration: 2500,
    nodes: Object.fromEntries([card, dot, curve, inner, outer].map((node) => [node.id, node])),
    rootIds: ['card', 'outer'],
    tracks,
  }
}

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

function sampledNode(project: Project, nodeId: string, timeMs: number) {
  const overrides = sampleProject(project, timeMs).get(nodeId) ?? {}
  const node = project.nodes[nodeId]
  const transform: Transform = { ...node.transform }
  for (const key of ['x', 'y', 'rotation', 'scaleX', 'scaleY'] as const) {
    const value = overrides[key]
    if (typeof value === 'number') transform[key] = value
  }
  const opacity = typeof overrides.opacity === 'number' ? overrides.opacity : node.opacity
  return { matrix: matrixForTransform(transform), opacity }
}

/** What the editor draws at `timeMs`: `P · partMatrix · N`, opacity down the groups. */
function editorNode(project: Project, nodeId: string, timeMs: number): Drawn {
  const own = sampledNode(project, nodeId, timeMs)
  let parentMatrix = IDENTITY
  let opacity = own.opacity
  for (let id = findParentId(project, nodeId); id; id = findParentId(project, id)) {
    const parent = sampledNode(project, id, timeMs)
    parentMatrix = multiplyMatrices(parent.matrix, parentMatrix)
    opacity *= parent.opacity
  }
  const part = partMatrices(project, timeMs).get(nodeId) ?? IDENTITY
  return {
    matrix: multiplyMatrices(multiplyMatrices(parentMatrix, part), own.matrix),
    opacity,
  }
}

const CORNERS = [
  { x: 0, y: 0 },
  { x: 40, y: 0 },
  { x: 40, y: 20 },
  { x: 0, y: 20 },
]

/** The largest distance between where the export and the editor put the node's corners. */
function partError(project: Project, layers: Layer[], nodeId: string, timeMs: number): number {
  const exported = playerNode(layers, nodeId, (timeMs * project.fps) / 1000).matrix
  const expected = editorNode(project, nodeId, timeMs).matrix
  return Math.max(
    ...CORNERS.map((corner) => {
      const a = applyMatrix(exported, corner)
      const b = applyMatrix(expected, corner)
      return Math.hypot(a.x - b.x, a.y - b.y)
    }),
  )
}

function opacityError(project: Project, layers: Layer[], nodeId: string, timeMs: number): number {
  const exported = playerNode(layers, nodeId, (timeMs * project.fps) / 1000).opacity
  return Math.abs(exported - editorNode(project, nodeId, timeMs).opacity)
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
      rect('arm', { x: 100, y: 90 }, 'upper'),
      rect('spacer', { x: 0, y: 0 }),
      rect('hand', { x: 160, y: 90 }, 'lower'),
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

it('Lottie stretches a part on a layer of its own below the bone', () => {
  const project = stretchedArm()
  const layers = exportedLayers(project)
  for (const id of ['sleeve', 'cuff', 'glove'])
    for (let frame = 0; frame <= 30; frame += 1)
      expect(partError(project, layers, id, (frame * 1000) / 30), `${id} ${frame}`).toBeLessThan(
        0.2,
      )
})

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
      rect('thigh-part', { x: 95, y: 100 }, 'thigh'),
      rect('shin-part', { x: 95, y: 150 }, 'shin'),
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
      rect('back', { x: 0, y: 0 }),
      {
        ...group('body', ['torso', 'belt'], {
          x: 20,
          y: 10,
          rotation: 15,
          scaleX: 1.5,
          scaleY: 1.5,
          anchorX: 30,
          anchorY: 15,
        }),
        opacity: 0.6,
      },
      { ...rect('torso', { x: 120, y: 120 }, 'spine'), opacity: 0.5 },
      rect('belt', { x: 0, y: 30 }),
    ],
    rootIds: ['back', 'body'],
    tracks: [spin],
  })
}

function opacityTrack(nodeId: string, values: Array<[number, number]>, easing: Easing): AnimTrack {
  return {
    id: `${nodeId}-opacity`,
    nodeId,
    property: 'opacity',
    keyframes: values.map(([time, value], index) =>
      keyframe(`${nodeId}${index}`, time, value, easing),
    ),
  }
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

  it('a jump (two keys at one time) in a bone or layer position plays as the sampler draws it', () => {
    // found by the long random sessions (seed 221): the key before a jump was lost
    const jump = (id: string, keys: [number, number][]) => boneTrack(id, 'y', keys)
    const project = makeProject({
      bones: [bone('arm', null, 100, 100, 0, 50)],
      nodes: [rect('part', { x: 90, y: 90 }, 'arm'), rect('box', { x: 10, y: 10 })],
      tracks: [
        // a jump inside the span and one at its end
        jump('arm', [
          [0, 100],
          [400, 120],
          [400, 160],
          [1000, 170],
          [1000, 130],
        ]),
        {
          id: 'box-x',
          nodeId: 'box',
          property: 'x',
          keyframes: [
            keyframe('b0', 0, 10, { kind: 'linear' }),
            keyframe('b1', 550, 60, { kind: 'linear' }),
            keyframe('b2', 550, 20, { kind: 'linear' }),
            keyframe('b3', 1000, 40, { kind: 'linear' }),
          ],
        },
      ],
    })
    const layers = exportedLayers(project)
    // every frame of the 24 fps project (the jumps fall between frames)
    for (let frame = 0; frame <= 60; frame += 1) {
      const time = (frame * 1000) / 24
      for (const id of ['part', 'box'])
        expect(partError(project, layers, id, time), `${id} at ${time}`).toBeLessThan(1e-3)
    }
  })

  it('a jump on a frame shows the value arriving before it on that frame (review 2026-12-03)', () => {
    for (const fps of [24, 30]) {
      const project = {
        ...makeProject({
          bones: [bone('arm', null, 100, 100, 0, 50)],
          nodes: [rect('part', { x: 90, y: 90 }, 'arm'), rect('box', { x: 10, y: 10 })],
          tracks: [
            boneTrack('arm', 'y', [
              [0, 100],
              [500, 120],
              [500, 160],
              [1000, 170],
            ]),
            {
              id: 'box-x',
              nodeId: 'box',
              property: 'x',
              keyframes: [
                keyframe('b0', 0, 0, { kind: 'linear' }),
                keyframe('b1', 500, 10, { kind: 'linear' }),
                keyframe('b2', 500, 100, { kind: 'linear' }),
                keyframe('b3', 1000, 100, { kind: 'linear' }),
              ],
            },
          ],
        }),
        fps,
      }
      const layers = exportedLayers(project)
      // 500 ms is frame 12 at 24 fps and frame 15 at 30 fps
      for (let frame = 0; frame <= fps; frame += 1) {
        const time = (frame * 1000) / fps
        for (const id of ['part', 'box'])
          expect(partError(project, layers, id, time), `${id} at ${time}`).toBeLessThan(1e-3)
      }
    }
  })

  it('a jump at the end of one axis and keys a hair apart keep their order and values (review 2026-12-04)', () => {
    const linear = { kind: 'linear' } as const
    const track = (property: 'x' | 'y', keys: [number, number][]): AnimTrack => ({
      id: `box-${property}`,
      nodeId: 'box',
      property,
      keyframes: keys.map(([time, value], index) =>
        keyframe(`${property}${index}`, time, value, linear),
      ),
    })
    const cases: AnimTrack[][] = [
      // x jumps at its last key (frame 15 at 30 fps) while y goes on to 1000 ms
      [
        track('x', [
          [0, 0],
          [500, 10],
          [500, 100],
        ]),
        track('y', [
          [0, 0],
          [1000, 50],
        ]),
      ],
      // a jump a hair before the next key
      [
        track('x', [
          [0, 0],
          [499.99999, 10],
          [499.99999, 20],
          [500, 30],
          [1000, 40],
        ]),
      ],
    ]
    for (const tracks of cases) {
      const project = {
        ...makeProject({
          bones: [bone('arm', null, 0, 0, 0, 10)],
          nodes: [rect('box', {})],
          tracks,
        }),
        fps: 30,
      }
      const layers = exportedLayers(project)
      // every keyframe list in the file is in time order
      const visit = (value: unknown): void => {
        if (Array.isArray(value)) {
          const times = value.flatMap((item) =>
            item && typeof item === 'object' && typeof (item as { t?: unknown }).t === 'number'
              ? [(item as { t: number }).t]
              : [],
          )
          expect(times, JSON.stringify(times)).toEqual([...times].sort((a, b) => a - b))
          value.forEach(visit)
        } else if (value && typeof value === 'object') Object.values(value).forEach(visit)
      }
      visit(layers)
      for (let frame = 0; frame <= 30; frame += 1) {
        const time = (frame * 1000) / 30
        expect(partError(project, layers, 'box', time), `box at ${time}`).toBeLessThan(1e-3)
      }
    }
  })

  it('a split position writes a one-key axis as a static value and an axis keyed at one time as a jump (review 2026-12-05)', () => {
    const linear = { kind: 'linear' } as const
    const track = (property: 'x' | 'y', keys: [number, number][]): AnimTrack => ({
      id: `box-${property}`,
      nodeId: 'box',
      property,
      keyframes: keys.map(([time, value], index) =>
        keyframe(`${property}${index}`, time, value, linear),
      ),
    })
    const cases: AnimTrack[][] = [
      // x jumps, y has one key: lottie-web cannot play a one-key animated property
      [
        track('x', [
          [0, 0],
          [500, 10],
          [500, 100],
          [1000, 100],
        ]),
        track('y', [[300, 42]]),
      ],
      // every key of x at 500 ms (frame 15), y going on to 1000 ms: the sampler shows 10 at
      // 500 ms and 100 after it
      [
        track('x', [
          [500, 10],
          [500, 100],
        ]),
        track('y', [
          [0, 0],
          [1000, 50],
        ]),
      ],
      // review 2026-12-06: a jump a hair before frame 1 (33.3333… ms) shows its later value
      // on frame 1, where the sampler shows it
      [
        track('x', [
          [33.333333, 0],
          [33.333333, 100],
        ]),
        track('y', [
          [0, 0],
          [1000, 50],
        ]),
      ],
      [
        track('x', [
          [0, 0],
          [33.333333, 0],
          [33.333333, 100],
          [1000, 100],
        ]),
      ],
    ]
    for (const tracks of cases) {
      const project = {
        ...makeProject({
          bones: [bone('arm', null, 0, 0, 0, 10)],
          nodes: [rect('box', {})],
          tracks,
        }),
        fps: 30,
      }
      const layers = exportedLayers(project)
      for (let frame = 0; frame <= 30; frame += 1) {
        const time = (frame * 1000) / 30
        expect(partError(project, layers, 'box', time), `box at ${time}`).toBeLessThan(1e-3)
      }
    }
    const position = (
      exportedLayers({
        ...makeProject({ bones: [], nodes: [rect('box', {})], tracks: cases[0]! }),
        fps: 30,
      }).find((layer) => layer.smId === 'box')!.ks as { p: { y: unknown } }
    ).p
    // static, a number (its value, plus the anchor offset, is checked frame by frame above)
    expect(position.y).toEqual({ a: 0, k: expect.any(Number) })
  })

  it('a project without bones exports no bone layers and no extra nulls', () => {
    for (const project of [importSvg(fixture).project, plainProject()]) {
      const layers = exportLottie(project).lottie.layers as Layer[]
      expect(layers.every((layer) => layer.ty === 4 && layer.parent === undefined)).toBe(true)
      const drawn = layers.map((layer) => layer.smId)
      expect(drawn.length).toBeGreaterThan(0)
      expect(drawn).toEqual([...project.rootIds].reverse().filter((id) => drawn.includes(id)))
      // Empty bone fields change nothing.
      const empty: Project = { ...project, bones: {}, boneOrder: [], ik: [] }
      expect(exportLottie(empty).lottie).toEqual(exportLottie(project).lottie)
    }
  })

  it('a split group passes its opacity down to its child layers', () => {
    const fade: Easing = { kind: 'preset', name: 'easeInOutQuad' }
    const statics = groupProject()
    const groupFade = opacityTrack(
      'body',
      [
        [0, 1],
        [1000, 0.2],
      ],
      fade,
    )
    const beltFade = opacityTrack(
      'belt',
      [
        [0, 0.3],
        [600, 0.9],
      ],
      { kind: 'linear' },
    )
    const cases: Array<[string, AnimTrack[]]> = [
      ['static', []],
      ['group animated', [groupFade]],
      ['child animated', [beltFade]],
      ['both animated', [groupFade, beltFade]],
    ]
    for (const [, tracks] of cases) {
      const project = { ...statics, tracks: [...statics.tracks, ...tracks] }
      const layers = exportedLayers(project)
      for (let frame = 0; frame <= 30; frame += 1) {
        for (const id of ['torso', 'belt', 'back']) {
          expect(opacityError(project, layers, id, (frame * 1000) / 30)).toBeLessThan(1e-3)
        }
      }
    }
  })
})

/** A frame time in ms of a 24 fps project, where a player evaluates the export. */
const frameTimes = (project: Project) =>
  Array.from(
    { length: (project.duration * project.fps) / 1000 + 1 },
    (_, frame) => (frame * 1000) / project.fps,
  )

describe('Lottie export in players', () => {
  it('Lottie export places every node where the editor draws it', () => {
    const plain = plainProject()
    const ease: Easing = { kind: 'preset', name: 'easeOutCubic' }
    const centred = createRect({
      id: 'centred',
      name: 'Centred',
      width: 40,
      height: 20,
      transform: { x: 200, y: 100, rotation: 25, scaleX: 1.5, scaleY: 0.5 },
    })
    const skewed = createRect({
      id: 'skewed',
      name: 'Skewed',
      width: 40,
      height: 20,
      transform: { x: 50, y: 60, rotation: 30, scaleX: 2, scaleY: 0.5, skewX: 20 },
    })
    const leaf = createRect({
      id: 'leaf',
      name: 'Leaf',
      width: 40,
      height: 20,
      opacity: 0.5,
      transform: { x: 5, y: 6, rotation: -20, scaleX: 0.8, scaleY: 1.3, skewX: -12 },
    })
    const spot = createEllipse({ id: 'spot', name: 'Spot', rx: 6, ry: 4, transform: { x: 9 } })
    const inner = createGroup({
      id: 'branch',
      name: 'Branch',
      children: ['leaf', 'spot'],
      opacity: 0.8,
      transform: {
        x: 30,
        y: -10,
        rotation: 40,
        scaleX: 1.2,
        scaleY: 0.7,
        anchorX: 12,
        anchorY: 8,
        skewX: 10,
      },
    })
    const outer = createGroup({
      id: 'tree',
      name: 'Tree',
      children: ['branch'],
      transform: {
        x: 300,
        y: 200,
        rotation: -35,
        scaleX: 0.9,
        scaleY: 1.6,
        anchorX: -20,
        anchorY: 30,
      },
    })
    const moving = createRect({
      id: 'moving',
      name: 'Moving',
      width: 40,
      height: 20,
      transform: { x: 10, y: 20, rotation: 0, scaleX: 1, scaleY: 1, skewX: 15 },
    })
    const tracks: AnimTrack[] = [
      ...plain.tracks,
      ...(
        [
          [
            'x',
            [
              [0, 10],
              [500, 200],
              [1500, 120],
            ],
          ],
          [
            'y',
            [
              [0, 20],
              [500, 80],
              [1500, 300],
            ],
          ],
          [
            'rotation',
            [
              [0, 0],
              [700, 120],
              [2000, -45],
            ],
          ],
          [
            'scaleX',
            [
              [250, 1],
              [1250, 2.5],
            ],
          ],
          [
            'scaleY',
            [
              [250, 1],
              [1250, 0.4],
            ],
          ],
        ] as Array<[AnimTrack['property'], Array<[number, number]>]>
      ).map(([property, values]) => ({
        id: `moving-${property}`,
        nodeId: 'moving',
        property,
        keyframes: values.map(([time, value], index) =>
          keyframe(`${property}${index}`, time, value, index === 0 ? ease : { kind: 'linear' }),
        ),
      })),
      {
        id: 'tree-rotation',
        nodeId: 'tree',
        property: 'rotation',
        keyframes: [
          keyframe('t0', 0, -35, { kind: 'bezier', p1: { x: 0.3, y: 0 }, p2: { x: 0.2, y: 1 } }),
          keyframe('t1', 2000, 50, { kind: 'linear' }),
        ],
      },
      opacityTrack(
        'branch',
        [
          [0, 0.8],
          [2000, 0.1],
        ],
        ease,
      ),
    ]
    const project: Project = {
      ...plain,
      nodes: {
        ...plain.nodes,
        ...Object.fromEntries(
          [centred, skewed, leaf, spot, inner, outer, moving].map((node) => [node.id, node]),
        ),
      },
      rootIds: [...plain.rootIds, 'centred', 'skewed', 'tree', 'moving'],
      tracks,
    }
    const layers = exportedLayers(project)
    const ids = [
      'card',
      'dot',
      'curve',
      'inner',
      'outer',
      'centred',
      'skewed',
      'leaf',
      'spot',
      'branch',
      'tree',
      'moving',
    ]
    for (const time of frameTimes(project)) {
      for (const id of ids) {
        expect(partError(project, layers, id, time)).toBeLessThan(1e-3)
        expect(opacityError(project, layers, id, time)).toBeLessThan(1e-6)
      }
    }
  })
})
