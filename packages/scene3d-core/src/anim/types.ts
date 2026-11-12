// SPDX-License-Identifier: Apache-2.0
/** The plain JSON of animation (docs/spec/scene3d.md, Phase 2: animation). */

/** how a key goes on to the next one */
export type Ease = 'linear' | 'step' | 'smooth'

/**
 * A keyable property: `position`, `rotation` (degrees, Euler XYZ), `scale`, `visible`;
 * on a primitive the material's `color`, `opacity`, `emissiveIntensity`; on a light its
 * `color` and `intensity`; on a perspective camera `fov`; on a model `morph:<target name>`.
 */
export type AnimProperty =
  | 'position'
  | 'rotation'
  | 'scale'
  | 'visible'
  | 'color'
  | 'opacity'
  | 'emissiveIntensity'
  | 'intensity'
  | 'fov'
  | `morph:${string}`

/** `[x, y, z]` (position, rotation in degrees, scale), a number, true or false, or `#rrggbb` */
export type KeyValue = [number, number, number] | number | boolean | string

export interface AnimKey {
  /** seconds */
  time: number
  value: KeyValue
  /** to the next key; `visible` is always `step` */
  ease: Ease
}

/** one property of one node in the scene clip; keys in time order */
export interface AnimTrack {
  id: string
  property: AnimProperty
  keys: AnimKey[]
}

/** a clip of `describeAnimation()` */
export interface ClipInfo {
  /** `scene` for the scene clip; `c1`, `c2`, … for a model's clips */
  id: string
  name: string
  scene: boolean
  /** the model node the clip animates, or null (the scene clip, or a clip of several nodes) */
  model: string | null
  /** seconds: the clip's own length (the scene clip: its duration) */
  duration: number
  /** the trim, in the clip's own seconds */
  start: number
  end: number
  loop: boolean
  speed: number
  /** plays with the timeline */
  playing: boolean
}

/** `describeAnimation()`: plain JSON for the timeline and the AI */
export interface AnimationInfo {
  /** the scene clip's length, seconds */
  duration: number
  /** the timeline's frame rate */
  fps: number
  /** the scene clip first, then the models' clips */
  clips: ClipInfo[]
  /** the scene clip's tracks */
  tracks: AnimTrack[]
}

export type AnimOp =
  | { op: 'key'; id: string; property: AnimProperty; time: number; value?: KeyValue; ease?: Ease }
  | { op: 'unkey'; id: string; property: AnimProperty; time: number }
  | { op: 'retime'; id: string; property: AnimProperty; from: number; to: number }
  | {
      op: 'clip'
      clip: string
      name?: string
      start?: number
      end?: number
      loop?: boolean
      speed?: number
      playing?: boolean
    }
  | { op: 'clipRemove'; clip: string }
  | { op: 'duration'; seconds?: number; fps?: number }

export const FRAME_RATES = [24, 25, 30, 60] as const
export const ANIM_LIMITS = {
  minDuration: 1,
  maxDuration: 600,
  minSpeed: 0.05,
  maxSpeed: 20,
  keysPerTrack: 10_000,
} as const
