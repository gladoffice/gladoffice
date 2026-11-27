// SPDX-License-Identifier: Apache-2.0
// Bones in the animated SVG and the saved file (docs/spec/svg-bones.md, Save and export).
import { NO_BACKGROUND } from '../model/background'
import { describe, expect, it } from 'vitest'
import { boneAnimation, unbindMatrix } from '../bones/bake'
import { boneLocalMatrix, poseAt } from '../bones/pose'
import { bone, boneTrack, group, makeProject, rect } from '../bones/testing'
import { displayProjectAt } from '../engine/apply'
import { evalEasing } from '../engine/easing'
import { createGroup, createPath, createRect } from '../model/factories'
import { applyMatrix, getNodeWorldMatrix, multiplyMatrices } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { AnimTrack, Easing, Project, SceneNode } from '../model/types'
import { exportAnimatedSvg } from './animated-svg-export'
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
      track('box', 'rotation', [
        [0, 0],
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

  it('IK rotations are baked per frame and thinned within tolerance', () => {
    const project = leg()
    const svg = exportAnimatedSvg(project, { loop: true })
    const css = readBoneCss(svg)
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
      for (let frame = 0; frame <= frames; frame += 1) {
        const time = (frame * 1000) / project.fps
        const exported = boneAt(keyframes, time / project.duration).rotation
        const solved = poseAt(project, time)[id].rotation
        expect(turnDifference(exported, solved), `${id} at frame ${frame}`).toBeLessThan(0.0501)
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

function turnDifference(a: number, b: number): number {
  return Math.abs(((((a - b) % 360) + 540) % 360) - 180)
}

function ancestors(element: Element): Element[] {
  const chain: Element[] = []
  for (let current = element.parentElement; current; current = current.parentElement) {
    if (current.localName === 'svg') break
    chain.unshift(current)
  }
  return chain
}

function expectMatrix(actual: Matrix, expected: Matrix): void {
  for (const key of ['a', 'b', 'c', 'd', 'e', 'f'] as const) {
    expect(actual[key]).toBeCloseTo(expected[key], 5)
  }
}

interface BoneKey {
  offset: number
  local: { x: number; y: number; rotation: number }
  timing: string
}

function readLocal(css: string): BoneKey['local'] {
  const match = /^translate\((-?[\d.e-]+)px, (-?[\d.e-]+)px\) rotate\((-?[\d.e-]+)deg\)$/.exec(
    css.trim(),
  )
  if (!match) throw new Error(`unexpected bone transform ${css}`)
  return { x: Number(match[1]), y: Number(match[2]), rotation: Number(match[3]) }
}

/** Each bone class's keyframes; a static bone is one key. */
function readBoneCss(svg: string): Map<string, BoneKey[]> {
  const result = new Map<string, BoneKey[]>()
  const rules =
    /\.(b-[\w-]+)\{transform-box:view-box;transform-origin:0 0;transform:([^;]+);(?:animation-name:([\w-]+);)?/g
  for (const [, className, transform, name] of svg.matchAll(rules)) {
    if (!name) {
      result.set(className, [{ offset: 0, local: readLocal(transform), timing: 'linear' }])
      continue
    }
    const body = new RegExp(`@keyframes ${name}\\{(.*?)\\}\\}`).exec(svg)![1] + '}'
    const keys = [
      ...body.matchAll(/([\d.]+)%\{transform:([^;]+);(?:animation-timing-function:([^;]+);)?\}/g),
    ]
    result.set(
      className,
      keys.map(([, percent, value, timing]) => ({
        offset: Number(percent) / 100,
        local: readLocal(value),
        timing: timing ?? 'linear',
      })),
    )
  }
  return result
}

function timingEasing(timing: string): Easing {
  if (timing === 'linear') return { kind: 'linear' }
  if (timing === 'steps(1, end)') return { kind: 'hold' }
  const values = /^cubic-bezier\(([^)]*)\)$/.exec(timing)![1].split(',').map(Number)
  return { kind: 'bezier', p1: { x: values[0], y: values[1] }, p2: { x: values[2], y: values[3] } }
}

/** A bone's local values at `offset` (0…1 of the animation), as a browser plays the CSS. */
function boneAt(keys: BoneKey[], offset: number): BoneKey['local'] {
  if (keys.length === 1 || offset <= keys[0].offset) return keys[0].local
  for (let index = 0; index < keys.length - 1; index += 1) {
    const left = keys[index]
    const right = keys[index + 1]
    if (offset > right.offset + 1e-12) continue
    const progress = (offset - left.offset) / (right.offset - left.offset)
    const eased = evalEasing(timingEasing(left.timing), progress)
    const mix = (key: keyof BoneKey['local']) =>
      left.local[key] + (right.local[key] - left.local[key]) * eased
    return { x: mix('x'), y: mix('y'), rotation: mix('rotation') }
  }
  return keys.at(-1)!.local
}

/** The transform attribute shapes the serializer writes. */
function parseTransform(value: string): Matrix {
  let matrix: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  for (const [, name, args] of value.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const n = args
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number)
    let next: Matrix
    if (name === 'matrix') next = { a: n[0], b: n[1], c: n[2], d: n[3], e: n[4], f: n[5] }
    else if (name === 'translate') next = { a: 1, b: 0, c: 0, d: 1, e: n[0], f: n[1] ?? 0 }
    else if (name === 'scale') next = { a: n[0], b: 0, c: 0, d: n[1] ?? n[0], e: 0, f: 0 }
    else if (name === 'rotate') next = boneLocalMatrix({ x: 0, y: 0, rotation: n[0] })
    else throw new Error(`unexpected transform ${name}`)
    matrix = multiplyMatrices(matrix, next)
  }
  return matrix
}

/** The element's matrix in the artboard at `offset`: every ancestor's static or CSS transform. */
function svgWorldMatrix(element: Element, css: Map<string, BoneKey[]>, offset: number): Matrix {
  let matrix: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  for (const current of [...ancestors(element), element]) {
    const boneClass = current
      .getAttribute('class')
      ?.split(' ')
      .find((name) => name.startsWith('b-'))
    if (boneClass)
      matrix = multiplyMatrices(matrix, boneLocalMatrix(boneAt(css.get(boneClass)!, offset)))
    const transform = current.getAttribute('transform')
    if (transform) matrix = multiplyMatrices(matrix, parseTransform(transform))
  }
  // a pure move is written as the rectangle's own x and y
  const x = Number(element.getAttribute('x') ?? 0)
  const y = Number(element.getAttribute('y') ?? 0)
  return multiplyMatrices(matrix, { a: 1, b: 0, c: 0, d: 1, e: x, f: y })
}
