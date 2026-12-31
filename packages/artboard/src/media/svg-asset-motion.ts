// SPDX-License-Identifier: Apache-2.0
/**
 * A library asset with a ready motion (docs/spec/svg-asset-library.md, 10): the native asset
 * group with the motion baked into a Custom motion step on each part that moves, from the
 * asset's own `motions` or those of its standard rig. Pure, loaded on first use.
 */
import { keyframesParam, type Keyframe } from '../animation/effects/keyframes'
import { MOTIONS, RIGS } from '../rig/library'
import {
  boneMatrices,
  cycleKeys,
  motionAt,
  type CycleKey,
  type FkBone,
  type Mat,
  type Motion,
  type PoseValues,
} from '../rig/pose'
import type { ArtboardDocument, GroupElement, Page } from '../types'
import type { AssetMotion } from '../utils/assetMotion'
import { pageHeight } from '../utils/pages'
import { isLibraryAsset, svgText } from './svg-markup'
import { assetElements, type AssetMeta, type NativeAsset } from './svg-asset-native'

/** a cycle's samples: with the last one, under the 64 keyframes a step may have */
const STEPS = 48
/** channels of the bone's own drawing: written as they are, at rest at 1 */
const SHARE = /\.(scaleX|scaleY|opacity)$/
/**
 * `boneMatrices` takes a shift as a share of the pivot's height above the ground; an own
 * motion's is in viewBox units, so it is given a ground far below every pivot to divide by.
 */
const FAR = 1e6

/** the standard rig's motions for a view, by id */
const rigMotions = (rig: string, view: string): Record<string, Motion> =>
  Object.fromEntries(
    Object.entries(MOTIONS[rig]?.motions ?? {}).filter(([, m]) => m.views.includes(view)),
  )

/** The ready motions of an asset on a standard rig, for its view. */
export const rigMotionIds = (rig: string, view: string): string[] =>
  Object.keys(rigMotions(rig, view))

/** a motion ready to sample: the ground is what its shifts are shares of */
interface Played {
  motion: Motion & { spin?: Record<string, number> }
  keys: CycleKey[]
  ground: number | null
}

/** An own motion's keys as `motionAt` and `boneMatrices` read a rig's: at rest at 0. */
function ownKeys(motion: Motion, tree: Record<string, FkBone>): CycleKey[] {
  const value = (name: string, v: number) => {
    if (SHARE.test(name)) return v - 1
    const pivot = /\.[xy]$/.test(name) ? tree[name.slice(0, -2)]?.pivot : undefined
    return pivot ? v / (FAR - pivot[1]!) : v
  }
  return motion.keys.map((key) => ({
    time: key.time,
    values: Object.fromEntries(
      Object.entries(key.values ?? {}).map(([name, v]) => [name, value(name, v)]),
    ),
    contact: new Set(),
    ease: key.ease ?? 'smooth',
  }))
}

function playedOf(
  meta: AssetMeta,
  tree: Record<string, FkBone>,
  id: string,
): Played | { error: string } {
  const rig = RIGS[meta.rig ?? '']
  const view = meta.view ?? ''
  const motions = rig ? rigMotions(rig.id, view) : (meta.motions ?? {})
  const ids = Object.keys(motions)
  if (!ids.includes(id))
    return {
      error: ids.length
        ? `${meta.id} has no motion "${id}": use one of ${ids.join(', ')}`
        : `${meta.id} has no ready motion: insert it without one`,
    }
  const motion = motions[id]!
  return rig
    ? {
        motion,
        keys: cycleKeys(motion, rig, { view, poses: meta.poses }),
        ground: meta.ground ?? null,
      }
    : { motion, keys: ownKeys(motion, tree), ground: FAR }
}

const at = (m: Mat, [x, y]: number[]): [number, number] => [
  m[0]! * x! + m[2]! * y! + m[4]!,
  m[1]! * x! + m[3]! * y! + m[5]!,
]

interface Frame {
  values: PoseValues
  contact: Set<string>
  mats: Record<string, Mat>
}

/** a foot's heel and toe on its drawing's bottom edge, in viewBox units */
type Soles = Record<string, [number[], number[]]>

/**
 * Per frame, the shift that puts the lowest planted foot on its setup line (between plants,
 * a value between theirs), and how far the planted feet move back in the cycle.
 */
function grounded(frames: Frame[], soles: Soles): { shifts: number[]; back: number } {
  const n = frames.length - 1
  const feet = ({ contact }: Frame) => [...contact].filter((id) => soles[id])
  const lifts = frames.map((frame) => {
    const off = feet(frame).map(
      (id) =>
        soles[id]![0][1]! - Math.max(...soles[id]!.map((point) => at(frame.mats[id]!, point)[1])),
    )
    return off.length ? Math.min(...off) : null
  })
  const planted = lifts.flatMap((v, i) => (v === null ? [] : [i]))
  const shifts = lifts.map((v, i) => {
    if (v !== null || !planted.length) return v ?? 0
    // a loop's flight may cross its seam
    const a = planted.filter((p) => p < i).at(-1) ?? planted.at(-1)! - n
    const b = planted.find((p) => p > i) ?? planted[0]! + n
    const [from, to] = [lifts[(a + n) % n] ?? 0, lifts[b % n] ?? 0]
    return from + ((to - from) * (i - a)) / (b - a)
  })
  let back = 0
  for (let i = 1; i <= n; i++) {
    const [was, now] = [frames[i - 1]!, frames[i]!]
    const moves = feet(now)
      .filter((id) => was.contact.has(id))
      .map((id) => {
        const [heel, toe] = soles[id]!
        const low = at(now.mats[id]!, heel)[1] > at(now.mats[id]!, toe)[1] ? heel : toe
        return at(was.mats[id]!, low)[0] - at(now.mats[id]!, low)[0]
      })
    if (moves.length) back += Math.max(...moves)
  }
  return { shifts, back }
}

const PROPS = ['x', 'y', 'rotate', 'sx', 'sy', 'opacity'] as const
const REST = { x: 0, y: 0, rotate: 0, sx: 1, sy: 1, opacity: 1 }
/** how far a dropped sample may be off the line between those kept: px, degrees, shares */
const SLACK = { x: 0.4, y: 0.4, rotate: 0.25, sx: 0.004, sy: 0.004, opacity: 0.004 }
type Sample = { offset: number } & typeof REST

/** `list` without the samples a straight line between their neighbours gives (Douglas-Peucker) */
function thinned(list: Sample[]): Sample[] {
  const keep = new Set([0, list.length - 1])
  const split = (a: number, b: number) => {
    let worst = 1
    let index = 0
    for (let i = a + 1; i < b; i++)
      for (const p of PROPS) {
        const line = list[a]![p] + ((list[b]![p] - list[a]![p]) * (i - a)) / (b - a)
        const off = Math.abs(list[i]![p] - line) / SLACK[p]
        if (off > worst) [worst, index] = [off, i]
      }
    if (!index) return
    keep.add(index)
    split(a, index)
    split(index, b)
  }
  split(0, list.length - 1)
  return list.filter((_, i) => keep.has(i))
}

const round = (v: number, per = 100) => Math.round(v * per) / per

export interface MovingAsset extends NativeAsset {
  /** px/s the planted feet of a motion that walks in place move back; 0 for any other */
  travel: number
}

/** The asset's native group (`assetElements`) with the motion `id` playing on its parts. */
export function movingAsset(
  svg: string,
  id: string,
  size: Parameters<typeof assetElements>[1],
  name?: string,
): MovingAsset | { error: string } {
  const native = assetElements(svg, size, name)
  const { group, meta, scale } = native
  const rig = RIGS[meta.rig ?? '']
  const tree: Record<string, FkBone> = {}
  for (const [bone, b] of Object.entries(meta.bones ?? {}))
    if (b.pivot?.length === 2)
      tree[bone] = { parent: rig?.bones[bone]?.parent ?? b.parent ?? null, pivot: b.pivot }
  const played = playedOf(meta, tree, id)
  if ('error' in played) return played
  const { motion, keys, ground } = played
  const names = [...new Set(keys.flatMap((key) => Object.keys(key.values)))]
  const frames = Array.from({ length: STEPS + 1 }, (_, i): Frame => {
    const { values, contact } = motionAt(keys, motion, names, (motion.duration * i) / STEPS)
    const turned = { ...values }
    for (const [bone, turns] of Object.entries(motion.spin ?? {}))
      turned[bone] = (values[bone] ?? 0) + (360 * turns * i) / STEPS
    return { values: turned, contact, mats: boneMatrices(tree, ground, turned) }
  })
  const parts = group.children.filter(
    (el): el is GroupElement => el.type === 'group' && !!tree[el.name ?? ''],
  )
  const soles: Soles = {}
  for (const part of parts)
    if (keys.some((key) => key.contact.has(part.name!))) {
      const [x, y] = [(group.x + part.x) / scale, (group.y + part.y + part.height) / scale]
      soles[part.name!] = [
        [x, y],
        [x + part.width / scale, y],
      ]
    }
  const { shifts, back } = grounded(frames, soles)
  // summed, not read off the matrix: whole turns count
  const turn = (values: PoseValues, bone: string | null): number =>
    bone && tree[bone] ? (values[bone] ?? 0) + turn(values, tree[bone].parent) : 0
  for (const part of parts) {
    const bone = part.name!
    const pivot = tree[bone]!.pivot
    const list = frames.map(({ values, mats }, i): Sample => {
      const [x, y] = at(mats[bone]!, pivot)
      const own = (channel: string) =>
        Math.max(0, round(1 + (values[`${bone}.${channel}`] ?? 0), 1000))
      return {
        offset: round(i / STEPS, 10000),
        x: round((x - pivot[0]!) * scale),
        y: round((y - pivot[1]! + shifts[i]!) * scale),
        rotate: round(turn(values, bone)),
        sx: own('scaleX'),
        sy: own('scaleY'),
        opacity: Math.min(1, own('opacity')),
      }
    })
    const moved = PROPS.filter((p) => list.some((k) => k[p] !== REST[p]))
    if (!moved.length) continue
    const kf = thinned(list).map(
      (k) => ({ offset: k.offset, ...Object.fromEntries(moved.map((p) => [p, k[p]])) }) as Keyframe,
    )
    part.animations = [
      {
        effect: 'keyframes',
        duration: motion.duration,
        delay: 0,
        trigger: motion.loop ? 'loop' : 'auto',
        order: 0,
        easing: 'linear',
        params: { kf: keyframesParam(kf) },
      },
    ]
  }
  const travel = motion.travel ? round((back * scale * 1000) / motion.duration, 10) : 0
  return { ...native, travel }
}

/**
 * Every ready motion of the asset file `svg` for its placed `parts`, at the size they have now:
 * the middle one of their scales, as a part may have been resized or taken out by hand.
 */
export function assetMotions(svg: string, parts: readonly GroupElement[]): AssetMotion[] {
  const { group, meta } = assetElements(svg, { width: 1000 })
  const scales = parts
    .flatMap((part) => {
      const drawn = group.children.find((el) => el.name === part.name)
      return drawn ? [(part.width + part.height) / (drawn.width + drawn.height)] : []
    })
    .sort((a, b) => a - b)
  const width = 1000 * (scales[scales.length >> 1] || 1)
  const ids = RIGS[meta.rig ?? '']
    ? rigMotionIds(meta.rig!, meta.view ?? '')
    : Object.keys(meta.motions ?? {})
  return ids.flatMap((id) => {
    const made = movingAsset(svg, id, { width })
    if ('error' in made) return []
    const steps = made.group.children.flatMap((el) =>
      el.animations?.[0] ? [[el.name!, el.animations[0]] as const] : [],
    )
    return [{ id, steps: new Map(steps) }]
  })
}

/**
 * `svg_asset_insert` with a `motion`: the picture source `src` of a library asset as a moving
 * group on `page`, placed as `svgPictureElement` places the picture.
 */
export function movingAssetElement(
  doc: Pick<ArtboardDocument, 'width' | 'height'>,
  page: Page,
  src: string,
  name: string,
  place: { motion?: unknown; pack?: string; width?: unknown; x?: unknown; y?: unknown },
): { element: GroupElement; travel: number } | { error: string } {
  const svg = svgText(src)
  if (!svg || !isLibraryAsset(svg)) return { error: `${name} has no ready motion` }
  const { width, x, y } = place
  const wide = typeof width === 'number' && width > 0 ? width : doc.width * 0.4
  const made = movingAsset(svg, String(place.motion), { width: Math.round(wide) }, name)
  if ('error' in made) return made
  const { group, frame, travel } = made
  if (place.pack) group.assetPack = place.pack
  const start = (v: unknown, centred: number) =>
    typeof v === 'number' && Number.isFinite(v) ? v : centred
  group.x = Math.round(start(x, (doc.width - frame.width) / 2) + group.x)
  group.y = Math.round(start(y, (pageHeight(doc, page) - frame.height) / 2) + group.y)
  return { element: group, travel }
}
