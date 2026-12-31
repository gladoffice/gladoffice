// SPDX-License-Identifier: Apache-2.0
// Paths that bend over several bones (docs/spec/svg-bones.md, Mesh skinning).
import { describe, expect, it } from 'vitest'
import { displayProjectAt } from '../engine/apply'
import { parseEditablePath } from '../engine/path-edit'
import { sampleTrack } from '../engine/sample'
import { exportAnimatedSvg } from '../io/animated-svg-export'
import { exportLottie } from '../io/lottie-export'
import { readSvgFile, serializeSvgFile } from '../io/svg-file'
import { createGroup, createPath } from '../model/factories'
import { applyMatrix, getNodeWorldMatrix } from '../model/geometry'
import type { Keyframe, PathNode, Project, SceneNode, Vec2 } from '../model/types'
import { isEditableNode } from '../store/node-edit-actions'
import { PART_ERROR } from './bake'
import { DESIGN_VIEW, detachNodes, removeBone, setBendBones, setBoneSetup } from './edit'
import { withBakedBends } from './skin-bake'
import { bone, boneTrack, expectPoint, makeProject, rotateAbout } from './testing'

/** An arm of two bones, 100 each, along x from (100, 100), in one sleeve 20 high. */
function sleeve(node: Partial<PathNode> = {}, more: SceneNode[] = []): Project {
  const path = {
    ...createPath({ id: 'sleeve', name: 'sleeve', d: 'M100 90 H300 V110 H100 Z' }),
    boneId: 'upper',
    bendBoneIds: ['fore'],
    ...node,
  }
  return makeProject({
    bones: [bone('upper', null, 100, 100, 0, 100), bone('fore', 'upper', 100, 0, 0, 100)],
    nodes: [path, ...more],
    tracks: [
      boneTrack('fore', 'rotation', [
        [0, 0],
        [1000, 90],
      ]),
    ],
  })
}

/** Every point and handle of a path as drawn on the artboard. */
function points(project: Project, id = 'sleeve', d = (project.nodes[id] as PathNode).d): Vec2[] {
  const world = getNodeWorldMatrix(project, id)
  return parseEditablePath(d)!
    .subpaths.flatMap((subpath) => subpath.anchors)
    .flatMap(({ point, handleIn, handleOut }) => [point, handleIn ?? point, handleOut ?? point])
    .map((point) => applyMatrix(world, point))
}

const near = (all: Vec2[], point: Vec2) =>
  Math.min(...all.map((at) => Math.hypot(at.x - point.x, at.y - point.y)))

describe('a path that bends over several bones', () => {
  it('a bending path is drawn as it is in the setup pose, and may be edited there', () => {
    const project = sleeve()
    expect(displayProjectAt(project, 0).nodes.sleeve).toBe(project.nodes.sleeve)
    expect(isEditableNode(displayProjectAt(project, 0), 'sleeve')).toBe(true)
    // bent, its points are not the document's
    expect(isEditableNode(displayProjectAt(project, 500), 'sleeve')).toBe(false)
  })

  it('its ends follow their own bone and the joint between them bends smoothly', () => {
    const bent = points(displayProjectAt(sleeve(), 1000))
    const elbow = { x: 200, y: 100 }
    expect(near(bent, { x: 100, y: 90 })).toBeLessThan(0.5)
    expect(near(bent, { x: 100, y: 110 })).toBeLessThan(0.5)
    expect(near(bent, rotateAbout({ x: 300, y: 90 }, elbow, 90))).toBeLessThan(0.5)
    expect(near(bent, rotateAbout({ x: 300, y: 110 }, elbow, 90))).toBeLessThan(0.5)
    // no point is left behind: each lies about half the sleeve's height from a bone
    for (const { x, y } of bent)
      expect(Math.min(Math.abs(y - 100) + Math.max(0, x - 200), Math.abs(x - 200))).toBeLessThan(25)
  })

  it('a smooth outline stays smooth where it bends', () => {
    const bent = displayProjectAt(sleeve({ d: 'M100 90 C160 80 240 80 300 90' }), 1000)
    const { anchors } = parseEditablePath((bent.nodes.sleeve as PathNode).d)!.subpaths[0]!
    expect(anchors.length).toBeGreaterThan(6)
    const turns = anchors.slice(1, -1).map(({ point, handleIn, handleOut }) => {
      const [a, b] = [
        Math.atan2(point.y - handleIn!.y, point.x - handleIn!.x),
        Math.atan2(handleOut!.y - point.y, handleOut!.x - point.x),
      ]
      return Math.abs(Math.sin(b - a))
    })
    expect(Math.max(...turns)).toBeLessThan(0.01)
  })

  it('bones that move alike carry it rigidly, inside a turned group too', () => {
    const project = sleeve(
      { transform: { ...createPath({}).transform, x: 5, y: -3, rotation: 7 } },
      [createGroup({ id: 'g', children: ['sleeve'], transform: { x: 30, y: 9, rotation: 40 } })],
    )
    project.tracks = [
      boneTrack('upper', 'rotation', [
        [0, 0],
        [1000, 50],
      ]),
    ]
    const rest = points(displayProjectAt(project, 500))
    const turned = points(displayProjectAt(project, 1000))
    expect(turned.length).toBe(rest.length)
    turned.forEach((at, i) => expectPoint(at, rotateAbout(rest[i]!, { x: 100, y: 100 }, 25), 2))
  })

  it('a keyed outline bends as its bones move it', () => {
    const project = sleeve()
    project.tracks.push({
      id: 'morph',
      nodeId: 'sleeve',
      property: 'pathD',
      keyframes: ['M100 90 H300 V110 H100 Z', 'M100 80 H300 V120 H100 Z'].map((value, i) => ({
        id: `m${i}`,
        time: i * 1000,
        value,
        easing: { kind: 'linear' },
      })),
    })
    const bent = points(displayProjectAt(project, 1000))
    expect(near(bent, rotateAbout({ x: 300, y: 80 }, { x: 200, y: 100 }, 90))).toBeLessThan(0.5)
  })

  it.each([
    ['plain', {}, 1],
    ['small in a large scale', { d: 'M1 .9 H3 V1.1 H1 Z' }, 100],
  ])('exports key its points within the part error at every frame: %s', (_name, node, scale) => {
    const transform = { ...createPath({}).transform, scaleX: scale, scaleY: scale }
    const project = sleeve({ ...node, transform })
    project.tracks[0]!.keyframes[1]!.value = 30
    const baked = withBakedBends(project)
    const track = baked.tracks.find((item) => item.nodeId === 'sleeve')!
    expect(track.keyframes.length).toBeLessThan(12)
    for (let frame = 1; frame <= 30; frame += 1) {
      const time = (frame * 1000) / 30
      const shown = displayProjectAt(project, time)
      const played = points(baked, 'sleeve', String(sampleTrack(track, time)))
      points(shown).forEach((at, i) =>
        expect(Math.hypot(at.x - played[i]!.x, at.y - played[i]!.y)).toBeLessThan(
          PART_ERROR + 0.02 * scale ** 0.5,
        ),
      )
    }
    const svg = exportAnimatedSvg(project, { loop: true })
    expect(svg).toContain('attributeName="d"')
    expect(svg).toContain('calcMode="spline"')
    expect(svg).not.toContain('data-gladoffice-bone')
    const { lottie, warnings } = exportLottie(project)
    expect(warnings).toEqual([])
    expect(JSON.stringify(lottie)).toMatch(/"ty":"sh".*"ks":\{"a":1/)
  })

  it('an outline keyed between two shapes is written frame by frame', () => {
    const project = sleeve()
    project.tracks.push({
      id: 'morph',
      nodeId: 'sleeve',
      property: 'pathD',
      keyframes: ['M100 90 H300 V110 H100 Z', 'M100 80 H300 V120 Z'].map((value, i) => ({
        id: `m${i}`,
        time: i * 500,
        value,
        easing: { kind: 'linear' },
      })),
    })
    const svg = exportAnimatedSvg(project, { loop: true })
    expect(svg).toContain('calcMode="discrete"')
    expect(svg.match(/keyTimes="([^"]*)"/)![1]!.split(';')).toHaveLength(31)
  })

  it.each([
    ['held', 'M200 90 L225 90 L250 90', 'M200 90 L225 60 L250 90', 'hold'],
    [
      'of other commands',
      'M200 90 L225 90 L250 90',
      'M200 90 C205 60 220 60 225 60 L250 90',
      'linear',
    ],
  ])('a jump between keys stays a jump, exported and detached: %s', (_name, from, to, kind) => {
    const project = sleeve({ d: from })
    project.tracks.push({
      id: 'morph',
      nodeId: 'sleeve',
      property: 'pathD',
      keyframes: [from, to].map((value, i) => ({
        id: `m${i}`,
        time: i * 500,
        value,
        easing: { kind } as Keyframe['easing'],
      })),
    })
    const baked = withBakedBends(project)
    const track = baked.tracks.find((item) => item.nodeId === 'sleeve')!
    // the last frame before the jump is shown until it
    const before = points(displayProjectAt(project, (14 * 1000) / 30))
    points(baked, 'sleeve', String(sampleTrack(track, 490))).forEach((at, i) =>
      expectPoint(at, before[i]!, 0),
    )
    const loose = detachNodes(project, ['sleeve'], { time: 250, setupPose: false })
    const shown = points(displayProjectAt(project, 250))
    points(displayProjectAt(loose, 250)).forEach((at, i) => expectPoint(at, shown[i]!, 3))
  })

  it('bones that never move leave its outline and keys as they are', () => {
    const project = { ...sleeve(), tracks: [] }
    const baked = withBakedBends(project)
    expect((baked.nodes.sleeve as PathNode).d).toBe((project.nodes.sleeve as PathNode).d)
    expect(baked.tracks).toEqual([])
  })

  it('survives save and reopen, in a file older versions open read-only', () => {
    const project = sleeve()
    const text = serializeSvgFile(project)
    expect(text).toMatch(/"minor": ?4/)
    const opened = readSvgFile(text, 'arm.svg')
    expect(opened.markupDiffers).toBe(false)
    expect(opened.project.nodes.sleeve).toEqual(project.nodes.sleeve)
    // a bone the file does not have is left out
    const lost = readSvgFile(
      text.replace(/("bendBoneIds": ?\[\s*)"fore"/, '$1"gone"'),
      'arm.svg',
    ).project
    expect(lost.nodes.sleeve).not.toHaveProperty('bendBoneIds')
  })

  it('a file made before opens and saves the same bytes', () => {
    const text = serializeSvgFile(sleeve({ bendBoneIds: undefined }))
    expect(text).not.toMatch(/"minor"|bendBoneIds/)
    expect(text).toContain('data-gladoffice-bone="upper"')
    const opened = readSvgFile(text, 'arm.svg')
    expect(opened.markupDiffers).toBe(false)
    expect(serializeSvgFile(opened.project)).toBe(text)
  })

  it('detaching it at the playhead keeps it as shown', () => {
    const project = sleeve()
    const shown = points(displayProjectAt(project, 600))
    const next = detachNodes(project, ['sleeve'], { time: 600, setupPose: false })
    expect(next.nodes.sleeve).not.toHaveProperty('boneId')
    expect(next.nodes.sleeve).not.toHaveProperty('bendBoneIds')
    points(displayProjectAt(next, 600)).forEach((at, i) => expectPoint(at, shown[i]!, 3))
    // in the setup pose nothing is rewritten
    const design = detachNodes(project, ['sleeve'], DESIGN_VIEW)
    expect((design.nodes.sleeve as PathNode).d).toBe((project.nodes.sleeve as PathNode).d)
  })

  it('deleting one of its bones leaves it on the others', () => {
    expect(removeBone(sleeve(), 'fore').nodes.sleeve).toMatchObject({ boneId: 'upper' })
    const next = removeBone(sleeve(), 'upper').nodes.sleeve!
    expect(next.boneId).toBe('fore')
    expect(next).not.toHaveProperty('bendBoneIds')
  })

  it('Design mode carries it when all its bones move, and fits single bones to it', () => {
    const project = sleeve()
    const fitted = setBoneSetup(project, 'fore', { rotation: 20 }, { carry: true })
    expect(fitted.nodes.sleeve).toBe(project.nodes.sleeve)
    const carried = setBoneSetup(project, 'upper', { x: 130 }, { carry: true })
    expect(carried.nodes.sleeve!.transform.x).toBeCloseTo(30)
  })

  it('only a path on a bone bends, over bones that exist, its own left out', () => {
    const project = sleeve({ bendBoneIds: undefined })
    expect(setBendBones(project, ['sleeve'], ['upper', 'nobody'])).toBe(project)
    const bending = setBendBones(project, ['sleeve'], ['upper', 'fore'])
    expect(bending.nodes.sleeve).toMatchObject({ boneId: 'upper', bendBoneIds: ['fore'] })
    expect(setBendBones(bending, ['sleeve'], []).nodes.sleeve).not.toHaveProperty('bendBoneIds')
    const loose = detachNodes(project, ['sleeve'])
    expect(setBendBones(loose, ['sleeve'], ['fore'])).toBe(loose)
  })
})
