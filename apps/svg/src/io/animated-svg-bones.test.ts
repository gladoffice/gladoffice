// SPDX-License-Identifier: Apache-2.0
// Bones in the animated SVG and the saved file (docs/spec/svg-bones.md, Save and export).
import { NO_BACKGROUND } from '../model/background'
import { describe, expect, it } from 'vitest'
import {
  boneAnimation,
  MAX_SAMPLED_FRAMES,
  PART_ERROR,
  TooManyFramesError,
  unbindMatrix,
} from '../bones/bake'
import { bone, boneTrack, group, makeProject, rect, stretchedArm } from '../bones/testing'
import { displayProjectAt } from '../engine/apply'
import { createGroup, createPath, createRect } from '../model/factories'
import { applyMatrix, getNodeWorldMatrix, multiplyMatrices } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { AnimTrack, Project, SceneNode } from '../model/types'
import { exportAnimatedSvg } from './animated-svg-export'
import { ancestors, parseTransform, readBoneCss, svgWorldMatrix } from './export-testing'
import { serializeSvgFile } from './svg-file'
import { prettySvg } from './svg-pretty'

function track(
  nodeId: string,
  property: AnimTrack['property'],
  keys: [number, number | string, AnimTrack['keyframes'][number]['easing']?][],
): AnimTrack {
  return {
    id: `${nodeId}-${property}`,
    nodeId,
    property,
    keyframes: keys.map(([time, value, easing], index) => ({
      id: `${nodeId}-${property}-${index}`,
      time,
      value,
      easing: easing ?? { kind: 'linear' },
    })),
  }
}

/**
 * Every frame of the exported CSS (groups, wrappers and bones, as played) draws `ids` where
 * the editor does.
 */
function expectFramesDrawn(project: Project, ids: string[], within = 1e-3): void {
  const svg = exportAnimatedSvg(project, { loop: true })
  const document = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const css = readBoneCss(svg)
  // every frame before the end, and the end itself (where a play-once animation stays)
  const times: number[] = []
  for (let frame = 0; (frame * 1000) / project.fps < project.duration - 1e-9; frame += 1)
    times.push((frame * 1000) / project.fps)
  times.push(project.duration)
  for (const time of times) {
    const displayed = displayProjectAt(project, time)
    for (const id of ids) {
      const element = document.querySelector(`rect[data-name="${id}"]`)!
      const world = svgWorldMatrix(element, css, time / project.duration)
      const expected = getNodeWorldMatrix(displayed, id)
      for (const point of [
        { x: 0, y: 0 },
        { x: 40, y: 20 },
      ]) {
        const actual = applyMatrix(world, point)
        const wanted = applyMatrix(expected, point)
        expect(
          Math.hypot(actual.x - wanted.x, actual.y - wanted.y),
          `${id} at ${time} ms`,
        ).toBeLessThan(within)
      }
    }
  }
}

it('animated SVG stretches a part round its bone and moves the child bones with it', () => {
  expectFramesDrawn(stretchedArm(), ['sleeve', 'cuff'])
  // its own x and its parent's stretch at once: baked
  expectFramesDrawn(stretchedArm(), ['glove'], PART_ERROR)
})

/** A document without bones, using every kind of animated property the exporter writes. */
function boneless(): Project {
  const box = createRect({
    id: 'box',
    name: 'Box',
    width: 40,
    height: 20,
    transform: { x: 10, y: 20, rotation: 0, scaleX: 1, scaleY: 1, anchorX: 20, anchorY: 10 },
    fill: { kind: 'solid', color: '#336699' },
  })
  const wave = createPath({ id: 'wave', name: 'Wave', d: 'M0 0 L10 10' })
  const still = createRect({ id: 'still', name: 'Still', width: 5, height: 5 })
  // the blue fill new groups carried when these bytes were written
  const group = createGroup({
    id: 'group',
    name: 'Group',
    children: ['wave', 'still'],
    fill: { kind: 'solid', color: '#4f8cff' },
  })
  const nodes: SceneNode[] = [box, wave, still, group]
  return {
    schema: 1,
    id: 'boneless',
    name: 'Boneless',
    width: 200,
    height: 100,
    // no artboard background: the bytes are the ones written before bones existed
    background: NO_BACKGROUND,
    fps: 30,
    duration: 1000,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: ['box', 'group'],
    tracks: [
      track('box', 'x', [
        [0, 10, { kind: 'preset', name: 'easeInOutCubic' }],
        [600, 90],
      ]),
      // eased like the move up to its end: one timing function for both, so no frame samples
      track('box', 'rotation', [
        [0, 0, { kind: 'preset', name: 'easeInOutCubic' }],
        [600, 27],
        [1000, 45],
      ]),
      track('box', 'opacity', [
        [0, 1, { kind: 'hold' }],
        [500, 0.5],
      ]),
      track('wave', 'pathD', [
        [0, 'M0 0 L10 10'],
        [1000, 'M0 5 L20 10'],
      ]),
    ],
  }
}

/** What the exporter wrote for `boneless()` before bones existed. */
const BONELESS_ANIMATED =
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100" dat' +
  'a-name="Boneless"><defs><style>.n-box{transform-box:view-box;transform-origin:20px 10px;tr' +
  'ansform:translate(10px, 20px) rotate(0deg) scale(1, 1);animation-name:n-box-transform;anim' +
  'ation-duration:1000ms;animation-iteration-count:infinite;animation-fill-mode:forwards;}\n.n' +
  '-box>.n-el{animation-name:n-box-opacity;animation-duration:1000ms;animation-iteration-coun' +
  't:infinite;animation-fill-mode:forwards;}\n.n-wave{transform-box:view-box;transform-origin:' +
  '0px 0px;transform:translate(0px, 0px) rotate(0deg) scale(1, 1);}\n@keyframes n-box-transfor' +
  'm{0%{transform:translate(10px, 20px) rotate(0deg) scale(1, 1);animation-timing-function:cu' +
  'bic-bezier(0.645, 0.045, 0.355, 1);}60%{transform:translate(90px, 20px) rotate(27deg) scal' +
  'e(1, 1);animation-timing-function:linear;}100%{transform:translate(90px, 20px) rotate(45de' +
  'g) scale(1, 1);}}\n@keyframes n-box-opacity{0%{opacity:1;animation-timing-function:steps(1,' +
  ' end);}50%{opacity:0.5;animation-timing-function:steps(1, end);}100%{opacity:0.5;}}</style' +
  '></defs><g class="n-box"><rect class="n-el" data-name="Box" fill="#336699" width="40" heig' +
  'ht="20"/></g><g fill="#4f8cff"><g class="n-wave"><path class="n-el" data-name="Wave" fill=' +
  '"#4f8cff" d="M0 0 L10 10"><animate attributeName="d" dur="1000ms" repeatCount="indefinite"' +
  ' fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0 0 1 1" values="M0 0 L10 10;M' +
  '0 5 L20 10"/></path></g><rect data-name="Still" fill="#4f8cff" width="5" height="5"/></g><' +
  '/svg>'

describe('animated SVG with bones', () => {
  it('a file without bones saves the same bytes as before', () => {
    const project = boneless()
    expect(exportAnimatedSvg(project, { loop: true })).toBe(BONELESS_ANIMATED)
    expect(exportAnimatedSvg(project, { loop: false })).toBe(
      BONELESS_ANIMATED.replaceAll('count:infinite', 'count:1').replace(
        'repeatCount="indefinite"',
        'repeatCount="1"',
      ),
    )
    const saved = serializeSvgFile(project)
    // the saved file is that artwork laid out one element per line, with the model
    expect(
      saved.replace(
        /\n *<metadata>\s*<gladoffice:svg [\s\S]*?<\/gladoffice:svg>\s*<\/metadata>/,
        '',
      ),
    ).toBe(prettySvg(BONELESS_ANIMATED))
  })

  it('animated SVG wraps an attached part in its bone chain and keeps the draw order', () => {
    const project = skeleton()
    const svg = exportAnimatedSvg(project, { loop: true })
    const document = new DOMParser().parseFromString(svg, 'image/svg+xml')

    // draw order: the parts in the order of the layers, wrappers or not
    const order = [...document.querySelectorAll('rect:not([data-artboard-background])')].map(
      (element) => element.getAttribute('data-name'),
    )
    expect(order).toEqual(['torso', 'loose', 'thighPart', 'shinPart'])

    // the shin part: hip, thigh and shin groups, root first, then W(setup)⁻¹
    const shin = document.querySelector('rect[data-name="shinPart"]')!
    const wrappers = ancestors(shin).filter((element) =>
      element.hasAttribute('data-gladoffice-bone'),
    )
    const chain = wrappers.map((element) => element.getAttribute('class'))
    expect(chain.slice(-4)).toEqual(['b-hip', 'b-thigh', 'b-shin', null])
    expect(wrappers.at(-1)!.getAttribute('data-gladoffice-bone')).toBe('shin')
    // inside the attached group, P⁻¹ around the chain and P inside it
    expect(wrappers.at(-5)!.getAttribute('transform')).toMatch(/^matrix\(/)
    expectMatrix(
      parseTransform(wrappers.at(-1)!.getAttribute('transform')!),
      multiplyMatrices(unbindMatrix(project, 'shin'), getNodeWorldMatrix(project, 'legGroup')),
    )
    expect(wrappers.every((element) => element.localName === 'g')).toBe(true)

    // the loose part is not wrapped; a bone that never moves is a static transform
    const loose = document.querySelector('rect[data-name="loose"]')!
    expect(ancestors(loose).some((element) => element.hasAttribute('data-gladoffice-bone'))).toBe(
      false,
    )
    expect(svg).toContain(
      '.b-shin{transform-box:view-box;transform-origin:0 0;transform:translate(50px, 0px) rotate(0deg);}',
    )
    expect(svg).not.toContain('b-shin-pose')
    // one shared rule per animated bone, used by every part on its chain
    expect(svg.split('@keyframes b-hip-pose').length - 1).toBe(1)
    expect(svg.split('class="b-hip"').length - 1).toBe(4)
  })

  it('the exported bone keyframes and wrappers compose to the sampler’s matrices', () => {
    const project = skeleton()
    for (const loop of [true, false]) {
      const svg = exportAnimatedSvg(project, { loop })
      expect(svg).toContain(`animation-iteration-count:${loop ? 'infinite' : '1'}`)
      const document = new DOMParser().parseFromString(svg, 'image/svg+xml')
      const css = readBoneCss(svg)
      // frame times: exact keys and the per-frame samples of a mixed-easing segment
      for (const frame of [0, 4, 7, 11, 15, 16, 22, 29, 30]) {
        const time = (frame * 1000) / project.fps
        const displayed = displayProjectAt(project, time)
        for (const id of ['torso', 'thighPart', 'shinPart']) {
          const element = document.querySelector(`rect[data-name="${id}"]`)!
          const world = svgWorldMatrix(element, css, time / project.duration)
          const expected = getNodeWorldMatrix(displayed, id)
          for (const point of [
            { x: 0, y: 0 },
            { x: 40, y: 20 },
            { x: 40, y: 0 },
          ]) {
            const actual = applyMatrix(world, point)
            const wanted = applyMatrix(expected, point)
            expect(Math.abs(actual.x - wanted.x), `${id} at ${time} ms`).toBeLessThan(1e-2)
            expect(Math.abs(actual.y - wanted.y), `${id} at ${time} ms`).toBeLessThan(1e-2)
          }
        }
      }
    }
  })

  it('animated SVG puts a part inside an animated group where the sampler draws it (review 2026-12-04)', () => {
    // the group moves from x 0 to 100; its child, at the group's origin, hangs from a bone
    // keyed (no IK) to turn 90° down about the artboard origin: the bone acts in artboard
    // space, so at 1000 ms the editor draws the child at (0, 100), not at (100, 0)
    const project = {
      ...makeProject({
        bones: [bone('arm', null, 0, 0, 0, 50)],
        nodes: [group('box', ['child'], {}), rect('child', {}, 'arm')],
        rootIds: ['box'],
        tracks: [
          boneTrack('arm', 'rotation', [
            [0, 0],
            [500, 90],
            [1000, 90],
          ]),
          track('box', 'x', [
            [0, 0],
            [1000, 100],
          ]),
        ],
      }),
      fps: 10,
      duration: 1000,
    }
    expectFramesDrawn(project, ['child'])
  })

  it('animated SVG plays an animated group and its parts from one sampled pose, at exact frame times (review 2026-12-05)', () => {
    const hold = { kind: 'hold' } as const
    const arm = (time: number) =>
      boneTrack('arm', 'rotation', [
        [0, 90],
        [time, 90],
      ])
    // x linear, y held: the group's own CSS must not ease y with x's timing
    const eased = {
      ...makeProject({
        bones: [bone('arm', null, 0, 0, 0, 50)],
        nodes: [group('box', ['child'], {}), rect('child', {}, 'arm')],
        rootIds: ['box'],
        tracks: [
          arm(1000),
          track('box', 'x', [
            [0, 0],
            [1000, 100],
          ]),
          track('box', 'y', [
            [0, 0, hold],
            [1000, 100],
          ]),
        ],
      }),
      fps: 10,
      duration: 1000,
    }
    expectFramesDrawn(eased, ['child'])
    // a jump at 1000 ms of a 2 s, 60 fps clip falls on frame 60 exactly
    const jump = {
      ...makeProject({
        bones: [bone('arm', null, 0, 0, 0, 50)],
        nodes: [
          group('box', ['a', 'b', 'c'], {}),
          ...['a', 'b', 'c'].map((id) => rect(id, {}, 'arm')),
        ],
        rootIds: ['box'],
        tracks: [
          arm(2000),
          track('box', 'x', [
            [0, 0, hold],
            [1000, 100],
            [2000, 100],
          ]),
        ],
      }),
      fps: 60,
      duration: 2000,
    }
    expectFramesDrawn(jump, ['a', 'b', 'c'])
    // siblings on one bone in one group share their two conjugation animations
    const svg = exportAnimatedSvg(jump, { loop: true })
    expect(new Set(svg.match(/@keyframes bg-[\w-]+/g)).size).toBe(2)
  })

  it('a jump or a held key of an animated group around a part jumps at once, between two frames', () => {
    const hold = { kind: 'hold' } as const
    // 10 fps: frames at 400 and 500 ms, the change at 450
    for (const keys of [
      [
        [0, 10, hold],
        [450, 60],
        [1000, 60],
      ],
      [
        [0, 10],
        [450, 10],
        [450, 60],
        [1000, 60],
      ],
    ] as Parameters<typeof track>[2][]) {
      const project = {
        ...makeProject({
          bones: [bone('arm', null, 0, 0, 0, 50)],
          nodes: [group('box', ['child'], {}), rect('child', {}, 'arm')],
          rootIds: ['box'],
          tracks: [
            boneTrack('arm', 'rotation', [
              [0, 90],
              [1000, 90],
            ]),
            track('box', 'x', keys),
          ],
        }),
        fps: 10,
        duration: 1000,
      }
      const svg = exportAnimatedSvg(project, { loop: true })
      const css = readBoneCss(svg)
      const document = new DOMParser().parseFromString(svg, 'image/svg+xml')
      const child = document.querySelector('rect[data-name="child"]')!
      const box = document.querySelector('.n-box')!
      for (const time of [400, 425, 449.8, 450, 450.2, 475, 500]) {
        const displayed = displayProjectAt(project, time)
        const at = time / project.duration
        for (const [element, id] of [
          [child, 'child'],
          [box, 'box'],
        ] as const) {
          const actual = svgWorldMatrix(element, css, at)
          const wanted = getNodeWorldMatrix(displayed, id)
          expect(actual.e, `${id} at ${time} ms`).toBeCloseTo(wanted.e, 3)
          expect(actual.f, `${id} at ${time} ms`).toBeCloseTo(wanted.f, 3)
        }
      }
      // a jump on a frame, a hair after one, at the start and at the end: every frame as drawn
      for (const at of [500, 500.05, 0, 1000]) {
        const moved = track('box', 'x', [
          ...(at > 0 ? [[0, 10] as [number, number]] : []),
          [at, 10],
          [at, 60],
          ...(at < 1000 ? [[1000, 60] as [number, number]] : []),
        ])
        const tracks = [...project.tracks.filter((item) => item.boneId !== undefined), moved]
        expectFramesDrawn({ ...project, tracks }, ['child'])
      }
    }
  })

  it('animated SVG ends on the pose at the duration and keeps tiny matrix entries exact (review 2026-12-06)', () => {
    const hold = { kind: 'hold' } as const
    const scene = (tracks: AnimTrack[], fps: number, duration: number, scale = 1) => ({
      ...makeProject({
        bones: [bone('arm', null, 0, 0, 0, 50)],
        nodes: [
          group('box', ['child'], { scaleX: scale, scaleY: scale }),
          rect('child', {}, 'arm'),
        ],
        rootIds: ['box'],
        tracks,
      }),
      fps,
      duration,
    })
    // 29.97 fps over 1001 ms: the last frame is the end exactly, where x has jumped to 100
    expectFramesDrawn(
      scene(
        [
          boneTrack('arm', 'rotation', [
            [0, 90],
            [1001, 90],
          ]),
          track('box', 'x', [
            [0, 0, hold],
            [1001, 100],
          ]),
        ],
        29.97002997003,
        1001,
      ),
      ['child'],
    )
    // a group scaled 0.0001 and turning, its child's bone moved 100 px: the group's matrix
    // entries (about 0.00007) need their significant digits
    expectFramesDrawn(
      scene(
        [
          boneTrack('arm', 'x', [
            [0, 0],
            [1000, 100],
          ]),
          track('box', 'rotation', [
            [0, 0],
            [1000, 45],
          ]),
        ],
        10,
        1000,
        0.0001,
      ),
      ['child'],
    )
  })

  it('animated SVG samples nothing per frame without groups to draw, and refuses too many frames (review 2026-12-06)', () => {
    // ten days at 240 fps with one opacity key: no frame is sampled, nothing is allocated
    const still = {
      ...makeProject({
        bones: [],
        nodes: [rect('box', {})],
        tracks: [track('box', 'opacity', [[0, 0.5]])],
      }),
      fps: 240,
      duration: 864_000_000,
    }
    const started = performance.now()
    exportAnimatedSvg(still, { loop: true })
    // Hang guard: sampling 207 million frames takes hours
    expect(performance.now() - started).toBeLessThan(5000)
    // a part in an animated group over more frames than MAX_SAMPLED_FRAMES: a clear refusal
    const long = {
      ...makeProject({
        bones: [bone('arm', null, 0, 0, 0, 50)],
        nodes: [group('box', ['child'], {}), rect('child', {}, 'arm')],
        rootIds: ['box'],
        tracks: [
          track('box', 'x', [
            [0, 0],
            [1000, 100],
          ]),
        ],
      }),
      fps: 60,
      duration: ((MAX_SAMPLED_FRAMES + 60) * 1000) / 60,
    }
    expect(() => exportAnimatedSvg(long, { loop: true })).toThrow(TooManyFramesError)
  })

  it('IK rotations are baked per frame and thinned so every part stays within the part error', () => {
    const project = leg()
    const svg = exportAnimatedSvg(project, { loop: true })
    const css = readBoneCss(svg)
    const document = new DOMParser().parseFromString(svg, 'image/svg+xml')
    const frames = Math.round((project.duration * project.fps) / 1000)
    for (const id of ['thigh', 'shin']) {
      const animation = boneAnimation(project, id, {
        fps: project.fps,
        durationMs: project.duration,
      })
      if (animation.kind !== 'baked') throw new Error(`${id} is not baked`)
      const keyframes = css.get(`b-${id}`)!
      // one keyframe per kept sample, at its time, with its angle, linear in between
      expect(keyframes.map((key) => key.offset * project.duration)).toEqual(
        animation.samples.map((sample) => expect.closeTo(sample.timeMs, 4)),
      )
      expect(keyframes.map((key) => key.local.rotation)).toEqual(
        animation.samples.map((sample) => expect.closeTo(sample.rotation, 4)),
      )
      expect(keyframes.slice(0, -1).every((key) => key.timing === 'linear')).toBe(true)
      expect(keyframes.length).toBeLessThan(frames + 1)
      expect(keyframes.length).toBeGreaterThan(2)
    }
    // every part's corners within PART_ERROR of the sampler's at every frame
    for (let frame = 0; frame <= frames; frame += 1) {
      const time = (frame * 1000) / project.fps
      const displayed = displayProjectAt(project, time)
      for (const id of ['thighPart', 'shinPart']) {
        const element = document.querySelector(`rect[data-name="${id}"]`)!
        const world = svgWorldMatrix(element, css, time / project.duration)
        const expected = getNodeWorldMatrix(displayed, id)
        for (const point of [
          { x: 0, y: 0 },
          { x: 40, y: 0 },
          { x: 0, y: 20 },
          { x: 40, y: 20 },
        ]) {
          const actual = applyMatrix(world, point)
          const wanted = applyMatrix(expected, point)
          expect(
            Math.hypot(actual.x - wanted.x, actual.y - wanted.y),
            `${id} at frame ${frame}`,
          ).toBeLessThanOrEqual(PART_ERROR + 1e-3)
        }
      }
    }
  })
})

/** Parts on a three-bone chain with mixed easing, a loose part, an attached group. */
function skeleton(): Project {
  const hipRotation = boneTrack('hip', 'rotation', [
    [0, 0],
    [500, 30],
    [1000, -10],
  ])
  hipRotation.keyframes[0].easing = { kind: 'preset', name: 'easeInOutCubic' }
  const thighRotation = boneTrack('thigh', 'rotation', [
    [0, 90],
    [1000, 45],
  ])
  thighRotation.keyframes[0].easing = { kind: 'preset', name: 'easeOutBack' }
  return makeProject({
    bones: [
      bone('hip', null, 100, 100, 0, 0),
      bone('thigh', 'hip', 0, 0, 90, 50),
      bone('shin', 'thigh', 50, 0, 0, 50),
    ],
    nodes: [
      rect('torso', { x: 80, y: 60 }, 'hip'),
      rect('loose', { x: 10, y: 10 }),
      rect('thighPart', { x: 90, y: 100, rotation: 20 }, 'thigh'),
      group('legGroup', ['shinPart'], { x: 5, y: 7, rotation: 10 }, 'hip'),
      rect('shinPart', { x: 85, y: 150 }, 'shin'),
    ],
    rootIds: ['torso', 'loose', 'thighPart', 'legGroup'],
    tracks: [
      hipRotation,
      boneTrack('hip', 'x', [
        [0, 100],
        [1000, 140],
      ]),
      thighRotation,
    ],
  })
}

/** A two-bone leg whose foot target moves: thigh and shin are solved by IK. */
function leg(): Project {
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
      rect('thighPart', { x: 90, y: 100 }, 'thigh'),
      rect('shinPart', { x: 90, y: 150 }, 'shin'),
    ],
    tracks: [target],
    ik: [{ id: 'ik', name: 'leg', boneIds: ['thigh', 'shin'], targetId: 'foot', bend: -1 }],
  })
}

function expectMatrix(actual: Matrix, expected: Matrix): void {
  for (const key of ['a', 'b', 'c', 'd', 'e', 'f'] as const) {
    expect(actual[key]).toBeCloseTo(expected[key], 5)
  }
}
