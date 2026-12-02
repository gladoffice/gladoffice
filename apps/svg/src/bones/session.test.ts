// SPDX-License-Identifier: Apache-2.0
// Randomised edit sessions on the standard rigs (docs/spec/svg-bones.md, Randomised edit
// sessions): seeded random bone edits through the editor's commands and history, checked
// after every step and against both animated exports at the end.
// GLADOFFICE_BONES_FUZZ=long runs many longer sessions.
import { describe, expect, it } from 'vitest'
import { displayProjectAt } from '../engine/apply'
import { exportAnimatedSvg } from '../io/animated-svg-export'
import { chainMatrix, playerNode, readBoneCss, type Layer } from '../io/export-testing'
import { exportLottie } from '../io/lottie-export'
import { readSvgFile } from '../io/svg-file'
import { motionsFor } from '../library/motion'
import { DOG, PERSON } from '../library/testing'
import { applyMatrix, findParentId, getNodeLocalBBox, getNodeWorldMatrix } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { AnimatableProperty, Project, SceneNode, Vec2 } from '../model/types'
import {
  AddBoneCommand,
  AddIkCommand,
  ApplyMotionCommand,
  AttachNodesCommand,
  DetachNodesCommand,
  FlipIkBendCommand,
  MoveBoneCommand,
  RemoveBoneCommand,
  RemoveIkCommand,
  ReparentBoneCommand,
  SetBoneSetupCommand,
} from '../store/bone-commands'
import type { Command } from '../store/commands'
import { Editor } from '../store/editor.svelte'
import { RemoveKeyframesCommand, SetKeyframeCommand } from '../store/track-commands'
import { partMatrices, poseAt, setupPose } from './pose'

const LONG = process.env.GLADOFFICE_BONES_FUZZ === 'long'
const SEEDS = LONG ? 40 : 3
const STEPS = LONG ? 150 : 30

/** A small deterministic generator (a 32-bit linear congruential one). */
function random(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
  return {
    next,
    between: (low: number, high: number) => low + (high - low) * next(),
    pick: <T>(items: readonly T[]): T | undefined =>
      items.length ? items[Math.floor(next() * items.length)] : undefined,
  }
}
type Random = ReturnType<typeof random>

/** The path to the first number in `value` that is NaN or infinite, or null. */
function nonFinite(value: unknown, path = ''): string | null {
  if (typeof value === 'number') return Number.isFinite(value) ? null : path || '(value)'
  if (!value || typeof value !== 'object') return null
  for (const [key, item] of Object.entries(value)) {
    const found = nonFinite(item, `${path}.${key}`)
    if (found) return found
  }
  return null
}

/** True when Design mode shows a pose other than the setup pose (an IK chain re-solved). */
function ikMovesSetup(project: Project): boolean {
  const solved = poseAt(project, null)
  return Object.entries(setupPose(project)).some(
    ([id, local]) => Math.abs(turn(solved[id]!.rotation - local.rotation)) > 1e-6,
  )
}

const turn = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180

/** Every node's drawn matrix in Design mode's view (or at `time` in Animate mode's). */
function shownLook(project: Project, time: number | null = null): Map<string, Matrix> {
  const shown = displayProjectAt(project, time ?? 0, undefined, { setupPose: time === null })
  return new Map(Object.keys(project.nodes).map((id) => [id, getNodeWorldMatrix(shown, id)]))
}

/**
 * `look` of the parts a bone deletion detached. Other parts may move (an IK constraint of the
 * bone goes), so only those with no attached group around them are checked.
 */
function onlyFreed(look: Map<string, Matrix>, before: Project, after: Project) {
  const attachedAround = (id: string) => {
    for (let parent = findParentId(before, id); parent; parent = findParentId(before, parent))
      if (before.nodes[parent]!.boneId) return true
    return false
  }
  return new Map(
    [...look].filter(
      ([id]) => before.nodes[id]!.boneId && !after.nodes[id]!.boneId && !attachedAround(id),
    ),
  )
}

function expectSameLook(before: Map<string, Matrix>, after: Map<string, Matrix>, label: string) {
  for (const [id, matrix] of before) {
    const now = after.get(id)!
    for (const key of ['a', 'b', 'c', 'd', 'e', 'f'] as const)
      expect(Math.abs(now[key] - matrix[key]), `${label}: ${id}.${key}`).toBeLessThan(1e-6)
  }
}

type Step = (rng: Random, project: Project, step: number) => Command | 'undo' | 'redo' | null

const boneIds = (project: Project) => Object.keys(project.bones ?? {})
const point = (rng: Random, project: Project) => ({
  x: rng.between(0, project.width),
  y: rng.between(0, project.height),
})

/** The steps a session draws from, with their weights. */
const STEPS_BY_WEIGHT: [number, Step][] = [
  [
    6,
    (rng, project, step) => {
      const from = point(rng, project)
      const length = rng.next() < 0.2 ? 0 : rng.between(5, 80)
      const angle = rng.between(-Math.PI, Math.PI)
      return AddBoneCommand({
        id: `fz-bone-${step}`,
        name: `Bone ${step}`,
        parentId: rng.next() < 0.7 ? (rng.pick(boneIds(project)) ?? null) : null,
        from,
        to: { x: from.x + length * Math.cos(angle), y: from.y + length * Math.sin(angle) },
      })
    },
  ],
  [
    10,
    (rng, project) => {
      const id = rng.pick(boneIds(project))
      if (!id) return null
      const rotation = project.bones![id]!.rotation + rng.between(-60, 60)
      return SetBoneSetupCommand(id, { rotation }, { carry: rng.next() < 0.7 })
    },
  ],
  [
    5,
    (rng, project) => {
      const id = rng.pick(boneIds(project))
      return id ? MoveBoneCommand(id, point(rng, project), { carry: rng.next() < 0.7 }) : null
    },
  ],
  [
    2,
    (rng, project) => {
      const id = rng.pick(boneIds(project))
      return id
        ? SetBoneSetupCommand(id, { length: rng.between(0, 100) }, { carry: rng.next() < 0.5 })
        : null
    },
  ],
  [
    4,
    (rng, project) => {
      const id = rng.pick(boneIds(project))
      const parent = rng.next() < 0.2 ? null : rng.pick(boneIds(project))
      return id && parent !== undefined ? ReparentBoneCommand(id, parent) : null
    },
  ],
  [
    2,
    (rng, project) => {
      const id = rng.pick(boneIds(project))
      return id ? RemoveBoneCommand(id) : null
    },
  ],
  [
    6,
    (rng, project) => {
      const id = rng.pick(boneIds(project))
      const nodes = Object.keys(project.nodes)
      const chosen = [...new Set([rng.pick(nodes), rng.pick(nodes)])].filter(
        (node): node is string => node !== undefined,
      )
      return id && chosen.length ? AttachNodesCommand(chosen, id) : null
    },
  ],
  [
    4,
    (rng, project) => {
      const attached = Object.values(project.nodes).filter((node) => node.boneId)
      const chosen = rng.pick(attached)
      return chosen ? DetachNodesCommand([chosen.id]) : null
    },
  ],
  [
    4,
    (rng, project, step) => {
      const id = rng.pick(boneIds(project))
      return id
        ? AddIkCommand({
            boneId: id,
            oneBone: rng.next() < 0.3,
            id: `fz-ik-${step}`,
            targetId: `fz-target-${step}`,
          })
        : null
    },
  ],
  [
    2,
    (rng, project) => {
      const ik = rng.pick(project.ik ?? [])
      return ik ? RemoveIkCommand(ik.id) : null
    },
  ],
  [
    2,
    (rng, project) => {
      const ik = rng.pick(project.ik ?? [])
      return ik ? FlipIkBendCommand(ik.id) : null
    },
  ],
  [
    12,
    (rng, project) => {
      const id = rng.pick(boneIds(project))
      if (!id) return null
      const property = rng.pick(['x', 'y', 'rotation'] as const)! as AnimatableProperty
      const frame = 1000 / project.fps
      const time = Math.round(rng.between(0, project.duration) / frame) * frame
      const bone = project.bones![id]!
      const value =
        property === 'rotation'
          ? bone.rotation + rng.between(-180, 180)
          : bone[property as 'x' | 'y'] + rng.between(-50, 50)
      return SetKeyframeCommand({ boneId: id }, property, time, value)
    },
  ],
  [
    3,
    (rng, project) => {
      const track = rng.pick(project.tracks.filter((candidate) => candidate.boneId !== undefined))
      const key = track && rng.pick(track.keyframes)
      return key ? RemoveKeyframesCommand([key.id]) : null
    },
  ],
  [
    1,
    (rng, project) => {
      const motion = rng.pick(motionsFor(project))
      return motion ? ApplyMotionCommand(motion.id, rng.between(0, project.duration / 2)) : null
    },
  ],
  [8, () => 'undo'],
  [5, () => 'redo'],
]

const TOTAL_WEIGHT = STEPS_BY_WEIGHT.reduce((sum, [weight]) => sum + weight, 0)

function drawStep(rng: Random, project: Project, step: number) {
  let roll = rng.between(0, TOTAL_WEIGHT)
  for (const [weight, make] of STEPS_BY_WEIGHT) {
    roll -= weight
    if (roll < 0) return make(rng, project, step)
  }
  return null
}

/** Each frame-aligned check time: the start, two inner frames and the end. */
function checkTimes(project: Project): number[] {
  const frame = 1000 / project.fps
  const last = Math.floor(project.duration / frame)
  return [...new Set([0, Math.round(last / 3), Math.round((2 * last) / 3), last])].map(
    (index) => index * frame,
  )
}

/** The corners of a path's own box, to compare where two matrices draw it. */
function boxCorners(node: SceneNode): Vec2[] {
  const box = getNodeLocalBBox(node) ?? { x: 0, y: 0, width: 0, height: 0 }
  return [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x, y: box.y + box.height },
    { x: box.x + box.width, y: box.y + box.height },
  ]
}

function distance(a: Matrix, b: Matrix, corners: Vec2[]): number {
  return Math.max(
    ...corners.map((probe) => {
      const p = applyMatrix(a, probe)
      const q = applyMatrix(b, probe)
      return Math.hypot(p.x - q.x, p.y - q.y)
    }),
  )
}

/**
 * The animated SVG (its bone CSS as a browser plays it) and the Lottie (as players compute
 * layers) put every attached path where the editor's sampler draws it.
 */
function expectExportsMatch(given: Project, label: string) {
  // unique layer names, so each path's element can be found in the SVG
  const nodes = Object.fromEntries(
    Object.entries(given.nodes).map(([id, node]) => [id, { ...node, name: `fz-${id}` }]),
  )
  const project: Project = { ...given, nodes }
  const parts = Object.values(project.nodes).filter(
    (node) => node.type === 'path' && node.visible && attachedChain(project, node.id),
  )
  if (parts.length === 0) return
  const svg = exportAnimatedSvg(project, { loop: true })
  const document = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const css = readBoneCss(svg)
  const layers = exportLottie(project).lottie.layers as Layer[]
  for (const time of checkTimes(project)) {
    const shown = displayProjectAt(project, time)
    for (const node of parts) {
      const expected = getNodeWorldMatrix(shown, node.id)
      const element = document.querySelector(`[data-name="${node.name}"]`)
      expect(element, `${label}: ${node.id} in the SVG`).not.toBeNull()
      const chain: Element[] = []
      for (let current: Element | null = element; current; current = current.parentElement) {
        if (current.localName === 'svg') break
        chain.unshift(current)
      }
      const drawn = chainMatrix(chain, css, project.duration > 0 ? time / project.duration : 0)
      const corners = boxCorners(node)
      expect(
        distance(drawn, expected, corners),
        `${label}: SVG ${node.id} at ${time} ms`,
      ).toBeLessThan(0.5)
      // Lottie draws an attached group as one layer and ignores attachments inside it
      // (svg-bones.md, Save and export): only a single attachment on the chain is compared
      if (attachments(project, node.id) > 1) continue
      const played = playerNode(layers, node.id, (time * project.fps) / 1000).matrix
      expect(
        distance(played, expected, corners),
        `${label}: Lottie ${node.id} at ${time} ms`,
      ).toBeLessThan(0.5)
    }
  }
}

/** How many of the node and the groups around it are attached to a bone. */
function attachments(project: Project, id: string): number {
  const own = project.nodes[id]?.boneId ? 1 : 0
  const parent = findParentId(project, id)
  return own + (parent ? attachments(project, parent) : 0)
}

/** True when the node or a group around it is attached to a bone. */
const attachedChain = (project: Project, id: string) => attachments(project, id) > 0

function expectSane(project: Project, label: string) {
  expect(nonFinite(project), `${label}: the document`).toBeNull()
  for (const time of [0, project.duration / 2]) {
    expect(nonFinite(poseAt(project, time)), `${label}: the pose at ${time} ms`).toBeNull()
    expect(
      nonFinite([...partMatrices(project, time).values()]),
      `${label}: the part matrices at ${time} ms`,
    ).toBeNull()
  }
}

function playSession(text: string, seed: number, steps: number) {
  const rng = random(seed)
  const editor = new Editor()
  const opening = readSvgFile(text, 'asset.svg').project
  editor.document.replaceProject(opening, true)
  const document = editor.document
  // the documents the history holds (the objects) and copies of them made at once
  const states: Project[] = [opening]
  const copies: Project[] = [structuredClone(opening)]
  let cursor = 0

  for (let step = 0; step < steps; step += 1) {
    const before = document.project
    const action = drawStep(rng, before, step)
    const label = `seed ${seed} step ${step}`
    if (action === 'undo') {
      document.undo()
      if (cursor > 0) cursor -= 1
      expect(document.project, `${label}: undo`).toBe(states[cursor])
    } else if (action === 'redo') {
      document.redo()
      if (cursor < states.length - 1) cursor += 1
      expect(document.project, `${label}: redo`).toBe(states[cursor])
    } else if (action) {
      const binding = action.label === 'Attach to bone' || action.label === 'Detach from bone'
      const look = binding || action.label === 'Delete bone' ? shownLook(before) : null
      document.execute(action)
      if (document.project !== before) {
        states.splice(cursor + 1, Infinity, document.project)
        copies.splice(cursor + 1, Infinity, structuredClone(document.project))
        cursor += 1
      }
      if (look)
        expectSameLook(
          binding ? look : onlyFreed(look, before, document.project),
          shownLook(document.project),
          `${label}: ${action.label}`,
        )
    }
    expectSane(document.project, label)
  }

  // no step changed a document the history holds
  states.forEach((state, index) =>
    expect(state, `seed ${seed}: state ${index}`).toEqual(copies[index]),
  )
  // undo all gives the opening document, redo all the last one
  while (document.canUndo()) document.undo()
  expect(document.project, `seed ${seed}: undo all`).toEqual(copies[0])
  while (document.canRedo()) document.redo()
  expect(document.project, `seed ${seed}: redo all`).toEqual(copies.at(-1))
  expectExportsMatch(document.project, `seed ${seed}`)
}

describe('attaching in the pose on screen', () => {
  it('attaching, detaching and deleting a bone keep the drawing where it is shown, with an IK chain re-solved in Design mode and at the playhead in Animate mode', () => {
    for (const text of [PERSON, DOG]) {
      const editor = new Editor()
      editor.document.replaceProject(readSvgFile(text, 'asset.svg').project, true)
      const document = editor.document
      const [upper, lower] = document.project.ik![0]!.boneIds
      // the chain's upper bone turned in the setup pose without its target: Design mode shows
      // the chain re-solved, not the setup pose
      document.execute(
        SetBoneSetupCommand(
          upper!,
          { rotation: document.project.bones![upper!]!.rotation + 30 },
          { carry: true },
        ),
      )
      expect(ikMovesSetup(document.project)).toBe(true)
      const partsOf = (bone: string) =>
        Object.values(document.project.nodes)
          .filter((node) => node.boneId === bone)
          .map((node) => node.id)
      const loose = Object.values(document.project.nodes).find((node) => !node.boneId)!.id
      for (const command of [
        AttachNodesCommand(partsOf(upper!), lower!),
        DetachNodesCommand(partsOf(lower!).slice(0, 1)),
        AttachNodesCommand([loose], upper!),
      ]) {
        const before = document.project
        document.execute(command)
        expect(document.project).not.toBe(before)
        expectSameLook(shownLook(before), shownLook(document.project), command.label)
      }
      // deleting a bone of the chain detaches its parts where they are shown (its IK goes)
      {
        const before = document.project
        expect(partsOf(lower!).length).toBeGreaterThan(0)
        document.execute(RemoveBoneCommand(lower!))
        const freed = onlyFreed(shownLook(before), before, document.project)
        expect(freed.size).toBeGreaterThan(0)
        expectSameLook(freed, shownLook(document.project), 'Delete bone')
      }
      document.undo()

      // Animate mode: the pose at the playhead
      const motion = motionsFor(document.project)[0]!.id
      document.execute(ApplyMotionCommand(motion, 0))
      const time = 300
      for (const make of [
        (project: Project) => AttachNodesCommand([loose], lower!, poseAt(project, time)),
        (project: Project) => DetachNodesCommand(partsOf(lower!), poseAt(project, time)),
      ]) {
        const before = document.project
        document.execute(make(before))
        expect(document.project).not.toBe(before)
        expectSameLook(
          shownLook(before, time),
          shownLook(document.project, time),
          'at the playhead',
        )
      }
    }
  })
})

describe('randomised bone edit sessions', () => {
  for (const [rig, text, base] of [
    ['humanoid-v1', PERSON, 100],
    ['quadruped-v1', DOG, 200],
  ] as const) {
    for (let seed = base; seed < base + SEEDS; seed += 1) {
      it(
        `random bone edit sessions on ${rig} keep undo, redo, exports and the drawing consistent (seed ${seed})`,
        () => playSession(text, seed, STEPS),
        120_000,
      )
    }
  }
})
