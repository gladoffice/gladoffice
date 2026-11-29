// SPDX-License-Identifier: Apache-2.0
// The platformer's hero (docs/spec/fly-through.md, 3.1): a humanoid-v1 character's frames as
// bone matrices: the walk cycle sampled from the rig's `walk` motion, and the rest and jump frames
// taken from the rig's poses `idle`, `jump-crouch`, `jump-up`, `jump-down` and `land`, each with
// the asset's own poses laid over the rig's (the posing maths of `rig/pose.ts`, one copy); one
// picture per frame is drawn from the asset with each bone group's matrix, cached. A pixel
// character plays its own clips instead.
import {
  boneMatrices,
  cycleKeys,
  keyValues,
  motionAt,
  multiply,
  translate,
  withMatrices,
  type Mat,
  type MotionLibrary,
  type PoseValues,
  type Rig,
} from '../../rig/pose'
import type { StripHero } from '../../types-fly-through'
import { assetMeta, assetUrl, clipFrames, viewBoxOf } from './assets'
import { walkFrame, type HeroPose } from './jump'
import { svgDataUrl } from '../../utils/generated-icon'

/** the walk cycle's frames of a humanoid hero */
export const WALK_FRAMES = 8

/** the frames that are one pose of the rig each: the jump's crouch, push, flight and landing, and rest */
const POSE_FRAMES = ['jump-crouch', 'jump-up', 'jump-down', 'land', 'idle']

const round = (m: Mat) => m.map((n) => Math.round(n * 1e4) / 1e4)

/**
 * The frames `hero.frames` keeps (`walk-0` … `walk-7`, `jump-crouch`, `jump-up`, `jump-down`,
 * `land`, `idle`), each the bone matrices of that moment with the lowest foot on the asset's
 * ground line; null when the asset is not on this rig. The walk's are the rig's `walk` motion,
 * the others the rig's pose of the frame's name; the asset's own `poses` are laid over both. A
 * bone the rig does not have and that hangs on the root (a board) is not carried by the pose: it
 * keeps the place it has in the setup pose with the lowest foot on the ground line, so it stays
 * under the feet in every frame.
 */
export function sampleHeroFrames(
  svg: string,
  rig: Rig,
  library: MotionLibrary,
): Record<string, Record<string, number[]>> | null {
  const meta = assetMeta(svg)
  if (meta.rig !== rig.id || !meta.bones) return null
  const tree = Object.fromEntries(
    Object.entries(meta.bones)
      .filter(([, b]) => b.pivot)
      .map(([id, b]) => [
        id,
        { parent: rig.bones[id]?.parent ?? b.parent ?? null, pivot: b.pivot! },
      ]),
  )
  const ground = typeof meta.ground === 'number' ? meta.ground : null
  const asset = { view: meta.view ?? 'side', poses: meta.poses }
  const feet = ['foot-l', 'foot-r'].filter((id) => tree[id])
  // the drop that puts the lowest foot on the ground line: the arc, not the motion, lifts the hero
  const drop = (matrices: Record<string, Mat>): Mat => {
    const lowest = Math.max(
      ...feet.flatMap((id) =>
        [meta.bones![id]!.pivot!, meta.bones![id]!.tip ?? meta.bones![id]!.pivot!].map(
          ([x, y]) => matrices[id]![1]! * x! + matrices[id]![3]! * y! + matrices[id]![5]!,
        ),
      ),
    )
    return translate(0, ground! - lowest)
  }
  const standing = ground !== null && feet.length > 0
  // the board's drop: the setup pose's, whatever the pose
  const setup = standing ? drop(boneMatrices(tree, ground, {})) : null
  const onRoot = (id: string): boolean => {
    const parent = tree[id]?.parent
    return !rig.bones[id] && (!parent || parent === 'root' || onRoot(parent))
  }
  const frame = (values: PoseValues): Record<string, number[]> => {
    let matrices: Record<string, Mat> = boneMatrices(tree, ground, values)
    if (standing) {
      const down = drop(matrices)
      matrices = Object.fromEntries(
        Object.entries(matrices).map(([id, m]) => [id, multiply(onRoot(id) ? setup! : down, m)]),
      )
    }
    return Object.fromEntries(Object.entries(matrices).map(([id, m]) => [id, round(m)]))
  }
  const frames: Record<string, Record<string, number[]>> = {}
  const walk = library.motions.walk
  const keys = walk ? cycleKeys(walk, rig, asset) : []
  const names = [...new Set(keys.flatMap((key) => Object.keys(key.values)))]
  for (let i = 0; i < WALK_FRAMES; i++)
    frames[`walk-${i}`] = frame(
      walk ? motionAt(keys, walk, names, (i / WALK_FRAMES) * walk.duration).values : {},
    )
  for (const pose of POSE_FRAMES) frames[pose] = frame(keyValues(rig, asset, { time: 0, pose }))
  return frames
}

/** where the hero's picture goes: its viewBox, its feet's line, its height and its middle */
export interface HeroArt {
  svg: string
  pixel: boolean
  /** viewBox units */
  box: [number, number, number, number]
  ground: number
  /** the drawn height in viewBox units (feet to the top of the head) */
  tall: number
  /** the x the hero stands on, in viewBox units */
  middle: number
}

export function heroArt(svg: string): HeroArt {
  const meta = assetMeta(svg)
  const box = viewBoxOf(svg)
  const pixel = !!meta.pixel
  const ground = typeof meta.ground === 'number' ? meta.ground : box[1] + box[3]
  const points = Object.values(meta.bones ?? {}).flatMap((b) => [b.pivot, b.tip].filter(Boolean))
  const top = pixel || !points.length ? box[1] : Math.min(...points.map((p) => p![1]!))
  const sprite = meta.bones?.sprite?.pivot ?? meta.bones?.root?.pivot ?? meta.bones?.hips?.pivot
  return {
    svg,
    pixel,
    box,
    ground,
    tall: Math.max(1, ground - top),
    middle: sprite?.[0] ?? box[0] + box[2] / 2,
  }
}

const frameUrls = new Map<string, string>()

/**
 * The hero's picture in a pose at world x (the walk frame by distance): a humanoid's frame
 * drawn with its matrices, a pixel character's clip frame. Cached.
 */
export function heroFrameUrl(
  art: HeroArt,
  hero: StripHero,
  pose: HeroPose,
  x: number,
  H: number,
): string {
  if (art.pixel) {
    const clip = (name: string) => clipFrames(art.svg, name)
    const walk = clip('walk')
    const jump = clip('jump')
    const idle = clip('idle')
    const skin =
      pose === 'walk' && walk.length
        ? walk[walkFrame(x, H, walk.length)]
        : pose === 'jump-up' && jump.length
          ? jump[0]
          : pose === 'jump-down' && jump.length
            ? jump[jump.length - 1]
            : (idle[0] ?? walk[0])
    return assetUrl(art.svg, skin)
  }
  const name = pose === 'walk' ? `walk-${walkFrame(x, H, WALK_FRAMES)}` : pose
  const matrices = hero.frames?.[name] ?? hero.frames?.idle
  if (!matrices) return assetUrl(art.svg)
  // a hero's frames follow from its asset: the asset and the frame's name are the key
  const key = `${name}\n${art.svg}`
  let url = frameUrls.get(key)
  if (!url) {
    url = svgDataUrl(withMatrices(art.svg.replace(/<metadata>[\s\S]*?<\/metadata>/, ''), matrices))
    frameUrls.set(key, url)
  }
  return url
}
