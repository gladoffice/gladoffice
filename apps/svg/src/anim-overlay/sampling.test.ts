// SPDX-License-Identifier: Apache-2.0
// The onion skin's times and ghosts and the motion paths (docs/spec/svg-bones.md, Onion skin
// and motion paths).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { expectBudget } from '../../../../tools/testing/perf-gate.mjs'
import { cachedPoseAt, poseAt } from '../bones/pose'
import {
  bone,
  boneTrack,
  expectPoint,
  group,
  makeProject,
  rect,
  rotateAbout,
} from '../bones/testing'
import { displayProjectAt } from '../engine/apply'
import { readSvgFile } from '../io/svg-file'
import { createPolygon } from '../model/factories'
import type { AnimatableProperty, AnimTrack, Keyframe, NodeId, Project } from '../model/types'
import { DEFAULT_ONION } from '../store/editor.svelte'
import {
  ghostProjectAt,
  MAX_PATH_SAMPLES,
  motionPaths,
  pathSampleTimes,
  releaseOverlaySamples,
} from './sampling'
import { clampOnionSetting, ghostOpacity, onionTimes } from './times'

const frame = 1000 / 30
const doc = (loop: boolean) => ({ fps: 30, duration: 1000, loop })

function nodeTrack(
  nodeId: NodeId,
  property: AnimatableProperty,
  keys: [number, number][],
): AnimTrack {
  return {
    id: `${nodeId}-${property}`,
    nodeId,
    property,
    keyframes: keys.map(([time, value], index) => ({
      id: `${nodeId}-${property}-${index}`,
      time,
      value,
      easing: { kind: 'linear' },
    })),
  }
}

const colourKey = (time: number): Keyframe => ({
  id: `paint-${time}`,
  time,
  value: '#ff0000',
  easing: { kind: 'linear' },
})

describe('onion skin times', () => {
  it("onion ghost times step from the playhead's frame, wrap when the document loops and skip the playhead", () => {
    // the playhead between frames snaps to its frame: 15
    const times = onionTimes(15.2 * frame, DEFAULT_ONION, doc(false))
    expect(times.map(({ side, index }) => `${side}${index}`)).toEqual([
      'before1',
      'before2',
      'after1',
      'after2',
    ])
    expect(times.map(({ time }) => Math.round(time / frame))).toEqual([13, 11, 17, 19])

    // playing once: nothing before the start
    const atStart = onionTimes(0, DEFAULT_ONION, doc(false))
    expect(atStart.map(({ side }) => side)).toEqual(['after', 'after'])
    // looping: the last frame is the first, so frame 0 looks back to 28 and 26
    const looped = onionTimes(0, DEFAULT_ONION, doc(true))
    expect(
      looped.filter(({ side }) => side === 'before').map(({ time }) => Math.round(time / frame)),
    ).toEqual([28, 26])
    // looping: the end is the start, as playback wraps it (10 fps, 800 ms, two frames on)
    const seam = onionTimes(800, { before: 0, after: 1, step: 2 }, { ...doc(true), fps: 10 })
    expect(seam.map(({ time }) => time)).toEqual([0])
    // a step that lands on the playhead's own frame is left out (30 frames, step 30)
    expect(onionTimes(0, { before: 1, after: 1, step: 30 }, doc(true))).toEqual([])
    // an empty animation has no ghosts
    expect(onionTimes(0, DEFAULT_ONION, { fps: 30, duration: 0 })).toEqual([])
  })

  it('clamps the settings to whole numbers within their limits', () => {
    expect(clampOnionSetting('before', 12)).toBe(10)
    expect(clampOnionSetting('after', -1)).toBe(0)
    expect(clampOnionSetting('step', 0)).toBe(1)
    expect(clampOnionSetting('step', 2.6)).toBe(3)
    expect(clampOnionSetting('step', Number.NaN)).toBe(1)
  })

  it('onion ghosts fade with distance and take the before and after token colours', () => {
    expect(ghostOpacity(1, 2)).toBe(0.5)
    expect(ghostOpacity(2, 2)).toBe(0.25)
    expect(ghostOpacity(1, 1)).toBe(0.5)
    expect(ghostOpacity(3, 3)).toBeCloseTo(0.5 / 3)
    // the colours are theme tokens with a value in each theme, never raw colours in the component
    const here = (name: string) => readFileSync(join(import.meta.dirname, name), 'utf8')
    const skin = here('OnionSkin.svelte')
    expect(skin).toContain('flood-color: var(--svg-onion-before)')
    expect(skin).toContain('flood-color: var(--svg-onion-after)')
    expect(here('MotionPaths.svelte')).toContain('stroke: var(--svg-motion-path)')
    const theme = here('../styles/theme.css')
    const [light, dark] = theme.split(".gladoffice-svg[data-theme='dark']")
    for (const token of ['--svg-onion-before', '--svg-onion-after', '--svg-motion-path']) {
      expect(light).toMatch(new RegExp(`${token}: #[0-9a-f]{6};`))
      expect(dark).toMatch(new RegExp(`${token}: #[0-9a-f]{6};`))
    }
  })
})

const arm = () =>
  makeProject({
    bones: [bone('arm', null, 100, 100, 0, 50)],
    nodes: [rect('part', { x: 100, y: 90 }, 'arm')],
    tracks: [
      boneTrack('arm', 'rotation', [
        [0, 0],
        [500, 90],
        [1000, 180],
      ]),
    ],
  })

describe('ghost documents', () => {
  it('ghost documents are cached per document version and frame', () => {
    const project = arm()
    const ghost = ghostProjectAt(project, 500)
    expect(ghost).toEqual(displayProjectAt(project, 500))
    expect(ghostProjectAt(project, 500)).toBe(ghost)
    // a new version samples again
    const edited = { ...project }
    expect(ghostProjectAt(edited, 500)).not.toBe(ghost)
  })

  it("a frame's pose is solved once per document version", () => {
    const project = arm()
    const pose = cachedPoseAt(project, 250)
    expect(pose).toEqual(poseAt(project, 250))
    expect(cachedPoseAt(project, 250)).toBe(pose)
    expect(cachedPoseAt({ ...project }, 250)).not.toBe(pose)
  })
})

describe('motion paths', () => {
  it('a motion path samples a bone tip every frame with dots at the keys that move it', () => {
    const project = arm()
    const [path] = motionPaths(project, { boneId: 'arm', nodeIds: [] })
    expect(path.key).toBe('bone:arm')
    expect(path.points).toHaveLength(31)
    expectPoint(path.points[0], { x: 150, y: 100 })
    expectPoint(path.points.at(-1)!, { x: 50, y: 100 })
    expect(path.keys).toHaveLength(3)
    expectPoint(path.keys[1], { x: 100, y: 150 })
    // cached per version and selection
    expect(motionPaths(project, { boneId: 'arm', nodeIds: [] })[0]).toBe(path)
  })

  it('a bone in an IK chain takes the keys of its target', () => {
    const project = makeProject({
      bones: [bone('arm', null, 0, 0, 0, 50), bone('target', null, 50, 0)],
      ik: [{ id: 'ik', name: 'ik', boneIds: ['arm'], targetId: 'target', bend: 1 }],
      tracks: [
        boneTrack('target', 'y', [
          [0, 0],
          [400, 50],
          [1000, 0],
        ]),
      ],
    })
    const [path] = motionPaths(project, { boneId: 'arm', nodeIds: [] })
    expect(path.keys).toHaveLength(3)
  })

  it('a motion path follows a layer carried by its bone and caps its samples', () => {
    const project = arm()
    const [path] = motionPaths(project, { boneId: null, nodeIds: ['part'] })
    expect(path.key).toBe('node:part')
    // the part's centre (120, 100) turns with the arm about (100, 100)
    expectPoint(path.points[0], { x: 120, y: 100 })
    expectPoint(path.keys[1], { x: 100, y: 120 })
    // a still layer has no path
    const still = makeProject({ bones: [], nodes: [rect('still', { x: 0, y: 0 })] })
    expect(motionPaths(still, { boneId: null, nodeIds: ['still'] })).toEqual([])
    // a long animation takes a whole-frame stride
    const times = pathSampleTimes(60_000, 60)
    expect(times.length).toBeLessThanOrEqual(MAX_PATH_SAMPLES)
    expect(times.at(-1)).toBe(60_000)
    expect(Number.isInteger(times[1] / (1000 / 60))).toBe(true)
    // never past the cap, and a clip shorter than a frame keeps both ends
    expect(pathSampleTimes(119_900, 10).length).toBeLessThanOrEqual(MAX_PATH_SAMPLES)
    expect(pathSampleTimes(599 * 100, 10)).toHaveLength(MAX_PATH_SAMPLES)
    expect(pathSampleTimes(10, 30)).toEqual([0, 10])
  })

  it('a motion path passes through every key of its tracks, even between coarse samples', () => {
    // 20 s at 30 fps samples every second frame; a key on frame 1 still draws
    const project = {
      ...makeProject({ bones: [], nodes: [rect('box', { x: 0, y: 0 })] }),
      duration: 20_000,
      tracks: [
        nodeTrack('box', 'x', [
          [0, 0],
          [frame, 100],
          [2 * frame, 0],
        ]),
      ],
    }
    const [path] = motionPaths(project, { boneId: null, nodeIds: ['box'] })
    expect(path?.keys).toHaveLength(3)
    expect(path.points.some((point) => Math.abs(point.x - 120) < 1e-6)).toBe(true)
  })

  it('a motion path marks only the keys that move it, within the animation', () => {
    const moving = nodeTrack('box', 'x', [
      [0, 0],
      [1000, 100],
    ])
    const paint = { ...nodeTrack('box', 'fillColor', []), keyframes: [colourKey(500)] }
    const project = {
      ...makeProject({ bones: [], nodes: [rect('box', { x: 0, y: 0 })] }),
      tracks: [moving, paint],
    }
    expect(motionPaths(project, { boneId: null, nodeIds: ['box'] })[0].keys).toHaveLength(2)
    // shortened to half: the key at 1 s lies past the end and has no dot
    const short = { ...project, duration: 500 }
    expect(motionPaths(short, { boneId: null, nodeIds: ['box'] })[0].keys).toHaveLength(1)
  })

  it("a group's path follows the centre of its own box, turned with it", () => {
    const triangle = createPolygon({
      id: 'tri',
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 0, y: 100 },
      ],
    })
    const project = {
      ...makeProject({ bones: [], nodes: [group('g', ['tri'], { rotation: 45 }), triangle] }),
      tracks: [
        nodeTrack('g', 'y', [
          [0, 0],
          [1000, 10],
        ]),
      ],
    }
    const [path] = motionPaths(project, { boneId: null, nodeIds: ['g'] })
    // the box centre (50, 50) turned 45° about the origin
    expectPoint(path.points[0], rotateAbout({ x: 50, y: 50 }, { x: 0, y: 0 }, 45))
  })

  it('selections that join to the same text keep their own paths', () => {
    const project = {
      ...makeProject({
        bones: [],
        nodes: [rect('a', { x: 0, y: 0 }), rect('b', { x: 0, y: 0 }), rect('a,b', { x: 0, y: 0 })],
      }),
      tracks: [
        nodeTrack('a', 'x', [
          [0, 0],
          [1000, 100],
        ]),
      ],
    }
    expect(motionPaths(project, { boneId: null, nodeIds: ['a', 'b'] })).toHaveLength(1)
    expect(motionPaths(project, { boneId: null, nodeIds: ['a,b'] })).toEqual([])
  })
})

describe('memory', () => {
  it('the overlays keep the samples of the latest document version only, and let them go', () => {
    const first = arm()
    const ghost = ghostProjectAt(first, 500)
    const pose = cachedPoseAt(first, 500)
    const [path] = motionPaths(first, { boneId: 'arm', nodeIds: [] })
    // an edit: the undo history keeps the old version, the overlays do not keep its samples
    const edited = { ...first }
    ghostProjectAt(edited, 500)
    cachedPoseAt(edited, 500)
    motionPaths(edited, { boneId: 'arm', nodeIds: [] })
    expect(ghostProjectAt(first, 500)).not.toBe(ghost)
    expect(cachedPoseAt(first, 500)).not.toBe(pose)
    expect(motionPaths(first, { boneId: 'arm', nodeIds: [] })[0]).not.toBe(path)
    // turned off: nothing is kept
    const kept = ghostProjectAt(first, 500)
    releaseOverlaySamples()
    expect(ghostProjectAt(first, 500)).not.toBe(kept)
  })
})

describe('cost', () => {
  it('onion sampling of the walker fits a frame', () => {
    const file = join(import.meta.dirname, '../../samples/files/svg-character-walker.svg')
    const { project } = readSvgFile(readFileSync(file, 'utf8'), 'walker.svg')
    expect(Object.keys(project.bones ?? {}).length).toBeGreaterThan(5)
    const settings = { before: 3, after: 3, step: 1 }
    // a scrub across the walk: each new playhead frame samples its ghosts (warm-up first)
    onionTimes(0, settings, project).forEach(({ time }) => ghostProjectAt(project, time))
    const frames = Math.round((project.duration * project.fps) / 1000)
    const steps: number[] = []
    const ghosts = new Map<number, Project>()
    for (let at = 1; at <= frames; at += 1) {
      const start = performance.now()
      for (const { time } of onionTimes((at * 1000) / project.fps, settings, project))
        ghosts.set(time, ghostProjectAt(project, time))
      steps.push(performance.now() - start)
    }
    // one new ghost per step of a scrub: the median step fits well inside a 60 Hz frame (the
    // median, so a busy test machine's stray pause does not decide it)
    steps.sort((a, b) => a - b)
    const median = steps[Math.floor(steps.length / 2)]
    console.info(`walker onion step: worst ${steps.at(-1)!.toFixed(2)} ms`)
    expectBudget(expect, 'walker onion step, median ms', median, 8)
    // scrubbing back over the same frames samples nothing again: each ghost is the one it was
    let sampledAgain = 0
    for (let at = frames; at >= 1; at -= 1)
      for (const { time } of onionTimes((at * 1000) / project.fps, settings, project))
        if (ghostProjectAt(project, time) !== ghosts.get(time)) sampledAgain += 1
    expect(sampledAgain).toBe(0)
  })

  it('motion paths of many selected layers stay cheap', () => {
    // 2,000 layers over 10 s at 30 fps, 100 of them moving: the still ones cost nothing and
    // each moving one finds its groups without searching the document
    const nodes = Array.from({ length: 2000 }, (_, index) => rect(`r${index}`, { x: index }))
    const project = {
      ...makeProject({ bones: [], nodes }),
      duration: 10_000,
      tracks: nodes.slice(0, 100).map((node) =>
        nodeTrack(node.id, 'y', [
          [0, 0],
          [10_000, 50],
        ]),
      ),
    }
    const start = performance.now()
    const paths = motionPaths(project, { boneId: null, nodeIds: nodes.map((node) => node.id) })
    const spent = performance.now() - start
    console.info(`motion paths of 2,000 selected layers: ${spent.toFixed(0)} ms`)
    expect(paths).toHaveLength(100)
    // Hang guard: searching the document for each layer's groups at every sample ran for
    // minutes here (about 2 s now at load 25)
    expect(spent).toBeLessThan(30_000)
    // still layers alone sample nothing: a small share of the hundred moving ones' time
    const still = performance.now()
    motionPaths(project, { boneId: null, nodeIds: nodes.slice(100).map((node) => node.id) })
    expect(performance.now() - still).toBeLessThan(spent / 4)
  }, 30_000)

  it('bone-attached layers find their groups without searching the document per sample', () => {
    // 50 parts on a turning bone, 11 samples (1 s at 10 fps): counted by the node table's reads
    const parts = Array.from({ length: 50 }, (_, index) => rect(`p${index}`, { x: index }, 'arm'))
    const { project, reads } = counted({
      ...makeProject({
        bones: [bone('arm', null, 0, 0, 0, 50)],
        nodes: parts,
        tracks: [
          boneTrack('arm', 'rotation', [
            [0, 0],
            [1000, 90],
          ]),
        ],
      }),
      fps: 10,
    })
    expect(motionPaths(project, { boneId: null, nodeIds: ['p0'] })).toHaveLength(1)
    // a few reads per sample, never one per part
    expect(reads()).toBeLessThan(11 * 5)
  })

  it('selected layers share each sampled document, however many keys they have', () => {
    // five children of a group keyed on 641 times: each time is sampled once for all five
    const children = Array.from({ length: 5 }, (_, index) => rect(`c${index}`, { y: index * 30 }))
    const keys = Array.from({ length: 641 }, (_, index): [number, number] => [
      (index * 1000) / 640,
      index % 2,
    ])
    const { project, reads } = counted({
      ...makeProject({
        bones: [],
        nodes: [
          group(
            'g',
            children.map((child) => child.id),
            {},
          ),
          ...children,
        ],
      }),
      tracks: [nodeTrack('g', 'x', keys)],
    })
    const paths = motionPaths(project, { boneId: null, nodeIds: children.map(({ id }) => id) })
    expect(paths).toHaveLength(5)
    // 641 keys and 31 frames, a few shared: one read of the node table per sampled time
    expect(reads()).toBeLessThan(700)
  })
})

/** The project with its node table counting the reads of all its keys (a search or a copy). */
function counted<P extends Project>(project: P): { project: P; reads: () => number } {
  let reads = 0
  const nodes = new Proxy(project.nodes, {
    ownKeys(target) {
      reads += 1
      return Reflect.ownKeys(target)
    },
  })
  return { project: { ...project, nodes }, reads: () => reads }
}

describe('what moves a target', () => {
  it("a group moves with its contents' keys", () => {
    const project = {
      ...makeProject({ bones: [], nodes: [group('g', ['r'], {}), rect('r', { x: 0, y: 0 })] }),
      tracks: [
        nodeTrack('r', 'x', [
          [0, 0],
          [1000, 100],
        ]),
      ],
    }
    const [path] = motionPaths(project, { boneId: null, nodeIds: ['g'] })
    expect(path?.key).toBe('node:g')
    expectPoint(path.points[0], { x: 20, y: 10 })
    expectPoint(path.points.at(-1)!, { x: 120, y: 10 })
    expect(path.keys).toHaveLength(2)
  })

  it('keys of Mix or Bend alone move the chain', () => {
    for (const [property, from, to] of [
      ['ikMix', 0, 1],
      ['ikBend', 1, -1],
    ] as const) {
      const project = makeProject({
        bones: [
          bone('upper', null, 0, 0, 0, 50),
          bone('lower', 'upper', 50, 0, 0, 50),
          bone('target', null, 60, 40),
        ],
        ik: [{ id: 'ik', name: 'ik', boneIds: ['upper', 'lower'], targetId: 'target', bend: 1 }],
        tracks: [
          boneTrack('lower', property, [
            [0, from],
            [500, to],
          ]),
        ],
      })
      const [path] = motionPaths(project, { boneId: 'upper', nodeIds: [] })
      expect(path?.keys, property).toHaveLength(2)
    }
  })

  it('an IK chain moves with the offsets of its bones, not the rotation keys the solver overrides', () => {
    const chain = (tracks: ReturnType<typeof boneTrack>[]) =>
      makeProject({
        bones: [
          bone('upper', null, 0, 0, 0, 50),
          bone('lower', 'upper', 50, 0, 0, 50),
          bone('target', null, 60, 40),
        ],
        ik: [{ id: 'ik', name: 'ik', boneIds: ['upper', 'lower'], targetId: 'target', bend: 1 }],
        tracks,
      })
    // the lower bone's offset changes the upper bone's solved angle
    const offset = chain([
      boneTrack('lower', 'x', [
        [0, 50],
        [1000, 75],
      ]),
    ])
    expect(motionPaths(offset, { boneId: 'upper', nodeIds: [] })).toHaveLength(1)
    // a rotation key on a driven bone does nothing, so it has no dot
    const target = chain([
      boneTrack('target', 'y', [
        [0, 40],
        [1000, 0],
      ]),
      boneTrack('upper', 'rotation', [[500, 30]]),
    ])
    expect(motionPaths(target, { boneId: 'upper', nodeIds: [] })[0].keys).toHaveLength(2)
  })

  it('a last frame shorter than the others is still a frame', () => {
    const clip = { fps: 10, duration: 1040, loop: true }
    expect(onionTimes(900, { before: 0, after: 1, step: 1 }, clip).map(({ time }) => time)).toEqual(
      [1000],
    )
    expect(pathSampleTimes(1040, 10).slice(-3)).toEqual([900, 1000, 1040])
  })

  it('a layer that stops moving lets the old samples go', () => {
    const project = {
      ...makeProject({ bones: [], nodes: [rect('box', { x: 0, y: 0 })] }),
      tracks: [
        nodeTrack('box', 'x', [
          [0, 0],
          [1000, 100],
        ]),
      ],
    }
    motionPaths(project, { boneId: null, nodeIds: ['box'] })
    const sample = ghostProjectAt(project, 500)
    // its track deleted: the new version draws nothing and keeps nothing of the old one
    expect(motionPaths({ ...project, tracks: [] }, { boneId: null, nodeIds: ['box'] })).toEqual([])
    expect(ghostProjectAt(project, 500)).not.toBe(sample)
  })
})
