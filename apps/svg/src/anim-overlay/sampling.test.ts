// SPDX-License-Identifier: Apache-2.0
// The onion skin's times and ghosts and the motion paths (docs/spec/svg-bones.md, Onion skin
// and motion paths).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cachedPoseAt, poseAt } from '../bones/pose'
import { bone, boneTrack, expectPoint, makeProject, rect } from '../bones/testing'
import { displayProjectAt } from '../engine/apply'
import { readSvgFile } from '../io/svg-file'
import { DEFAULT_ONION } from '../store/editor.svelte'
import { ghostProjectAt, MAX_PATH_SAMPLES, motionPaths, pathSampleTimes } from './sampling'
import { clampOnionSetting, ghostOpacity, onionTimes } from './times'

const frame = 1000 / 30
const doc = (loop: boolean) => ({ fps: 30, duration: 1000, loop })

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
    expect(times.length).toBeLessThanOrEqual(MAX_PATH_SAMPLES + 1)
    expect(times.at(-1)).toBe(60_000)
    expect(Number.isInteger(times[1] / (1000 / 60))).toBe(true)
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
    for (let at = 1; at <= frames; at += 1) {
      const start = performance.now()
      for (const { time } of onionTimes((at * 1000) / project.fps, settings, project))
        ghostProjectAt(project, time)
      steps.push(performance.now() - start)
    }
    // one new ghost per step of a scrub: the median step fits well inside a 60 Hz frame (the
    // median, so a busy test machine's stray pause does not decide it)
    steps.sort((a, b) => a - b)
    const median = steps[Math.floor(steps.length / 2)]
    console.info(
      `walker onion step: median ${median.toFixed(2)} ms, worst ${steps.at(-1)!.toFixed(2)} ms`,
    )
    expect(median).toBeLessThan(8)
    // scrubbing back over the same frames samples nothing again
    const again = performance.now()
    for (let at = frames; at >= 1; at -= 1)
      for (const { time } of onionTimes((at * 1000) / project.fps, settings, project))
        ghostProjectAt(project, time)
    expect((performance.now() - again) / frames).toBeLessThan(1)
  })
})
