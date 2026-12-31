// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-bones.md, Checks for agents.
import { describe, expect, it } from 'vitest'
import { bone, boneTrack, makeProject, rect } from '../bones/testing'
import { readSvgFile } from '../io/svg-file'
import { MOTIONS } from '../library/index'
import { applyMotion, motionsFor } from '../library/motion'
import { ACCOUNTANT, CAT, DOG, FOX, GOBLIN, PERSON } from '../library/testing'
import type { AnimTrack, Project } from '../model/types'
import { checkAnimation, newChecks } from './animation-check'
import { describeSvgObject } from './describe'
import { applySvgOpsWith } from './svg-ops'

const open = (text: string) => readSvgFile(text, 'asset.svg').project

function applied(project: Project, motionId: string) {
  let count = 0
  return applyMotion(project, motionId, 0, () => `k${(count += 1)}`)
}

function run(project: Project, ops: unknown[]): Project {
  const result = applySvgOpsWith(project, ops)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.project
}

const codes = (project: Project) => checkAnimation(project).map((check) => check.code)

/** A two-bone leg (50 + 50) hanging from a hip at (100, 100), its foot target keyed in x. */
function leg(footX: [number, number][]): Project {
  return makeProject({
    bones: [
      bone('hip', null, 100, 100, 0, 0),
      bone('thigh', 'hip', 0, 0, 90, 50),
      bone('shin', 'thigh', 50, 0, 0, 50),
      bone('foot', null, 100, 190),
    ],
    nodes: [rect('shinPart', { x: 95, y: 150 }, 'shin')],
    tracks: [boneTrack('foot', 'x', footX)],
    ik: [{ id: 'legIk', name: 'leg', boneIds: ['thigh', 'shin'], targetId: 'foot', bend: 1 }],
  })
}

describe('animation checks for agents', () => {
  it('bone_spin flags a wrap-around between two rotation keys and its fix keys the short way', () => {
    const project = makeProject({
      bones: [bone('arm', null, 100, 100, 0, 50), bone('wheel', null, 200, 100, 0, 20)],
      tracks: [
        boneTrack('arm', 'rotation', [
          [0, 350],
          [500, 10],
          [1000, 40],
        ]),
        // a full turn or more is a deliberate spin
        boneTrack('wheel', 'rotation', [
          [0, 0],
          [1000, 720],
        ]),
      ],
    })
    const [spin, ...rest] = checkAnimation(project)
    expect(rest).toEqual([])
    expect(spin).toMatchObject({ code: 'bone_spin', bone: 'arm', from: 0, to: 500 })
    expect(spin!.message).toMatch(/turns -340° from 0 to 500 ms.*wrap-around \(370° turns 20°\)/)
    // the fix moves this key and the ones after it by the same whole turn
    expect(JSON.parse(spin!.fix!)).toEqual({
      op: 'setKeys',
      bone: 'arm',
      property: 'rotation',
      keys: [
        { time: 500, value: 370 },
        { time: 1000, value: 400 },
      ],
    })
    expect(codes(run(project, [JSON.parse(spin!.fix!)]))).toEqual([])
    // a rotation track an IK chain ignores is not checked
    const driven = leg([[0, 100]])
    driven.tracks.push(
      boneTrack('thigh', 'rotation', [
        [0, 350],
        [500, 10],
      ]),
    )
    expect(codes(driven)).not.toContain('bone_spin')
  })

  it('ik_out_of_reach sees a target key between frames, whatever other tracks hold (review 2026-12-04)', () => {
    // the foot flicks 150 px out and back between two frames
    const flick = leg([
      [0, 100],
      [15, 100],
      [16, 250],
      [17, 100],
      [1000, 100],
    ])
    expect(codes(flick)).toContain('ik_out_of_reach')
    // 601 keys on a bone that has nothing to do with the leg
    flick.bones = { ...flick.bones, other: bone('other', null, 0, 0) }
    flick.boneOrder = [...flick.boneOrder!, 'other']
    flick.tracks.push(
      boneTrack(
        'other',
        'x',
        Array.from({ length: 601 }, (_, i) => [i, 0] as [number, number]),
      ),
    )
    expect(codes(flick)).toContain('ik_out_of_reach')
  })

  it('ik_out_of_reach names the span where the target is beyond the limb', () => {
    expect(
      codes(
        leg([
          [0, 100],
          [1000, 140],
        ]),
      ),
    ).toEqual([])
    // from x 100 to 300 in a second, 90 px below the hip: more than 3 px past the 100 px limb
    // once x passes about 150, after about 250 ms
    const far = leg([
      [0, 100],
      [1000, 300],
    ])
    const checks = checkAnimation(far)
    expect(checks).toEqual([
      expect.objectContaining({ code: 'ik_out_of_reach', ik: 'legIk', bone: 'foot', to: 1000 }),
    ])
    expect(checks[0]!.from).toBeGreaterThan(230)
    expect(checks[0]!.from).toBeLessThan(280)
    expect(checks[0]!.message).toMatch(/cannot reach its target "foot" from [\d.]+ to 1000 ms/)
  })

  it('redundant_keys finds keys a line or a hold already gives, and removeKeys drops them', () => {
    const box = rect('box', { x: 0, y: 0 })
    const linear: AnimTrack = {
      ...boneTrack('arm', 'rotation', [
        [0, 0],
        [500, 50],
        [1000, 100],
      ]),
    }
    // a key between two equal ones; the last key, equal to the one before, bounds the span
    const held = boneTrack('arm', 'x', [
      [0, 10],
      [400, 20],
      [700, 20],
      [1000, 20],
    ])
    const fade: AnimTrack = {
      id: 'fade',
      nodeId: 'box',
      property: 'opacity',
      keyframes: [
        { id: 'f0', time: 0, value: 1, easing: { kind: 'preset', name: 'easeInOutCubic' } },
        { id: 'f1', time: 1000, value: 0, easing: { kind: 'linear' } },
      ],
    }
    const project = makeProject({
      bones: [bone('arm', null, 10, 100, 0, 50)],
      nodes: [box],
      tracks: [linear, held, fade],
    })
    const checks = checkAnimation(project)
    expect(checks).toEqual([
      expect.objectContaining({ code: 'redundant_keys', bone: 'arm', property: 'rotation' }),
      expect.objectContaining({ code: 'redundant_keys', bone: 'arm', property: 'x' }),
    ])
    expect(JSON.parse(checks[0]!.fix!)).toEqual({
      op: 'removeKeys',
      bone: 'arm',
      property: 'rotation',
      times: [500],
    })
    expect(JSON.parse(checks[1]!.fix!)).toMatchObject({ times: [700] })
    expect(checks[0]!.message).toBe(
      '"arm" rotation has 1 key that changes nothing (at 500 ms): a straight line or the neighbouring keys already give its value',
    )
    const fixed = run(
      project,
      checks.map((check) => JSON.parse(check.fix!)),
    )
    expect(codes(fixed)).toEqual([])
  })

  it('redundant_keys leaves the keys of a held bend alone', () => {
    // a straight line through 1, −1, −1 or 1, 1, −1 would call a key idle; each is held
    const project = makeProject({
      bones: [
        bone('thigh', null, 0, 0, 0, 80),
        bone('shin', 'thigh', 80, 0, 0, 80),
        bone('foot', null, 100, 0),
      ],
      ik: [{ id: 'leg', name: 'Leg', boneIds: ['thigh', 'shin'], targetId: 'foot', bend: 1 }],
      tracks: [
        boneTrack('shin', 'ikBend', [
          [0, 1],
          [400, -1],
          [700, -1],
          [1000, 1],
        ]),
      ],
    })
    expect(codes(project)).not.toContain('redundant_keys')
  })

  it('redundant_keys never names a key that shares its time, and its fix keeps exact times (review 2026-12-03)', () => {
    const box = rect('box', { x: 0, y: 0 })
    // a jump at 500 with its second key repeated: removeKeys at 500 would take the first
    const jump = boneTrack('arm', 'x', [
      [0, 0],
      [500, 10],
      [500, 100],
      [500, 100],
      [1000, 100],
    ])
    // a key on a frame of 24 fps lies on a straight line
    const third = 1000 / 24
    const line = boneTrack('arm', 'rotation', [
      [0, 0],
      [third, third],
      [1000, 1000],
    ])
    const project = makeProject({
      bones: [bone('arm', null, 10, 100, 0, 50)],
      nodes: [box],
      tracks: [jump, line],
    })
    const checks = checkAnimation(project)
    expect(checks.map((check) => check.property)).toEqual(['rotation'])
    expect(JSON.parse(checks[0]!.fix!)).toMatchObject({ times: [third] })
    expect(checks[0]!.message).toMatch(/at 41\.67 ms/)
    const fixed = run(
      project,
      checks.map((check) => JSON.parse(check.fix!)),
    )
    expect(codes(fixed)).toEqual([])
  })

  it('redundant_keys compares the exact frame times, never rounded ones (review 2026-12-06)', () => {
    // frame 1 at 30 fps is 33.3333… ms: the middle key sets x there to 58.33; at a rounded
    // 33.333 ms it would seem to change nothing
    const key = (id: string, time: number, value: number, hold = false) => ({
      id,
      time,
      value,
      easing: hold ? ({ kind: 'hold' } as const) : ({ kind: 'linear' } as const),
    })
    const x: AnimTrack = {
      id: 'box-x',
      nodeId: 'box',
      property: 'x',
      keyframes: [key('a', 33.3333, 0, true), key('b', 33.33331, 0), key('c', 33.33335, 100)],
    }
    const project = {
      ...makeProject({ bones: [], nodes: [rect('box', {})], tracks: [x] }),
      fps: 30,
    }
    expect(codes(project)).not.toContain('redundant_keys')
  })

  it('redundant_keys stays linear on a dense track (review 2026-12-03)', () => {
    const count = 20_000
    const keys = (value: (i: number) => number) =>
      Array.from({ length: count }, (_, i) => [i, value(i)] as [number, number])
    // a zigzag (no key redundant) and a straight line (every inner key redundant)
    const zigzag = boneTrack(
      'arm',
      'rotation',
      keys((i) => i % 2),
    )
    const line = boneTrack(
      'arm',
      'x',
      keys((i) => i / 1000),
    )
    const project = {
      ...makeProject({ bones: [bone('arm', null, 10, 100, 0, 50)], tracks: [zigzag, line] }),
      duration: count,
    }
    const started = performance.now()
    const checks = checkAnimation(project)
    // Hang guard: quadratic work over 20,000 keys took 14 s; linear work (600 frames, one
    // sweep) about 0.7 s, mostly posing the frames
    expect(performance.now() - started).toBeLessThan(7000)
    expect(checks.map((check) => check.property)).toEqual(['x'])
    // runs are cut short, so most but not all of the line's inner keys are named
    expect(JSON.parse(checks[0]!.fix!).times.length).toBeGreaterThan(count * 0.9)
  })

  it('foot_slide finds a planted foot moving along the ground on a standard rig', () => {
    const walk = applied(open(PERSON), 'walk')
    expect(codes(walk)).not.toContain('foot_slide')
    // the left foot's target drifts forward 30 px a second: it slides while it stands
    const drift = {
      ...walk,
      tracks: walk.tracks.map((track) =>
        track.boneId === 'foot-l-target' && track.property === 'x'
          ? {
              ...track,
              keyframes: track.keyframes.map((key) => ({
                ...key,
                value: (key.value as number) + 0.03 * key.time,
              })),
            }
          : track,
      ),
    }
    const slides = checkAnimation(drift).filter((check) => check.code === 'foot_slide')
    expect(slides.length).toBeGreaterThan(0)
    expect(slides.every((check) => check.bone === 'foot-l')).toBe(true)
    expect(slides[0]!.message).toMatch(/"foot-l" slides [\d.]+ px along the ground from/)
    // a document without a standard rig has no feet to check
    expect(codes({ ...drift, asset: undefined })).not.toContain('foot_slide')
  })

  it('foot_slide does not count a foot far below the ground as standing (review 2026-12-03)', () => {
    const person = open(PERSON)
    // the whole figure sunk 100 px into the ground and carried 20 px forward in a second
    const tracks = Object.values(person.bones!)
      .filter((item) => item.parentId === null)
      .flatMap((item) => [
        boneTrack(item.id, 'x', [
          [0, item.x],
          [1000, item.x + 20],
        ]),
        boneTrack(item.id, 'y', [
          [0, item.y + 100],
          [1000, item.y + 100],
        ]),
      ])
    const sunk = { ...person, duration: 1000, tracks }
    expect(codes(sunk)).not.toContain('foot_slide')
    // the same move on the ground is a slide
    const level = {
      ...sunk,
      tracks: tracks.map((track) =>
        track.property === 'y'
          ? {
              ...track,
              keyframes: track.keyframes.map((key) => ({
                ...key,
                value: (key.value as number) - 100,
              })),
            }
          : track,
      ),
    }
    expect(codes(level)).toContain('foot_slide')
  })

  it('every motion of the library on the pilot assets passes the checks', () => {
    const found = new Set<string>()
    for (const text of [PERSON, DOG, CAT, FOX, GOBLIN, ACCOUNTANT]) {
      const project = open(text)
      expect(checkAnimation(project), project.name).toEqual([])
      for (const { id } of motionsFor(project)) {
        const motion = MOTIONS[project.asset!.rig]!.motions[id]!
        const result = applied({ ...project, duration: Math.max(motion.duration, 2000) }, id)
        // the motion's thinning keeps a key now and then that its neighbours give within
        // rounding (greedy, 0.1 per track); those are harmless and correctly named
        for (const check of checkAnimation(result))
          if (check.code !== 'redundant_keys')
            found.add(`${project.name} ${id}: ${check.code} ${check.ik ?? check.bone}`)
      }
    }
    // the one place the library itself lets a limb overstretch: the fox's hind legs straighten
    // a few px past their length for ~100 ms per stride of the run (a fading paw correction)
    expect([...found].sort()).toEqual([
      'Fox run: ik_out_of_reach hind-l-ik',
      'Fox run: ik_out_of_reach hind-r-ik',
    ])
  })

  it('svg_read lists the checks and a next-step hint; svg_apply reports the checks it brought in', () => {
    const far = leg([
      [0, 100],
      [1000, 300],
    ])
    const outline = describeSvgObject(far)
    expect(outline.checks).toEqual([expect.objectContaining({ code: 'ik_out_of_reach' })])
    // not when layers are asked for by id
    expect(describeSvgObject(far, { ids: ['shinPart'] }).checks).toBeUndefined()
    // at most 20, then a count
    const many = makeProject({
      bones: Array.from({ length: 25 }, (_, i) => bone(`b${i}`, null, i, 0, 0, 10)),
      tracks: Array.from({ length: 25 }, (_, i) =>
        boneTrack(`b${i}`, 'rotation', [
          [0, 0],
          [500, 5],
          [1000, 10],
        ]),
      ),
    })
    const listed = describeSvgObject(many)
    expect(listed.checks).toHaveLength(20)
    expect(listed.checksMore).toBe(5)

    // bones with nothing attached: attach; IK with an unkeyed target: key it
    const bare = makeProject({ bones: [bone('arm', null, 0, 0, 0, 50)], nodes: [rect('box', {})] })
    expect(describeSvgObject(bare).hint).toMatch(
      /attach the parts, e\.g\. \{"op":"attach","ids":\["box"\],"bone":"arm"\}$/,
    )
    const rigged = { ...leg([[0, 100]]), tracks: [] }
    const hint = describeSvgObject(rigged).hint as string
    expect(hint).toMatch(/key a target to move its limb, e\.g\. \{"op":"setKeys","bone":"foot"/)
    expect(codes(run(rigged, [JSON.parse(hint.slice(hint.indexOf('{')))]))).toEqual([])
    expect(describeSvgObject(far).hint).toBeUndefined()

    // svg_apply: only what the batch brought in
    const before = leg([
      [0, 100],
      [1000, 140],
    ])
    const after = run(before, [
      { op: 'setKeys', bone: 'foot', property: 'x', keys: [{ time: 1000, value: 300 }] },
    ])
    expect(newChecks(before, after)).toEqual([expect.objectContaining({ code: 'ik_out_of_reach' })])
    expect(newChecks(after, run(after, [{ op: 'setTiming', fps: 24 }]))).toEqual([])
  })
})
