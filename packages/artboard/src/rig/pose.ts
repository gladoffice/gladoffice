// SPDX-License-Identifier: Apache-2.0
// The standard rigs' posing maths, one copy (docs/spec/svg-asset-library.md, 6 and 10): a
// motion's keys sampled in time (the mirrored half added) and the forward kinematics that
// turns pose values into one matrix per bone. Used by the SVG Vector editor's motion library
// (`apps/svg/src/library/motion.ts`), the asset checker (`tools/svg-assets/lib/pose.mjs`)
// and the platformer fly-through's hero (`fly-through/strip/hero.ts`). Pure, no imports, so Node runs it
// straight from the asset tools.

/** Bone rotations in degrees relative to the setup pose, plus `<bone>.x` and `<bone>.y` shifts. */
export type PoseValues = Record<string, number>

export interface RigBone {
  parent: string | null
  required: boolean
  parts: boolean
  dir?: number
  tol?: number
  dirFront?: number
  tolFront?: number
  next?: string
  tip?: boolean
}

export interface RigIk {
  id: string
  bones: [string, string]
  target: string
  bend: 'knee-forward' | 'elbow-back'
}

export interface RigPose {
  views: string[]
  bones: PoseValues
  bonesFront?: PoseValues
  /** the foot (or paw) bones on the ground in this pose (the checker's `contact` rule) */
  contact?: string[]
  'hips.x'?: number
  'hips.y'?: number
  'body.x'?: number
  'body.y'?: number
}

export interface Rig {
  id: string
  views: string[]
  bones: Record<string, RigBone>
  ik: RigIk[]
  /** named bone groups a motion can be limited to when it is blended (`upperBody`, `lowerBody`) */
  masks?: Record<string, string[]>
  poses: Record<string, RigPose>
}

export interface MotionKey {
  /** ms from the start of the cycle */
  time: number
  /** a standard pose of the rig (the asset's overrides applied) */
  pose?: string
  /** values on top of the pose */
  values?: PoseValues
  /** values on top of the pose in the front view */
  valuesFront?: PoseValues
  /** the foot (or paw) bones on the ground at this key */
  contact?: string[]
  /** how the values travel to the next key; `smooth` by default */
  ease?: 'smooth' | 'linear' | 'inOut' | 'hold'
}

export interface Motion {
  views: string[]
  /** one cycle (loop) or the whole motion (once), in ms */
  duration: number
  loop: boolean
  /** the keys are the first half of the cycle; the second half repeats them with -l and -r swapped */
  mirror?: boolean
  /** the character moves forward at the speed its planted feet give */
  travel?: boolean
  keys: MotionKey[]
}

export interface MotionLibrary {
  rig: string
  motions: Record<string, Motion>
}

/** what posing needs to know of an asset: its view and its own values for the standard poses */
export interface PosedAsset {
  view: string
  poses?: Record<string, Record<string, number>>
}

// ───────────────────────── matrices: [a, b, c, d, e, f] as in SVG's matrix()

export type Mat = number[]

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0]

export function multiply(m: Mat, n: Mat): Mat {
  return [
    m[0]! * n[0]! + m[2]! * n[1]!,
    m[1]! * n[0]! + m[3]! * n[1]!,
    m[0]! * n[2]! + m[2]! * n[3]!,
    m[1]! * n[2]! + m[3]! * n[3]!,
    m[0]! * n[4]! + m[2]! * n[5]! + m[4]!,
    m[1]! * n[4]! + m[3]! * n[5]! + m[5]!,
  ]
}

/** Rotation by `deg` (clockwise on screen, as SVG) about the point (px, py). */
export function rotateAbout(deg: number, px: number, py: number): Mat {
  const r = (deg * Math.PI) / 180
  const cos = Math.cos(r)
  const sin = Math.sin(r)
  return [cos, sin, -sin, cos, px - cos * px + sin * py, py - sin * px - cos * py]
}

export function translate(tx: number, ty: number): Mat {
  return [1, 0, 0, 1, tx, ty]
}

// ───────────────────────── motions in time

export interface CycleKey {
  time: number
  values: PoseValues
  contact: Set<string>
  ease: NonNullable<MotionKey['ease']>
}

/** `-l` and `-r` swapped, also in a `<bone>.y` name. */
export const mirrorId = (id: string) =>
  id.replace(
    /-([lr])(\.y)?$/,
    (_, side: string, lift = '') => `-${side === 'l' ? 'r' : 'l'}${lift}`,
  )

/** A key's values for this asset: the rig's pose, the asset's overrides, then the key's own. */
export function keyValues(rig: Rig, asset: PosedAsset, key: MotionKey): PoseValues {
  const front = asset.view === 'front'
  let values: PoseValues = {}
  const pose = key.pose ? rig.poses[key.pose] : undefined
  if (pose) {
    values = { ...(front && pose.bonesFront ? pose.bonesFront : pose.bones) }
    for (const lift of ['hips.x', 'hips.y', 'body.x', 'body.y'] as const)
      if (pose[lift] !== undefined) values[lift] = pose[lift]!
    values = { ...values, ...(asset.poses?.[key.pose!] ?? {}) }
  }
  return { ...values, ...((front && key.valuesFront) || key.values || {}) }
}

/** The keys of one cycle, the mirrored half added. */
export function cycleKeys(motion: Motion, rig: Rig, asset: PosedAsset): CycleKey[] {
  const keys = motion.keys.map((key) => ({
    time: key.time,
    values: keyValues(rig, asset, key),
    contact: new Set(key.contact ?? []),
    ease: key.ease ?? 'smooth',
  }))
  if (!motion.mirror) return keys
  const half = motion.duration / 2
  return [
    ...keys,
    ...keys.map((key) => ({
      ...key,
      time: key.time + half,
      values: Object.fromEntries(Object.entries(key.values).map(([id, v]) => [mirrorId(id), v])),
      contact: new Set([...key.contact].map(mirrorId)),
    })),
  ]
}

/** The motion at `time` (ms from its start): its values and the feet planted. */
export function motionAt(
  keys: CycleKey[],
  motion: Motion,
  names: string[],
  time: number,
): { values: PoseValues; contact: Set<string> } {
  const count = keys.length
  const key = (index: number) =>
    motion.loop
      ? {
          ...keys[((index % count) + count) % count]!,
          time:
            keys[((index % count) + count) % count]!.time +
            Math.floor(index / count) * motion.duration,
        }
      : keys[Math.min(count - 1, Math.max(0, index))]!
  let t = time
  if (motion.loop) {
    t = ((t % motion.duration) + motion.duration) % motion.duration
    // a time a rounding error short of the next cycle is its start
    if (t > motion.duration - 1e-6) t = 0
  } else if (t >= keys[count - 1]!.time)
    return { values: keys[count - 1]!.values, contact: keys[count - 1]!.contact }
  else if (t <= keys[0]!.time) return { values: keys[0]!.values, contact: keys[0]!.contact }
  // a time a rounding error short of a key is at that key
  let index = 0
  while (index < count - 1 && keys[index + 1]!.time <= t + 1e-6) index += 1
  const from = key(index)
  const to = key(index + 1)
  const span = to.time - from.time
  const u = span > 0 ? Math.max(0, (t - from.time) / span) : 0
  const contact =
    u < 1e-9 ? from.contact : new Set([...from.contact].filter((foot) => to.contact.has(foot)))
  const before = key(index - 1).values
  const after = key(index + 2).values
  const values: PoseValues = {}
  for (const name of names) {
    const v0 = from.values[name] ?? 0
    const v1 = to.values[name] ?? 0
    if (from.ease === 'hold') values[name] = v0
    else if (from.ease === 'linear') values[name] = v0 + (v1 - v0) * u
    else if (from.ease === 'inOut') values[name] = v0 + (v1 - v0) * u * u * (3 - 2 * u)
    else {
      // Catmull-Rom through the neighbouring keys (a once motion's ends repeat themselves).
      const vp = motion.loop || index > 0 ? (before[name] ?? 0) : v0
      const vn = motion.loop || index + 2 < count ? (after[name] ?? 0) : v1
      values[name] =
        0.5 *
        (2 * v0 +
          (-vp + v1) * u +
          (2 * vp - 5 * v0 + 4 * v1 - vn) * u * u +
          (-vp + 3 * v0 - 3 * v1 + vn) * u * u * u)
    }
  }
  return { values, contact }
}

// ───────────────────────── forward kinematics

/** a bone as posing needs it: its parent and its pivot in the asset's viewBox */
export interface FkBone {
  parent: string | null
  pivot: number[]
}

/**
 * The matrix of each bone in a pose: D = D(parent) · rotation about its own pivot; a
 * `<bone>.x` or `<bone>.y` value shifts the bone by that share of its height above `ground`.
 */
export function boneMatrices(
  tree: Record<string, FkBone>,
  ground: number | null,
  values: PoseValues,
): Record<string, Mat> {
  const out: Record<string, Mat> = {}
  const visit = (id: string): Mat => {
    if (out[id]) return out[id]
    const b = tree[id]!
    let m = b.parent && tree[b.parent] ? visit(b.parent) : IDENTITY
    const shift = values[`${id}.x`]
    const lift = values[`${id}.y`]
    if ((typeof shift === 'number' || typeof lift === 'number') && ground !== null) {
      const leg = ground - b.pivot[1]!
      m = multiply(m, translate((shift ?? 0) * leg, (lift ?? 0) * leg))
    }
    const deg = values[id]
    if (typeof deg === 'number' && deg !== 0)
      m = multiply(m, rotateAbout(deg, b.pivot[0]!, b.pivot[1]!))
    out[id] = m
    return m
  }
  for (const id of Object.keys(tree)) visit(id)
  return out
}

const fmt = (n: number) => String(Math.round(n * 10000) / 10000)

/** The asset's text with each bone group that moves given its matrix as a transform. */
export function withMatrices(text: string, matrices: Record<string, Mat>): string {
  return text.replace(
    /<g(\s[^>]*?)data-gladoffice-bone="([^"]+)"([^>]*)>/g,
    (whole, before: string, bone: string, after: string) => {
      const m = matrices[bone]
      if (!m) return whole
      return `<g${before}data-gladoffice-bone="${bone}"${after} transform="matrix(${m.map(fmt).join(' ')})">`
    },
  )
}
