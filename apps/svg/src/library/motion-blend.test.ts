// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-asset-library.md, 10 (Motion library: Earlier motions and Blending).
import { describe, expect, it } from 'vitest'
import { applySvgOpsWith } from '../agent/svg-ops'
import { boneAnimation } from '../bones/bake'
import { boneWorldMatrices, poseAt, setupPose } from '../bones/pose'
import { boneTrack } from '../bones/testing'
import { exportLottie } from '../io/lottie-export'
import { readSvgFile } from '../io/svg-file'
import type { Matrix } from '../model/geometry'
import type { Project } from '../model/types'
import { newTrack } from '../store/track-commands'
import { RIGS } from './index'
import { applyMotion, motionsFor, spreadDrops } from './motion'
import type { MotionBlend } from './motion-blend'
import { COIN, DOG, PERSON } from './testing'

const open = (text: string) => readSvgFile(text, 'asset.svg').project

function applied(project: Project, motionId: string, at = 0, blend?: MotionBlend) {
  let count = 0
  return applyMotion(project, motionId, at, () => `${motionId}${at}-${(count += 1)}`, blend)
}

const worlds = (project: Project, time: number) => boneWorldMatrices(project, poseAt(project, time))

/** Every frame time of the document. */
const frames = (project: Project) =>
  Array.from(
    { length: Math.floor((project.duration * project.fps) / 1000) + 1 },
    (_, i) => (i * 1000) / project.fps,
  )

const distance = (a: Matrix, b: Matrix) => Math.hypot(a.e - b.e, a.f - b.f)
const angle = (m: Matrix) => (Math.atan2(m.b, m.a) * 180) / Math.PI
const turn = (degrees: number) => degrees - 360 * Math.round(degrees / 360)
const tracksOf = (project: Project, ids: string[]) =>
  project.tracks.filter((track) => track.boneId && ids.includes(track.boneId))

const LEGS = ['root', 'hips', 'thigh-l', 'shin-l', 'foot-l', 'thigh-r', 'shin-r', 'foot-r']
const LEG_TARGETS = ['foot-l-target', 'foot-r-target']

/** A limb's tip (the end of its last bone) from its target, in px, worst over the frames from `from`. */
function worstReach(project: Project, limb: [string, string], from = 0) {
  let worst = 0
  for (const t of frames(project).filter((time) => time >= from)) {
    const world = worlds(project, t)
    const last = world.get(limb[0])!
    const length = project.bones![limb[0]].length
    const tip = { e: last.a * length + last.e, f: last.b * length + last.f } as Matrix
    worst = Math.max(worst, distance(tip, world.get(limb[1])!))
  }
  return worst
}

describe('motion blending', () => {
  it('the rig files name upperBody and lowerBody masks of their own bones', () => {
    for (const rig of Object.values(RIGS)) {
      const { upperBody, lowerBody } = rig.masks!
      for (const id of [...upperBody, ...lowerBody]) expect(rig.bones[id], id).toBeDefined()
      expect(upperBody.filter((id) => lowerBody.includes(id))).toEqual([])
      // together they are the whole rig
      expect([...upperBody, ...lowerBody].sort()).toEqual(Object.keys(rig.bones).sort())
    }
  })

  it('a motion after a walk stands where the walk stopped and does not bob', () => {
    const walk = applied(open(PERSON), 'walk')
    const wave = applied(walk, 'wave', 1000)
    // the wave alone: its hips only come down to its straight legs
    const alone = applied(open(PERSON), 'wave', 1000)
    const stop = poseAt(walk, 1000).root.x
    for (const t of frames(wave).filter((time) => time >= 1000)) {
      const pose = poseAt(wave, t)
      expect(Math.abs(pose.root.x - stop), `root at ${t}`).toBeLessThan(0.11)
      expect(Math.abs(pose.hips.y - poseAt(alone, t).hips.y), `hips at ${t}`).toBeLessThan(0.11)
      // the feet stand under the body, not where the walk would have gone
      const world = worlds(wave, t)
      for (const target of LEG_TARGETS)
        expect(Math.abs(world.get(target)!.e - world.get('root')!.e)).toBeLessThan(150)
    }
  })

  it('an upper-body wave over a walk leaves the feet, legs, hips and root exactly as they were', () => {
    const walk = applied(open(PERSON), 'walk')
    const wave = applied(walk, 'wave', 500, { mask: 'upperBody' })
    expect(tracksOf(wave, [...LEGS, ...LEG_TARGETS])).toEqual(
      tracksOf(walk, [...LEGS, ...LEG_TARGETS]),
    )
    expect(wave.ik).toEqual(walk.ik)
    let waved = 0
    for (const t of frames(wave)) {
      const before = worlds(walk, t)
      const after = worlds(wave, t)
      for (const id of [...LEGS, ...LEG_TARGETS]) {
        expect(distance(after.get(id)!, before.get(id)!), `${id} at ${t}`).toBeLessThan(1e-9)
        expect(Math.abs(turn(angle(after.get(id)!) - angle(before.get(id)!)))).toBeLessThan(1e-9)
      }
      waved = Math.max(waved, distance(after.get('hand-r')!, before.get('hand-r')!))
    }
    // the wave is there, and from its start its arms stay on the walking body (each target at
    // its hand)
    expect(waved).toBeGreaterThan(50)
    expect(worstReach(wave, ['forearm-r', 'hand-r-target'], 500)).toBeLessThan(1)
    expect(worstReach(wave, ['forearm-l', 'hand-l-target'], 500)).toBeLessThan(1)
  })

  it('a lower-body walk under a wave keeps the wave and carries the arms along', () => {
    const wave = applied(open(PERSON), 'wave')
    const both = applied(wave, 'walk', 0, { mask: 'lowerBody' })
    const upper = ['spine', 'chest', 'neck', 'head', 'hand-l', 'hand-r']
    expect(tracksOf(both, upper)).toEqual(tracksOf(wave, upper))
    // it walks
    expect(poseAt(both, both.duration).root.x).toBeGreaterThan(poseAt(both, 0).root.x + 500)
    for (const t of frames(both)) {
      const before = poseAt(wave, t)
      const after = poseAt(both, t)
      // the arms bend as the wave bends them, relative to the chest
      for (const id of ['upper-arm-r', 'forearm-r', 'upper-arm-l', 'forearm-l'])
        expect(
          Math.abs(turn(after[id].rotation - before[id].rotation)),
          `${id} at ${t}`,
        ).toBeLessThan(0.5)
    }
    expect(worstReach(both, ['forearm-r', 'hand-r-target'])).toBeLessThan(1)
  })

  it('a crossfade starts at the base, ends at the motion and never flips a bone between frames', () => {
    const walk = applied(open(PERSON), 'walk')
    const plain = applied(walk, 'wave', 1000)
    const faded = applied(walk, 'wave', 1000, { crossfade: 400 })
    const ids = Object.keys(walk.bones!)
    // at the start: the walk
    const start = { base: worlds(walk, 1000), faded: worlds(faded, 1000) }
    for (const id of ids)
      expect(distance(start.faded.get(id)!, start.base.get(id)!), id).toBeLessThan(0.5)
    // after the window: the wave, where the character stands
    for (const t of frames(faded).filter((time) => time >= 1400)) {
      const a = worlds(plain, t)
      const b = worlds(faded, t)
      const [ra, rb] = [a.get('root')!, b.get('root')!]
      for (const id of ids) {
        const pa = a.get(id)!
        const pb = b.get(id)!
        const gap = Math.hypot(pa.e - ra.e - (pb.e - rb.e), pa.f - ra.f - (pb.f - rb.f))
        expect(gap, `${id} at ${t}`).toBeLessThan(1)
      }
    }
    // in between, the root slows down without going back
    const roots = frames(faded)
      .filter((time) => time >= 1000 && time <= 1400)
      .map((time) => poseAt(faded, time).root.x)
    for (let i = 1; i < roots.length; i += 1)
      expect(roots[i]).toBeGreaterThanOrEqual(roots[i - 1] - 0.11)

    // a half-weight wave over a run never flips an arm between frames, where the two are far
    // apart (each source moves it a few degrees a frame)
    const run = applied(open(PERSON), 'run')
    const mixed = applied(run, 'wave', 0, { mask: 'upperBody', weight: 0.5 })
    const arm = frames(mixed).map((t) => poseAt(mixed, t)['upper-arm-r'].rotation)
    for (let i = 1; i < arm.length; i += 1)
      expect(Math.abs(arm[i] - arm[i - 1]), `frame ${i}`).toBeLessThan(30)
  })

  it('a motion keeps the stretch of the bones it moves and starts a crossfade where they are', () => {
    const still = open(PERSON)
    const stretch = boneTrack('forearm-l', 'scaleX', [[0, 2]])
    const base = { ...still, duration: 2000, tracks: [stretch] }
    const waved = applied(base, 'wave', 0, { crossfade: 300 })
    expect(waved.tracks).toContainEqual(stretch)
    const [a, b] = [worlds(base, 0), worlds(waved, 0)]
    for (const id of ['hand-l', 'hand-l-target'])
      expect(distance(a.get(id)!, b.get(id)!), id).toBeLessThan(0.5)
  })

  it('a once motion with a crossfade blends back to the base before its end', () => {
    const walk = applied({ ...open(PERSON), duration: 6000 }, 'walk')
    const wave = applied(walk, 'wave', 1000, { mask: 'upperBody', crossfade: 300 })
    expect(wave.duration).toBe(6000)
    /** the hand from the root (the walk carries both along) */
    const hand = (project: Project, t: number) => {
      const world = worlds(project, t)
      const [a, b] = [world.get('hand-r')!, world.get('root')!]
      return { ...a, e: a.e - b.e, f: a.f - b.f }
    }
    expect(distance(hand(wave, 2000), hand(walk, 2000))).toBeGreaterThan(50)
    for (const t of [1000, 3400, 3500, 4000])
      expect(distance(hand(wave, t), hand(walk, t)), `at ${t}`).toBeLessThan(1)
    // no jump at the end, where the wave alone snaps back to the walk
    const snapped = applied(walk, 'wave', 1000, { mask: 'upperBody' })
    const jump = (project: Project) =>
      distance(hand(project, 3400), hand(project, 3400 + 1000 / 30))
    expect(jump(snapped)).toBeGreaterThan(50)
    expect(jump(wave)).toBeLessThan(10)
    let fastest = 0
    for (let t = 3100; t <= 3500; t += 1000 / wave.fps)
      fastest = Math.max(fastest, distance(hand(wave, t), hand(wave, t + 1000 / wave.fps)))
    expect(fastest).toBeLessThan(60)
  })

  it('an additive idle over a walk adds its offsets times the weight and keeps the feet planted', () => {
    const person = open(PERSON)
    const walk = applied(person, 'walk')
    const idle = applied(person, 'idle', 0)
    const layered = applied(walk, 'idle', 0, { additive: true, weight: 0.5 })
    const setup = setupPose(person)
    for (const t of frames(layered)) {
      const base = poseAt(walk, t)
      const alone = poseAt(idle, t)
      const result = poseAt(layered, t)
      for (const id of ['head', 'chest', 'spine']) {
        const wanted = base[id].rotation + 0.5 * (alone[id].rotation - setup[id].rotation)
        expect(Math.abs(turn(result[id].rotation - wanted)), `${id} at ${t}`).toBeLessThan(0.15)
      }
      const lift = base.hips.y + 0.5 * (alone.hips.y - setup.hips.y)
      expect(Math.abs(result.hips.y - lift), `hips at ${t}`).toBeLessThan(0.15)
      // the travel is the walk's; each foot (ankle and toe) stays where the walk put it
      expect(Math.abs(result.root.x - base.root.x)).toBeLessThan(1e-9)
      const before = worlds(walk, t)
      const after = worlds(layered, t)
      for (const foot of ['foot-l', 'foot-r']) {
        const length = person.bones![foot].length
        const tip = (m: Matrix) => ({ x: m.a * length + m.e, y: m.b * length + m.f })
        const [a, b] = [tip(before.get(foot)!), tip(after.get(foot)!)]
        expect(distance(after.get(foot)!, before.get(foot)!), `${foot} at ${t}`).toBeLessThan(0.5)
        expect(Math.hypot(a.x - b.x, a.y - b.y), `${foot} toe at ${t}`).toBeLessThan(0.5)
      }
    }
    // weight 0 changes nothing that plays
    const none = applied(walk, 'idle', 0, { additive: true, weight: 0 })
    for (const t of [0, 700, 1900])
      for (const [id, m] of worlds(walk, t))
        expect(distance(worlds(none, t).get(id)!, m)).toBeLessThan(0.2)
  })

  it('an additive idle on a walking dog keeps its paws planted', () => {
    const walk = applied(open(DOG), 'walk')
    const layered = applied(walk, 'idle', 0, { additive: true })
    for (const t of frames(layered))
      for (const paw of ['paw-front-l', 'paw-front-r', 'paw-hind-l', 'paw-hind-r'])
        expect(distance(worlds(layered, t).get(paw)!, worlds(walk, t).get(paw)!)).toBeLessThan(0.5)
  })

  it('the exported bone animation of a blended result matches the sampler', () => {
    const walk = applied(open(PERSON), 'walk')
    const project = applied(
      applied(walk, 'wave', 500, { mask: 'upperBody', crossfade: 300 }),
      'idle',
      0,
      {
        additive: true,
        weight: 0.6,
      },
    )
    type Prop = { a: number; k: unknown; s?: boolean; x?: Prop; y?: Prop }
    type Key = { t: number; s: number[]; h?: number }
    const lottie = exportLottie(project).lottie as unknown as {
      fr: number
      layers: { mn?: string; nm: string; ks: { p: Prop; r: Prop } }[]
    }
    /** a property's value at `frame`: linear between its keys (the blend writes linear keys) */
    const at = (prop: Prop, frame: number, index: number): number => {
      if (!prop.a) return Array.isArray(prop.k) ? (prop.k as number[])[index] : (prop.k as number)
      const keys = prop.k as Key[]
      expect(keys.every((key) => !key.h)).toBe(true)
      if (frame <= keys[0].t) return keys[0].s[index]
      const next = keys.findIndex((key) => key.t >= frame)
      if (next < 0) return keys.at(-1)!.s[index]
      const [a, b] = [keys[next - 1], keys[next]]
      return a.s[index] + ((b.s[index] - a.s[index]) * (frame - a.t)) / (b.t - a.t)
    }
    const byName = new Map(Object.values(project.bones!).map((bone) => [bone.name, bone.id]))
    const bones = lottie.layers.filter((layer) => layer.mn === 'gladoffice:bone')
    expect(bones).toHaveLength(Object.keys(project.bones!).length)
    for (const t of frames(project)) {
      const pose = poseAt(project, t)
      const frame = (t * lottie.fr) / 1000
      for (const layer of bones) {
        const local = pose[byName.get(layer.nm)!]
        const { p, r } = layer.ks
        const x = p.s ? at(p.x!, frame, 0) : at(p, frame, 0)
        const y = p.s ? at(p.y!, frame, 0) : at(p, frame, 1)
        expect(Math.abs(x - local.x), `${layer.nm} x at ${t}`).toBeLessThan(0.02)
        expect(Math.abs(y - local.y), `${layer.nm} y at ${t}`).toBeLessThan(0.02)
        expect(
          Math.abs(turn(at(r, frame, 0) - local.rotation)),
          `${layer.nm} at ${t}`,
        ).toBeLessThan(0.06)
      }
    }
  })

  it('a blend keeps what plays after it, a one-leg mask on the body and a wheel on the travel', () => {
    const person = open(PERSON)
    const setup = person.bones!.head.rotation
    // a held head after a hand-back still holds until its next key
    const held = {
      ...newTrack('head-hold', { boneId: 'head' }, 'rotation'),
      keyframes: [
        { id: 'h0', time: 0, value: setup, easing: { kind: 'hold' as const } },
        { id: 'h1', time: 5000, value: setup + 90, easing: { kind: 'linear' as const } },
      ],
    }
    const base = { ...person, duration: 6000, tracks: [held] }
    const waved = applied(base, 'wave', 1000, { mask: ['head'], crossfade: 300 })
    for (const t of [3500, 4000, 4900])
      expect(Math.abs(turn(poseAt(waved, t).head.rotation - setup)), `at ${t}`).toBeLessThan(0.5)
    // one leg walks where the body stands: its foot stays within reach
    expect(
      worstReach(applied(person, 'walk', 0, { mask: ['shin-r'] }), ['shin-r', 'foot-r-target']),
    ).toBeLessThan(1)
    // a replace at weight 0 changes nothing that plays, before it or in it
    const none = applied(person, 'wave', 1000, { weight: 0 })
    for (const t of [0, 500, 1500])
      for (const [id, m] of worlds(person, t))
        expect(distance(worlds(none, t).get(id)!, m), `${id} at ${t}`).toBeLessThan(0.5)
    // nor does a crossfade before it ends
    const faded = applied(person, 'wave', 1000, { mask: ['forearm-r'], crossfade: 400 })
    for (const t of [0, 1000])
      for (const [id, m] of worlds(person, t))
        expect(distance(worlds(faded, t).get(id)!, m), `${id} at ${t}`).toBeLessThan(0.5)
    // a root lowered by earlier keys is written halfway back to the setup at half weight
    const lowered = {
      ...newTrack('root-y', { boneId: 'root' }, 'y'),
      keyframes: [0, 3000].map((time, i) => ({
        id: `r${i}`,
        time,
        value: person.bones!.root.y + 150,
        easing: { kind: 'linear' as const },
      })),
    }
    const raised = applied({ ...person, tracks: [lowered] }, 'wave', 0, { weight: 0.5 })
    expect(poseAt(raised, 1500).root.y).toBeCloseTo(person.bones!.root.y + 75, 0)
    // a root turned by earlier keys stays turned (its rotation is not written), and the body
    // hangs from it as it plays: each hand's target at its hand
    const tilt = {
      ...newTrack('root-r', { boneId: 'root' }, 'rotation'),
      keyframes: [0, 3000].map((time, i) => ({
        id: `t${i}`,
        time,
        value: person.bones!.root.rotation + 30,
        easing: { kind: 'linear' as const },
      })),
    }
    const tilted = applied({ ...person, tracks: [tilt] }, 'wave', 0, { weight: 0.5 })
    expect(poseAt(tilted, 1000).root.rotation).toBeCloseTo(person.bones!.root.rotation + 30, 5)
    expect(worstReach(tilted, ['forearm-r', 'hand-r-target'])).toBeLessThan(1)
    // a ball on the root rolls by the root's travel at half weight, and stops when the root does
    const ball = open(
      PERSON.replace(
        '"bones":{',
        '"bones":{"x-ball":{"parent":"root","pivot":[700,900],"tip":[740,900]},',
      ).replace(
        '</svg>',
        '<g data-gladoffice-bone="x-ball"><circle cx="700" cy="900" r="40" fill="#E47869"/></g></svg>',
      ),
    )
    const half = applied(ball, 'walk', 0, { weight: 0.5 })
    for (const t of [250, 1000, 2000]) {
      const travel = poseAt(half, t).root.x - poseAt(ball, t).root.x
      expect(poseAt(half, t)['x-ball'].rotation, `at ${t}`).toBeCloseTo(
        ((travel / 40) * 180) / Math.PI,
        0,
      )
    }
    const stood = applied(applied(ball, 'walk'), 'wave', 1000)
    const roll = poseAt(stood, 1000)['x-ball'].rotation
    for (const t of [1500, 2500]) expect(poseAt(stood, t)['x-ball'].rotation).toBeCloseTo(roll, 0)
    // a ball's own spin plays on under a walk at weight 0
    const spin = {
      ...newTrack('spin', { boneId: 'x-ball' }, 'rotation'),
      keyframes: [0, 3000].map((time, i) => ({
        id: `s${i}`,
        time,
        value: i * 270,
        easing: { kind: 'linear' as const },
      })),
    }
    const spun = applied({ ...ball, tracks: [spin] }, 'walk', 0, { weight: 0 })
    expect(poseAt(spun, 1000)['x-ball'].rotation).toBeCloseTo(90, 0)
    // with a crossfade it slows to a stop with the root, never turning back
    const slowed = applied(applied(ball, 'walk'), 'wave', 1000, { crossfade: 300 })
    const turns = frames(slowed).map((t) => poseAt(slowed, t)['x-ball'].rotation)
    for (let i = 1; i < turns.length; i += 1) expect(turns[i]).toBeGreaterThan(turns[i - 1] - 0.1)
  })

  it('applyMotion op: applies, blends and refuses what it cannot do', () => {
    const person = open(PERSON)
    const run = (project: Project, ops: unknown[]) => applySvgOpsWith(project, ops)
    const walk = run(person, [{ op: 'applyMotion', motion: 'walk' }])
    if ('failure' in walk) throw new Error(JSON.stringify(walk.failure))
    // what the Motion menu writes, the ids aside
    const shape = (project: Project) =>
      project.tracks.map((track) => [
        track.boneId,
        track.property,
        track.keyframes.map((key) => [key.time, key.value]),
      ])
    expect(shape(walk.project)).toEqual(shape(applied(person, 'walk')))
    const ops = [{ op: 'applyMotion', motion: 'wave', at: 500, mask: 'upperBody', crossfade: 300 }]
    const wave = run(walk.project, ops)
    if ('failure' in wave) throw new Error(JSON.stringify(wave.failure))
    expect(tracksOf(wave.project, LEGS)).toEqual(tracksOf(walk.project, LEGS))
    // an explicit bone list works like a group
    const listed = run(walk.project, [
      {
        ...ops[0],
        mask: [
          'spine',
          'chest',
          'neck',
          'head',
          'upper-arm-l',
          'forearm-l',
          'hand-l',
          'upper-arm-r',
          'forearm-r',
          'hand-r',
        ],
      },
    ])
    if ('failure' in listed) throw new Error(JSON.stringify(listed.failure))
    expect(poseAt(listed.project, 1500)).toEqual(poseAt(wave.project, 1500))
    const refused = (project: Project, op: Record<string, unknown>) => {
      const result = run(project, [{ op: 'applyMotion', ...op }])
      expect('failure' in result, JSON.stringify(op)).toBe(true)
      return 'failure' in result ? JSON.stringify(result.failure) : ''
    }
    expect(refused(person, { motion: 'wlak' })).toContain('walk')
    expect(refused(person, { motion: 'walk', mask: 'upperBod' })).toContain('upperBody')
    expect(refused(person, { motion: 'walk', mask: ['hed'] })).toContain('head')
    expect(refused(person, { motion: 'walk', mask: ['constructor'] })).toContain('not a bone')
    const plain = { ...person, asset: undefined }
    expect(refused(plain, { motion: 'walk' })).toContain('rig')
    // a pixel asset plays its clips, unblended
    const coin = open(COIN)
    const clip = motionsFor(coin)[0].id
    expect('failure' in run(coin, [{ op: 'applyMotion', motion: clip }])).toBe(false)
    expect(refused(coin, { motion: clip, crossfade: 100 })).toContain('clips')
  })

  it('an additive or partial motion leaves keyed Mix and Bend unchanged and the bake plays as the sampler', () => {
    const person = applied(open(PERSON), 'walk')
    const arm = person.ik!.find((ik) => ik.id === 'arm-r-ik')!
    const end = arm.boneIds.at(-1)!
    const bendTrack = {
      ...newTrack('bend', { boneId: end }, 'ikBend'),
      keyframes: [0, 600].map((time, i) => ({
        id: `b${i}`,
        time,
        value: i ? -arm.bend : arm.bend,
        easing: { kind: 'linear' as const },
      })),
    }
    const mixTrack = {
      ...newTrack('mix', { boneId: end }, 'ikMix'),
      keyframes: [0, 800].map((time, i) => ({
        id: `m${i}`,
        time,
        value: i ? 1 : 0.2,
        easing: { kind: 'linear' as const },
      })),
    }
    const keyed: Project = { ...person, tracks: [...person.tracks, bendTrack, mixTrack] }
    for (const blend of [{ additive: true, weight: 0.6 }, { weight: 0.5 }] as MotionBlend[]) {
      const project = applied(keyed, 'wave', 200, blend)
      expect(project.ik!.find((ik) => ik.id === arm.id)).toEqual(arm)
      expect(project.tracks.find((t) => t.boneId === end && t.property === 'ikBend')).toEqual(
        bendTrack,
      )
      expect(project.tracks.filter((t) => t.property === 'ikMix')).toEqual([mixTrack])
      for (const id of arm.boneIds) {
        const animation = boneAnimation(project, id, {
          fps: project.fps,
          durationMs: project.duration,
        })
        if (animation.kind !== 'baked') throw new Error(`${id} is not baked`)
        for (const sample of animation.samples)
          expect(
            Math.abs(turn(sample.rotation - poseAt(project, sample.timeMs)[id].rotation)),
            `${id} at ${sample.timeMs}`,
          ).toBeLessThan(0.1)
      }
    }
  })
})

describe('the body lowered for a planted leg', () => {
  it("spreads each frame's drop to the frames within its width, weighing only those", () => {
    const times = Array.from({ length: 18_000 }, (_, i) => (i * 1000) / 30)
    const need = times.map((_, i) => (i % 97 === 0 ? 1 + (i % 5) : 0))
    let reads = 0
    const counted = new Proxy(need, {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) reads += 1
        return Reflect.get(target, property, receiver)
      },
    })
    const width = 1000
    const extra = spreadDrops(counted, times, width)
    // a 10-minute loop at 30 fps: every frame was weighed against all 18,000
    expect(reads).toBeLessThan(100 * times.length)
    const naive = (i: number) =>
      Math.max(0, ...need.map((n, j) => n * (1 - Math.abs(times[j] - times[i]) / width)))
    for (const i of [0, 1, 96, 97, 120, 9000, 17_999]) expect(extra[i]).toBeCloseTo(naive(i), 12)
  })
})
