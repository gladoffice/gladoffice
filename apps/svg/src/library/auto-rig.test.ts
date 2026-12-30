// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-bones.md, Rig by layer names.
import { describe, expect, it } from 'vitest'
import { describeSvg } from '../agent/describe'
import { applySvgOpsWith } from '../agent/svg-ops'
import { boneTip } from '../bones/edit'
import { boneWorldMatrices, partMatrices, setupPose } from '../bones/pose'
import { readSvgFile } from '../io/svg-file'
import type { Project } from '../model/types'
import { autoRig, autoRigNames } from './auto-rig'
import { motionsFor } from './motion'
import { PERSON } from './testing'

/** The library's walker as another tool would write it: named groups, no metadata. */
const NAMED = PERSON.replace(/<metadata>[\s\S]*?<\/metadata>/, '').replaceAll(
  'data-gladoffice-bone=',
  'id=',
)
const open = (text: string) => readSvgFile(text, 'person.svg').project

const pivots = (project: Project) =>
  new Map(
    [...boneWorldMatrices(project, setupPose(project))].map(([id, m]) => [id, { x: m.e, y: m.f }]),
  )

/** A front view from boxes: id, x, y, width, height. */
const BOXES: [string, number, number, number, number][] = [
  ['thigh-r', 150, 300, 40, 110],
  ['shin-r', 150, 395, 40, 105],
  ['foot-r', 145, 490, 45, 30],
  ['thigh-l', 210, 300, 40, 110],
  ['shin-l', 210, 395, 40, 105],
  ['foot-l', 210, 490, 45, 30],
  ['chest', 140, 120, 120, 190],
  ['head', 165, 40, 70, 90],
  ['upper-arm-r', 110, 130, 34, 90],
  ['forearm-r', 110, 205, 34, 90],
  ['upper-arm-l', 256, 130, 34, 90],
  ['forearm-l', 256, 205, 34, 90],
]
const front = (rename: (id: string) => string = (id) => id) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="560">${BOXES.map(
    ([id, x, y, w, h]) =>
      `<g id="${rename(id)}"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></g>`,
  ).join('')}</svg>`

describe('rig by layer names', () => {
  it('a drawing with layers named for the standard bones gets the rig the library asset has', () => {
    const project = open(NAMED)
    expect(project.bones ?? {}).toEqual({})
    const rigged = autoRig(project)
    const truth = open(PERSON)
    expect(rigged.asset).toEqual({ id: '', rig: 'humanoid-v1', view: 'side' })
    // the far arm is drawn a hair forward: too little to tell from the boxes, so it bends back
    expect(rigged.ik!.map((ik) => [ik.id, ik.bend])).toEqual([
      ['leg-l-ik', -1],
      ['arm-l-ik', 1],
      ['leg-r-ik', -1],
      ['arm-r-ik', 1],
    ])
    expect(rigged.rootIds.map((id) => rigged.nodes[id]!.boneId)).toEqual(
      truth.rootIds.map((id) => truth.nodes[id]!.boneId),
    )
    const [found, drawn] = [pivots(rigged), pivots(truth)]
    expect([...found.keys()].sort()).toEqual([...drawn.keys()].sort())
    // the person is 780 units tall
    for (const [id, point] of drawn) {
      const own = found.get(id)!
      expect(Math.hypot(own.x - point.x, own.y - point.y), id).toBeLessThan(45)
    }
    expect(motionsFor(rigged).map((entry) => entry.id)).toContain('walk')
    for (const matrix of partMatrices(rigged, null).values())
      expect(Math.abs(matrix.b) + Math.abs(matrix.e) + Math.abs(matrix.f)).toBeLessThan(1e-3)
  })

  it('reads a front view, sides written out and a forearm drawn with its hand', () => {
    const written = (id: string) =>
      id.replace(/-l$/, ' Left').replace(/-r$/, ' Right').replace('upper-arm', 'Upper_Arm')
    const project = open(front(written))
    expect(autoRigNames(project).missing).toEqual([])
    const rigged = autoRig(project)
    expect(rigged.asset!.view).toBe('front')
    expect(rigged.bones!['hand-l']).toBeUndefined()
    const at = pivots(rigged)
    expect(at.get('shin-r')).toEqual({ x: 170, y: 402.5 })
    expect(at.get('thigh-r')!.x).toBeCloseTo(170)
    expect(at.get('thigh-r')!.y).toBeCloseTo(307.5)
    expect(at.get('root')).toEqual({ x: 200, y: 520 })
    expect(boneTip(rigged, 'forearm-l')!.y).toBeCloseTo(287.5)
    expect(rigged.ik!.find((ik) => ik.id === 'arm-l-ik')!.boneIds).toEqual([
      'upper-arm-l',
      'forearm-l',
    ])
    // straight arms: each elbow bends away from the body
    const bends = Object.fromEntries(rigged.ik!.map((ik) => [ik.id, ik.bend]))
    expect([bends['arm-l-ik'], bends['arm-r-ik']]).toEqual([-1, 1])
  })

  it('a limb nested in its parent part attaches once per layer and keeps the draw order', () => {
    const nested = front().replace(
      /<g id="upper-arm-l">(<rect[^>]*>)<\/g><g id="forearm-l">(<rect[^>]*>)<\/g>/,
      '<g id="upper-arm-l"><g id="forearm-l">$2</g>$1</g>',
    )
    const rigged = autoRig(open(nested))
    const arm = Object.values(rigged.nodes).find((node) => node.name === 'upper-arm-l')!
    expect(arm.boneId).toBeUndefined()
    expect((arm as { children: string[] }).children.map((id) => rigged.nodes[id]!.boneId)).toEqual([
      'forearm-l',
      'upper-arm-l',
    ])
    expect(pivots(rigged)).toEqual(pivots(autoRig(open(front()))))
  })

  it('autoRig names the missing layers, refuses a second rig and warns of a side view facing left', () => {
    const run = (project: Project) => applySvgOpsWith(project, [{ op: 'autoRig' }])
    const headless = open(front((id) => (id === 'head' ? 'skull' : id)))
    expect(run(headless)).toMatchObject({ failure: { error: expect.stringContaining('head') } })
    expect(autoRig(headless)).toBe(headless)

    const project = open(NAMED)
    expect(describeSvg(project)).toContain('autoRig')
    const done = run(project)
    if ('failure' in done) throw new Error(done.failure.error)
    expect(done.records[0]!.warnings).toBeUndefined()
    expect(run(done.project)).toMatchObject({
      failure: { error: expect.stringContaining('bones already') },
    })
    const left = open(
      NAMED.replace(
        /(<svg[^>]*>)([\s\S]*)<\/svg>/,
        '$1<g transform="matrix(-1 0 0 1 1000 0)">$2</g></svg>',
      ),
    )
    expect(run(left)).toMatchObject({ records: [{ warnings: [{ code: 'faces_left' }] }] })
  })
})
