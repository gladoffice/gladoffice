// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-asset-library.md, 10 (Motion library).
import { describe, expect, it } from 'vitest'
import { boneWorldMatrices, poseAt } from '../bones/pose'
import { readSvgFile } from '../io/svg-file'
import type { Project } from '../model/types'
import { ApplyMotionCommand } from '../store/bone-commands'
import { Editor } from '../store/editor.svelte'
import { MOTIONS } from './index'
import { applyMotion, motionsFor, rootTravel } from './motion'
import { DOG, PERSON } from './testing'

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
        expect(result.duration).toBeGreaterThanOrEqual(500 + motion.duration)
        expect(Math.min(...result.tracks.flatMap((t) => t.keyframes.map((k) => k.time)))).toBe(500)
        for (let t = 500; t <= result.duration; t += 100) {
          for (const local of Object.values(poseAt(result, t)))
            expect([local.x, local.y, local.rotation].every(Number.isFinite)).toBe(true)
        }
      }
    }
    expect(Object.keys(MOTIONS['humanoid-v1'].motions)).toHaveLength(7)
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
