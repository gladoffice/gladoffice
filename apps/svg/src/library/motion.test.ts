// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-asset-library.md, 10 (Motion library).
import { describe, expect, it } from 'vitest'
import { boneWorldMatrices, poseAt, setupPose } from '../bones/pose'
import { applyMatrix, invertMatrix, multiplyMatrices } from '../model/geometry'
import { readSvgFile } from '../io/svg-file'
import type { Project } from '../model/types'
import { Editor } from '../store/editor.svelte'
import { MOTIONS, type Motion } from './index'
import { ApplyMotionCommand, applyMotion, drawnOutline, motionsFor, rootTravel } from './motion'
import { ACCOUNTANT, CAT, DOG, FOX, GOBLIN, PERSON } from './testing'

const open = (text: string) => readSvgFile(text, 'asset.svg').project

function applied(project: Project, motionId: string, at = 0) {
  let count = 0
  return applyMotion(project, motionId, at, () => `k${(count += 1)}`)
}

/** A bone's origin (or tip) in artboard space at `time`. */
function pointAt(project: Project, boneId: string, time: number, tip = false) {
  const world = boneWorldMatrices(project, poseAt(project, time)).get(boneId)!
  const length = tip ? project.bones![boneId].length : 0
  return { x: world.a * length + world.e, y: world.b * length + world.f }
}

const spread = (values: number[]) => Math.max(...values) - Math.min(...values)

/** The dog's own values that read right on its knee-back hind legs (svg-asset-library.md, 6). */
const DOG_SIT = {
  body: -24,
  'body.y': 0.26,
  'upper-front-l': 0,
  'upper-front-r': 0,
  'lower-front-l': 47,
  'lower-front-r': 47,
  'paw-front-l': -38,
  'paw-front-r': -38,
  'upper-hind-l': -79,
  'upper-hind-r': -79,
  'lower-hind-l': -141,
  'lower-hind-r': -141,
  'paw-hind-l': -136,
  'paw-hind-r': -136,
  neck: 10,
}

const FEET = ['foot-l', 'foot-r']
const PAWS = ['paw-front-l', 'paw-front-r', 'paw-hind-l', 'paw-hind-r']

/** One cycle (or the whole once motion) of `motionId`, sampled at the document's fps. */
function cycle(project: Project, motionId: string) {
  const motion = MOTIONS[project.asset!.rig].motions[motionId]
  const result = applied({ ...project, duration: motion.duration }, motionId)
  const step = 1000 / result.fps
  const times = Array.from({ length: Math.round(motion.duration / step) + 1 }, (_, i) =>
    Math.min(motion.duration, i * step),
  )
  return { motion, result, times }
}

/** The lowest drawn point of a foot at `time` (the drawing moves with its bone). */
function drawnLowest(project: Project, foot: string, time: number) {
  const { points, pad } = drawnOutline(project, foot)
  const setup = boneWorldMatrices(project, setupPose(project)).get(foot)!
  const now = boneWorldMatrices(project, poseAt(project, time)).get(foot)!
  const inverse = invertMatrix(setup)!
  const delta = multiplyMatrices(now, inverse)
  return Math.max(...points.map((point) => applyMatrix(delta, point).y)) + pad
}

/** The ground a foot stands on (the root's pivot), or its drawn sole when drawn below it. */
const floorOf = (project: Project, foot: string) =>
  Math.max(
    pointAt({ ...project, tracks: [] }, 'root', 0).y,
    drawnLowest({ ...project, tracks: [] }, foot, 0),
  )

/** Feet planted at `time`: listed by the keys on both sides, and not at a key itself. */
function plantedAt(motion: Motion, time: number): Set<string> {
  const keys = motion.keys.flatMap((key) => {
    const contact = key.contact ?? []
    const swap = (id: string) => id.replace(/-([lr])$/, (_, s) => (s === 'l' ? '-r' : '-l'))
    return motion.mirror
      ? [
          { time: key.time, contact },
          { time: key.time + motion.duration / 2, contact: contact.map(swap) },
        ]
      : [{ time: key.time, contact }]
  })
  keys.sort((a, b) => a.time - b.time)
  if (motion.loop) keys.push({ ...keys[0], time: keys[0].time + motion.duration })
  const index = keys.findIndex((key, i) => i + 1 < keys.length && keys[i + 1].time > time)
  if (index < 0) return new Set()
  const [from, to] = [keys[index], keys[index + 1]]
  if (time - from.time < 1 || to.time - time < 1) return new Set()
  return new Set(from.contact.filter((foot) => to.contact.includes(foot)))
}

describe('motion library', () => {
  it("the Motion menu offers the rig's motions for the asset's view", () => {
    const person = open(PERSON)
    expect(motionsFor(person).map((entry) => entry.id)).toEqual([
      'idle',
      'walk',
      'run',
      'wave',
      'sit',
      'jump',
      'talk',
    ])
    const front = { ...person, asset: { ...person.asset!, view: 'front' } }
    expect(motionsFor(front).map((entry) => entry.id)).toEqual(['idle', 'wave', 'talk'])
    expect(motionsFor(open(DOG)).map((entry) => entry.id)).toEqual(['idle', 'walk', 'run', 'sit'])
    expect(motionsFor({ ...person, asset: undefined })).toEqual([])
  })

  it('a standard walk applies to every humanoid in the pilot', () => {
    const before = open(PERSON)
    const project = applied(before, 'walk')
    // loops to the document's end
    expect(project.duration).toBe(before.duration)
    // limbs in an IK chain move through their targets, never through rotation keys
    const keyed = new Set(project.tracks.map((track) => `${track.boneId}.${track.property}`))
    for (const id of ['thigh-r', 'shin-r', 'upper-arm-l', 'forearm-l'])
      expect(keyed.has(`${id}.rotation`)).toBe(false)
    for (const id of ['foot-r-target.x', 'hand-l-target.y', 'foot-r.rotation', 'hips.y', 'root.x'])
      expect(keyed.has(id)).toBe(true)
    // it travels forward
    expect(pointAt(project, 'root', 2000).x).toBeGreaterThan(pointAt(project, 'root', 0).x + 1000)
    // a foot flat on the ground does not slide, and no foot goes below the ground
    const times = (from: number, to: number) =>
      Array.from({ length: 11 }, (_, i) => from + ((to - from) * i) / 10)
    for (const [foot, from, to] of [
      ['foot-r', 1150, 1250],
      ['foot-l', 1650, 1750],
    ] as const) {
      expect(spread(times(from, to).map((t) => pointAt(project, foot, t).x))).toBeLessThan(3)
    }
    for (let t = 0; t <= project.duration; t += 25) {
      for (const foot of ['foot-l', 'foot-r']) {
        expect(pointAt(project, foot, t).y).toBeLessThan(940)
        expect(pointAt(project, foot, t, true).y).toBeLessThan(941)
      }
    }
  })

  it('a travelling motion shifted by its root travel stays in place with its feet on its legs', () => {
    for (const text of [PERSON, DOG]) {
      const before = open(text)
      expect(rootTravel(before)).toBeNull()
      expect(rootTravel(applied(before, 'idle'))).toBeNull()
      const project = applied(before, 'walk')
      const travel = rootTravel(project)!
      expect(travel(0)).toBe(0)
      expect(travel(project.duration)).toBeGreaterThan(project.width / 2)
      const ids = Object.keys(project.bones!)
      const inPlace = (id: string, t: number, tip = false) => {
        const point = pointAt(project, id, t, tip)
        return { x: point.x - travel(t), y: point.y }
      }
      const root0 = inPlace('root', 0)
      let worst = 0
      for (let t = 0; t <= project.duration; t += 1000 / project.fps) {
        // the root stays where it starts; as drawn it walks away
        expect(Math.abs(inPlace('root', t).x - root0.x)).toBeLessThan(0.01)
        // every bone stays on the artboard, the IK targets with the legs they drive
        for (const id of ids) {
          const point = inPlace(id, t)
          expect(point.x).toBeGreaterThan(0)
          expect(point.x).toBeLessThan(project.width)
        }
        for (const constraint of project.ik ?? []) {
          const last = constraint.boneIds.at(-1)!
          const tip = inPlace(last, t, true)
          const target = inPlace(constraint.targetId, t)
          worst = Math.max(worst, Math.hypot(tip.x - target.x, tip.y - target.y))
        }
      }
      // as close as the motion puts them (a stretched leg falls a little short of its target)
      expect(worst).toBeLessThan(5)
      expect(
        Math.max(...ids.map((id) => pointAt(project, id, project.duration).x)),
      ).toBeGreaterThan(project.width)
    }
  })

  it('every motion of both rigs applies at the playhead and gives finite poses', () => {
    for (const text of [PERSON, DOG]) {
      const project = open(text)
      for (const { id, motion } of motionsFor(project)) {
        const result = applied(project, id, 500)
        expect(result.duration).toBeGreaterThanOrEqual(500 + motion!.duration)
        expect(Math.min(...result.tracks.flatMap((t) => t.keyframes.map((k) => k.time)))).toBe(500)
        for (let t = 500; t <= result.duration; t += 100) {
          for (const local of Object.values(poseAt(result, t)))
            expect([local.x, local.y, local.rotation].every(Number.isFinite)).toBe(true)
        }
      }
    }
    expect(Object.keys(MOTIONS['humanoid-v1'].motions)).toHaveLength(7)
  })

  it("a humanoid's drawn feet never go below the ground (toe-off rolls over the drawn toe)", () => {
    for (const text of [PERSON, GOBLIN, ACCOUNTANT]) {
      const project = open(text)
      for (const id of ['walk', 'run', 'jump']) {
        const { result, times } = cycle(project, id)
        for (const foot of FEET) {
          const floor = floorOf(project, foot)
          const worst = Math.max(...times.map((t) => drawnLowest(result, foot, t) - floor))
          expect.soft(worst, `${project.asset!.id} ${id} ${foot}`).toBeLessThan(1.5)
        }
      }
    }
  })

  it("a quadruped's planted paws stand on the ground (the body lowers to the reach of its legs)", () => {
    for (const text of [DOG, CAT, FOX]) {
      const project = open(text)
      for (const id of ['walk', 'run']) {
        const { motion, result, times } = cycle(project, id)
        let floats = 0
        let sinks = 0
        let short = 0
        for (const t of times) {
          for (const paw of plantedAt(motion, t)) {
            const gap = floorOf(project, paw) - drawnLowest(result, paw, t)
            floats = Math.max(floats, gap)
            sinks = Math.max(sinks, -gap)
          }
          // each leg reaches its target: no straight leg left short of the ground
          for (const constraint of result.ik ?? []) {
            if (!PAWS.some((paw) => result.bones![paw].parentId === constraint.boneIds[1])) continue
            const last = constraint.boneIds.at(-1)!
            const tip = pointAt(result, last, t, true)
            const target = pointAt(result, constraint.targetId, t)
            const planted = PAWS.some(
              (paw) => result.bones![paw].parentId === last && plantedAt(motion, t).has(paw),
            )
            if (planted) short = Math.max(short, Math.hypot(tip.x - target.x, tip.y - target.y))
          }
        }
        const name = `${project.asset!.id} ${id}`
        expect.soft(floats, `${name}: a planted paw floats`).toBeLessThan(2)
        expect.soft(sinks, `${name}: a planted paw sinks`).toBeLessThan(1.5)
        expect.soft(short, `${name}: a planted leg falls short of its target`).toBeLessThan(1)
      }
    }
  })

  it("a loop's last frame meets its first, moved on by its travel", () => {
    for (const [text, ids] of [
      [PERSON, ['walk', 'run', 'idle']],
      [GOBLIN, ['walk', 'run']],
      [DOG, ['walk', 'run']],
      [CAT, ['walk', 'run']],
      [ACCOUNTANT, ['walk', 'run']],
      [FOX, ['walk', 'run']],
    ] as const) {
      const project = open(text)
      for (const id of ids) {
        const { motion, result } = cycle(project, id)
        const first = boneWorldMatrices(result, poseAt(result, 0))
        const last = boneWorldMatrices(result, poseAt(result, motion.duration))
        const travel = last.get('root')!.e - first.get('root')!.e
        let worst = 0
        for (const [bone, a] of first) {
          const b = last.get(bone)!
          worst = Math.max(worst, Math.hypot(b.e - travel - a.e, b.f - a.f))
        }
        expect.soft(worst, `${project.asset!.id} ${id}`).toBeLessThan(1)
      }
    }
  })

  it("sit keeps the dog's paws planted with its own values", () => {
    const dog = open(DOG)
    const project = applied({ ...dog, asset: { ...dog.asset!, poses: { sit: DOG_SIT } } }, 'sit')
    for (const paw of ['paw-front-r', 'paw-front-l']) {
      const paws = Array.from({ length: 13 }, (_, i) => pointAt(project, paw, i * 100))
      expect(spread(paws.map((point) => point.x))).toBeLessThan(10)
      expect(spread(paws.map((point) => point.y))).toBeLessThan(5)
    }
    for (let t = 0; t <= 1200; t += 50)
      for (const paw of ['paw-front-r', 'paw-hind-r'])
        expect(pointAt(project, paw, t, true).y).toBeLessThan(693)
    // the body really sits: the rump goes down
    expect(pointAt(project, 'body', 1200).y).toBeGreaterThan(pointAt(project, 'body', 0).y + 40)
  })

  it('a motion that bends a limb the other way flips its IK bend', () => {
    const person = open(PERSON)
    const front = { ...person, asset: { ...person.asset!, view: 'front' } }
    const bend = (project: Project) => project.ik!.find((ik) => ik.id === 'arm-r-ik')!.bend
    expect(bend(applied(front, 'wave'))).toBe(-bend(front))
  })

  it('a motion plays its chains at full IK and keeps their Mix and Bend keys outside its span', () => {
    const person = open(PERSON)
    const arm = person.ik!.find((ik) => ik.id === 'arm-r-ik')!
    const end = arm.boneIds.at(-1)!
    const key = (time: number, value: number) => ({
      id: `m${time}`,
      time,
      value,
      easing: { kind: 'linear' as const },
    })
    const mixed: Project = {
      ...person,
      asset: { ...person.asset!, view: 'front' },
      ik: person.ik!.map((ik) => (ik === arm ? { ...ik, mix: 0.3 } : ik)),
      tracks: [
        ...person.tracks,
        {
          id: 'mix',
          nodeId: '',
          boneId: end,
          property: 'ikMix',
          keyframes: [key(0, 1), key(500, 0), key(2500, 0)],
        },
        {
          id: 'bend',
          nodeId: '',
          boneId: end,
          property: 'ikBend',
          keyframes: [key(0, arm.bend), key(2500, arm.bend)],
        },
      ],
    }
    const at = 1000
    const project = applied(mixed, 'wave', at)
    const wave = MOTIONS[person.asset!.rig]!.motions.wave!
    const motionEnd = wave.loop ? Math.max(at + wave.duration, mixed.duration) : at + wave.duration
    const after = project.ik!.find((ik) => ik.id === 'arm-r-ik')!
    expect(after.mix).toBeUndefined()
    const mix = project.tracks.find((t) => t.boneId === end && t.property === 'ikMix')!
    expect(mix.keyframes.map((k) => [k.time, k.value])).toEqual([
      [0, 1],
      [500, 0],
      [at, 1],
      [motionEnd, 1],
      ...(motionEnd < 2500 ? [[2500, 0]] : []),
    ])
    // the wave flips this arm's bend in the front view
    expect(after.bend).toBe(-arm.bend)
    const bend = project.tracks.find((t) => t.boneId === end && t.property === 'ikBend')!
    expect(bend.keyframes.map((k) => [k.time, k.value])).toEqual([
      [0, arm.bend],
      [at, after.bend],
      [motionEnd, after.bend],
      ...(motionEnd < 2500 ? [[2500, arm.bend]] : []),
    ])
    // a chain without Mix or Bend keys gets none
    const leg = project.ik!.find((ik) => ik.id !== arm.id)!
    expect(
      project.tracks.some((t) => t.boneId === leg.boneIds.at(-1) && t.property === 'ikMix'),
    ).toBe(false)
    // the hand follows its keyed target, as the motion was solved
    const target = boneWorldMatrices(project, poseAt(project, at + 300)).get(arm.targetId)!
    const tip = pointAt(project, end, at + 300, true)
    expect(Math.hypot(tip.x - target.e, tip.y - target.f)).toBeLessThan(1)
  })

  it('a ball or wheel on the root rolls with the travel instead of sliding with it', () => {
    // A ball (radius 40, pivot at its centre, tip on the rim) and a bag, both hung from the root.
    const extra = (id: string, cx: number) =>
      `<g data-gladoffice-bone="${id}"><circle cx="${cx}" cy="900" r="40" fill="#E47869" data-gladoffice-swatch="accent"/></g>`
    const bone = (id: string, cx: number) =>
      `"${id}":{"parent":"root","pivot":[${cx},900],"tip":[${cx + 40},900]}`
    const text = PERSON.replace(
      '"bones":{',
      `"bones":{${bone('x-ball', 700)},${bone('x-bag', 800)},`,
    ).replace('</svg>', `${extra('x-ball', 700)}${extra('x-bag', 800)}</svg>`)
    const project = applied(open(text), 'walk')
    const travel = rootTravel(project)!
    const rotation = (id: string, t: number) => poseAt(project, t)[id].rotation
    for (const t of [project.duration / 4, project.duration / 2, project.duration]) {
      expect(travel(t)).toBeGreaterThan(0)
      // distance ÷ radius, clockwise (a positive rotation)
      expect(rotation('x-ball', t)).toBeCloseTo(((travel(t) / 40) * 180) / Math.PI, 0)
      // any other extra bone is left alone
      expect(rotation('x-bag', t)).toBe(0)
    }
    expect(applied(open(text), 'idle').tracks.some((t) => t.boneId === 'x-ball')).toBe(false)
  })

  it('applying a motion is one undo step at the playhead', () => {
    const editor = new Editor()
    editor.document.replaceProject(open(PERSON), true)
    editor.playback.seek(400)
    editor.document.execute(ApplyMotionCommand('wave', editor.playback.currentTime))
    const times = editor.document.project.tracks.flatMap((t) => t.keyframes.map((k) => k.time))
    expect(Math.min(...times)).toBe(400)
    expect(editor.document.project.duration).toBe(3000)
    editor.document.undo()
    expect(editor.document.project.tracks).toEqual([])
  })
})
