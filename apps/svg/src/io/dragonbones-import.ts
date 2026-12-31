// SPDX-License-Identifier: Apache-2.0
// DragonBones JSON 5.5, 5.6 and 6.0 as a drawing with bones (docs/spec/svg-bones.md, DragonBones
// import). Our own code from the published format notes; no DragonBones code or art.
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { boneWorldMatrices, IDENTITY, ikKeyBoneId, MIN_STRETCH, setupPose } from '../bones/pose'
import { translate, type TranslationMessage } from '../i18n'
import type { EnglishKey } from '../i18n/en'
import { createGroup, createImage } from '../model/factories'
import {
  applyMatrix,
  decomposeMatrix,
  type Matrix,
  matrixForTransform,
  multiplyMatrices,
} from '../model/geometry'
import type {
  AnimatableProperty,
  AnimTrack,
  Bone,
  Easing,
  IkConstraint,
  Keyframe,
  NodeId,
  Project,
  SceneNode,
  Vec2,
} from '../model/types'
import { cutPng, type Pixels, readPng } from './png-region'

type Obj = Record<string, unknown>
export type Files = Record<string, Uint8Array>

const obj = (value: unknown): Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Obj) : {}
const list = (value: unknown): Obj[] => (Array.isArray(value) ? value.map(obj) : [])
const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const num = (value: unknown, otherwise = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : otherwise
const numbers = (value: unknown): number[] =>
  Array.isArray(value) ? value.map((entry) => num(entry)) : []
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** A file's JSON; null for any other, such as macOS's hidden `._` files in a `.zip`. */
export function jsonOf(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return null
  }
}

export const isDragonBones = (json: unknown): json is Obj => Array.isArray(obj(json).armature)

/** A `transform` as a matrix: `skY` turns the x axis, `skX` the y axis. */
function matrixOf(value: unknown): Matrix {
  const { x, y, skX, skY, scX, scY } = obj(value)
  const [turnX, turnY] = [num(skY), num(skX)].map((degrees) => (degrees * Math.PI) / 180)
  return {
    a: Math.cos(turnX!) * num(scX, 1),
    b: Math.sin(turnX!) * num(scX, 1),
    c: -Math.sin(turnY!) * num(scY, 1),
    d: Math.cos(turnY!) * num(scY, 1),
    e: num(x),
    f: num(y),
  }
}

interface Key {
  time: number
  values: number[]
  easing: Easing
}

/** A quadratic ease in (to -1), out (to 1) or both (to 2), mixed with none by its amount. */
function tween(amount: number): Easing {
  if (amount === 0) return { kind: 'linear' }
  const part = Math.min(1, amount > 1 ? amount - 1 : Math.abs(amount))
  const [x1, y1, x2, y2] =
    amount > 1
      ? [0.37, 0, 0.63, 1]
      : amount < 0
        ? [1 / 3, 0, 2 / 3, 1 / 3]
        : [1 / 3, 2 / 3, 2 / 3, 1]
  return {
    kind: 'bezier',
    p1: { x: lerp(1 / 3, x1!, part), y: lerp(1 / 3, y1!, part) },
    p2: { x: lerp(2 / 3, x2!, part), y: lerp(2 / 3, y2!, part) },
  }
}

/** A timeline's frames as keys; a curve through several points becomes a key at each. */
function keysOf(frames: Obj[], fps: number, read: (frame: Obj, index: number) => number[]): Key[] {
  const keys: Key[] = []
  let at = 0
  for (const [index, frame] of frames.entries()) {
    const values = read(frame, index)
    const next = frames[index + 1] && read(frames[index + 1]!, index + 1)
    const span = num(frame.duration, 1)
    const curve = numbers(frame.curve)
    const time = (part: number) => ((at + span * part) * 1000) / fps
    if (next && curve.length >= 4 && (curve.length - 4) % 6 === 0) {
      const points = [0, 0, ...curve, 1, 1]
      for (let k = 0; k + 7 < points.length; k += 6) {
        const [from, out, into, to] = [0, 2, 4, 6].map((i) => ({
          x: points[k + i]!,
          y: points[k + i + 1]!,
        })) as [Vec2, Vec2, Vec2, Vec2]
        const inside = (value: number, a: number, b: number) =>
          a === b ? 0 : (value - a) / (b - a)
        const handle = ({ x, y }: Vec2) => ({
          x: Math.min(1, Math.max(0, inside(x, from.x, to.x))),
          y: inside(y, from.y, to.y),
        })
        keys.push({
          time: time(from.x),
          values: values.map((value, c) => lerp(value, next[c]!, from.y)),
          easing: { kind: 'bezier', p1: handle(out), p2: handle(into) },
        })
      }
    } else {
      const amount = frame.tweenEasing
      const easing: Easing = typeof amount === 'number' ? tween(amount) : { kind: 'hold' }
      keys.push({ time: time(0), values, easing })
    }
    at += span
  }
  return keys
}

/** Each turn from the one before: the short way, or onward by `clockwise` turns. */
function turnsOf(frames: Obj[]): number[] {
  const within = (degrees: number) => ((degrees % 360) + 360) % 360
  let [before, rounds] = [0, 0]
  return frames.map((frame, index) => {
    let turn = num(frame.rotate)
    if (index > 0) {
      const way = Math.sign(rounds)
      turn =
        way === 0
          ? before + within(turn - before + 180) - 180
          : before + way * within(way * (turn - before)) + 360 * (rounds - way)
    }
    rounds = Math.trunc(num(frame.clockwise))
    before = turn
    return turn
  })
}

interface Picture {
  href: string
  /** the size the pivot is measured in; a trimmed picture lies at `x`, `y` inside it */
  width: number
  height: number
  part: { x: number; y: number; width: number; height: number }
}

const base = (path: string) => path.split('/').pop()!

/** The PNG pictures of a `.zip`: cut from its atlases when asked for, or a file each. */
function picturesOf(files: Files) {
  const found = new Map<string, () => Picture | undefined>()
  for (const [path, bytes] of Object.entries(files)) {
    if (!path.endsWith('.json')) continue
    const atlas = obj(jsonOf(bytes))
    const parts = list(atlas.SubTexture)
    if (parts.length === 0) continue
    const file = Object.keys(files).find((name) => base(name) === base(text(atlas.imagePath)))
    const pixels: Pixels | null = file ? readPng(files[file]!) : null
    for (const part of parts) {
      const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((side) => num(part[side]))
      const region = { x: x!, y: y!, width: width!, height: height! }
      if (!pixels || part.rotated === true) continue
      found.set(text(part.name), () => {
        const png = cutPng(pixels, region)
        return png
          ? {
              href: bytesToDataUrl(png, 'image/png'),
              width: num(part.frameWidth, width),
              height: num(part.frameHeight, height),
              part: { x: -num(part.frameX), y: -num(part.frameY), width: width!, height: height! },
            }
          : undefined
      })
    }
  }
  return (name: string): Picture | undefined => {
    const cut = found.get(name)
    if (cut) return cut()
    const path = Object.keys(files).find((file) => `/${file}`.endsWith(`/${name}.png`))
    const size = path && readPng(files[path]!)
    if (!size) return undefined
    const { width, height } = size
    const href = bytesToDataUrl(files[path]!, 'image/png')
    return { href, width, height, part: { x: 0, y: 0, width, height } }
  }
}

/** The first skeleton of `json` at its default animation, with the pictures `files` has. */
export function importDragonBones(json: Obj, files: Files = {}) {
  const armature = list(json.armature)[0]
  if (!armature) throw new Error('The DragonBones file has no skeleton.')
  if (parseFloat(text(json.compatibleVersion) || text(json.version)) < 5.5)
    throw new Error('Only DragonBones 5.5 and later is read: export it again as 5.5.')
  const messages = new Map<EnglishKey, TranslationMessage>()
  const without = (key: EnglishKey, vars?: TranslationMessage['vars']) => {
    messages.set(key, { key, vars })
    return null
  }
  const fps = num(armature.frameRate) || num(json.frameRate) || 24

  const bones: Record<string, Bone> = Object.create(null)
  const sources = list(armature.bone)
  const boneIds = new Map(sources.map(({ name }, index) => [text(name), `bone-${index + 1}`]))
  for (const [index, source] of sources.entries()) {
    const id = `bone-${index + 1}`
    const { x, y, skX, skY, scX, scY } = obj(source.transform)
    if (num(scX, 1) !== 1 || num(scY, 1) !== 1 || Math.abs(num(skX) - num(skY)) > 0.01)
      without('io.dragonbones.scale')
    bones[id] = {
      id,
      name: text(source.name) || id,
      parentId: boneIds.get(text(source.parent)) ?? null,
      x: num(x),
      y: num(y),
      rotation: num(skY),
      length: Math.max(0, num(source.length)),
    }
  }
  const ik = list(armature.ik).flatMap((source, index): IkConstraint[] => {
    const last = boneIds.get(text(source.bone))
    const target = boneIds.get(text(source.target))
    if (!last || !target) return []
    const parent = num(source.chain) > 0 ? bones[last]!.parentId : null
    return [
      {
        id: `ik-${index + 1}`,
        name: text(source.name) || `ik-${index + 1}`,
        boneIds: parent ? [parent, last] : [last],
        targetId: target,
        bend: source.bendPositive === false ? -1 : 1,
        ...(num(source.weight, 1) < 1 ? { mix: Math.max(0, num(source.weight, 1)) } : {}),
      },
    ]
  })

  const rig = { bones, boneOrder: Object.keys(bones), ik, nodes: {}, tracks: [] }
  const worlds = boneWorldMatrices(rig as unknown as Project, setupPose(rig as unknown as Project))
  const pictureOf = picturesOf(files)
  const nodes: Record<NodeId, SceneNode> = Object.create(null)
  const slots = new Map<string, { id: NodeId; displays: Array<NodeId | null>; shown: number }>()
  const corners: Vec2[] = [...worlds.values()].map(({ e, f }) => ({ x: e, y: f }))
  const skins = list(armature.skin)
  const skinned = list((skins.find(({ name }) => !name || name === 'default') ?? skins[0])?.slot)
  for (const [index, slot] of list(armature.slot).entries()) {
    const id = `slot-${index + 1}`
    const boneId = boneIds.get(text(slot.parent))
    const world = (boneId && worlds.get(boneId)) || IDENTITY
    const shown = num(slot.displayIndex)
    const own = skinned.find(({ name }) => name === slot.name)
    const displays = list(own?.display).map((display, at): NodeId | null => {
      const type = text(display.type) || 'image'
      if (type === 'boundingBox') return null
      if (type !== 'image') return without('io.dragonbones.other')
      const name = text(display.path) || text(display.name)
      const picture = pictureOf(name)
      if (!picture) return without('io.dragonbones.pictures')
      const { part } = picture
      const matrix = multiplyMatrices(multiplyMatrices(world, matrixOf(display.transform)), {
        ...IDENTITY,
        e: part.x - num(obj(display.pivot).x, 0.5) * picture.width,
        f: part.y - num(obj(display.pivot).y, 0.5) * picture.height,
      })
      const nodeId = `${id}-${at + 1}`
      nodes[nodeId] = createImage({
        ...{ id: nodeId, name: base(name), href: picture.href },
        width: part.width,
        height: part.height,
        opacity: at === shown ? 1 : 0,
        transform: decomposeMatrix(matrix).transform,
      })
      for (const [x, y] of [
        [0, 0],
        [part.width, 0],
        [0, part.height],
        [part.width, part.height],
      ])
        corners.push(applyMatrix(matrix, { x: x!, y: y! }))
      return nodeId
    })
    const children = displays.filter((child) => child !== null)
    slots.set(text(slot.name), { id, displays, shown })
    if (children.length === 0) continue
    const color = obj(slot.color)
    if (tints(color)) without('io.dragonbones.other')
    const opacity = num(color.aM, 100) / 100
    nodes[id] = {
      ...createGroup({ id, name: text(slot.name) || id, children, opacity }),
      ...(boneId ? { boneId } : {}),
    }
  }

  const animations = list(armature.animation)
  const wanted = text(list(armature.defaultActions)[0]?.gotoAndPlay)
  const animation = animations.find(({ name }) => name === wanted) ?? animations[0] ?? {}
  const tracks: AnimTrack[] = []
  const add = (
    target: { boneId: string } | { nodeId: NodeId },
    property: AnimatableProperty,
    keys: Key[],
    value: (values: number[]) => number,
  ) => {
    const id = `track-${tracks.length + 1}`
    const keyframes = keys.map(({ time, values, easing }, k): Keyframe => ({
      id: `${id}-${k + 1}`,
      time,
      value: value(values),
      easing,
    }))
    if (keyframes.length > 0) tracks.push({ id, nodeId: '', ...target, property, keyframes })
  }
  for (const timeline of list(animation.bone)) {
    const boneId = boneIds.get(text(timeline.name))
    if (!boneId) continue
    const bone = bones[boneId]!
    const moves = keysOf(list(timeline.translateFrame), fps, ({ x, y }) => [num(x), num(y)])
    if (moves.some(({ values }) => values[0] || values[1])) {
      add({ boneId }, 'x', moves, ([x]) => bone.x + x!)
      add({ boneId }, 'y', moves, ([, y]) => bone.y + y!)
    }
    const frames = list(timeline.rotateFrame)
    const turns = turnsOf(frames)
    if (turns.some((turn) => turn !== 0))
      add(
        { boneId },
        'rotation',
        keysOf(frames, fps, (_, index) => [turns[index]!]),
        ([turn]) => bone.rotation + turn!,
      )
    const scales = keysOf(list(timeline.scaleFrame), fps, ({ x, y }) => [num(x, 1), num(y, 1)])
    if (scales.some(({ values: [x] }) => x !== 1))
      add({ boneId }, 'scaleX', scales, ([x]) => Math.max(MIN_STRETCH, x!))
    const passedOn = Object.values(bones).some(({ parentId }) => parentId === boneId)
    if (
      scales.some(({ values: [x, y] }) => y !== 1 || (passedOn && x !== 1)) ||
      frames.some(({ skew }) => num(skew) !== 0)
    )
      without('io.dragonbones.scale')
  }
  for (const timeline of list(animation.slot)) {
    const slot = slots.get(text(timeline.name))
    if (!slot || !nodes[slot.id]) continue
    const swaps = keysOf(list(timeline.displayFrame), fps, ({ value }) => [num(value)])
    for (const [at, nodeId] of slot.displays.entries())
      if (nodeId && swaps.some(({ values: [shown] }) => shown !== slot.shown))
        add({ nodeId }, 'opacity', swaps, ([shown]) => (shown === at ? 1 : 0))
    const colors = list(timeline.colorFrame)
    const colorOf = (frame: Obj) => obj(frame.value ?? frame.color)
    if (colors.some((frame) => tints(colorOf(frame)))) without('io.dragonbones.other')
    if (colors.some((frame) => num(colorOf(frame).aM, 100) / 100 !== nodes[slot.id]!.opacity))
      add(
        { nodeId: slot.id },
        'opacity',
        keysOf(colors, fps, (frame) => [num(colorOf(frame).aM, 100)]),
        ([alpha]) => Math.min(1, Math.max(0, alpha! / 100)),
      )
  }
  for (const timeline of list(animation.ik)) {
    const constraint = ik.find(({ name }) => name === timeline.name)
    if (!constraint) continue
    const boneId = ikKeyBoneId(constraint)
    const frames = list(timeline.frame)
    add(
      { boneId },
      'ikMix',
      keysOf(frames, fps, ({ weight }) => [num(weight, 1)]),
      ([mix]) => Math.min(1, Math.max(0, mix!)),
    )
    // without the frames' easing: a bend is held until the next frame
    const bends = frames.map(({ duration, bendPositive }) => ({ duration, bendPositive }))
    const bendOf = ({ bendPositive }: Obj) => [bendPositive === false ? -1 : 1]
    add({ boneId }, 'ikBend', keysOf(bends, fps, bendOf), ([bend]) => bend!)
  }
  if (list(animation.ffd).length > 0 || list(obj(animation.zOrder).frame).length > 0)
    without('io.dragonbones.other')

  const { min, size } = roomFor(corners)
  for (const bone of Object.values(bones))
    if (!bone.parentId) {
      bone.x -= min.x
      bone.y -= min.y
      for (const { boneId, property, keyframes } of tracks)
        if (boneId === bone.id && (property === 'x' || property === 'y'))
          for (const key of keyframes) key.value = Number(key.value) - min[property]
    }
  for (const node of Object.values(nodes))
    if (node.type !== 'group')
      node.transform = {
        ...node.transform,
        x: node.transform.x - min.x,
        y: node.transform.y - min.y,
      }

  if (animations.length > 1)
    without('io.dragonbones.animations', {
      name: text(animation.name),
      count: animations.length - 1,
    })
  const project: Project = {
    schema: 1,
    id: crypto.randomUUID(),
    name: text(json.name) || text(armature.name) || 'DragonBones',
    ...size,
    background: 'rgba(0,0,0,0)',
    fps,
    duration: (Math.max(1, num(animation.duration, 1)) * 1000) / fps,
    ...(num(animation.playTimes, 1) !== 0 ? { loop: false } : {}),
    nodes,
    rootIds: [...slots.values()].map(({ id }) => id).filter((id) => nodes[id]),
    tracks,
    ...(rig.boneOrder.length > 0 ? { bones, boneOrder: rig.boneOrder, ik } : {}),
  }
  const warningMessages = [...messages.values()]
  const warnings = warningMessages.map(({ key, vars }) => translate('en', key, vars))
  return { project, warnings, warningMessages }
}

/** Whether a slot's colour does more than fade it. */
const tints = (color: Obj) =>
  ['rM', 'gM', 'bM'].some((name) => num(color[name], 100) !== 100) ||
  ['aO', 'rO', 'gO', 'bO'].some((name) => num(color[name]) !== 0)

/** An artboard round the setup pose, with room for its limbs to move. */
function roomFor(corners: Vec2[]) {
  const side = (at: 'x' | 'y') => {
    const all = corners.map((corner) => corner[at])
    const [from, to] = [Math.min(...all, 0), Math.max(...all, 0)]
    const room = Math.max(20, (to - from) * 0.2)
    return { from: Math.floor(from - room), size: Math.ceil(to - from + 2 * room) }
  }
  const [x, y] = [side('x'), side('y')]
  return { min: { x: x.from, y: y.from }, size: { width: x.size, height: y.size } }
}
