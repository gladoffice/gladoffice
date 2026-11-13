// SPDX-License-Identifier: Apache-2.0
/**
 * What a 3D clip plays in an exported video (docs/spec/video.md, 12; scene3d.md, Phase 2 ›
 * Video): which of a GLB's animations play, from where and how fast, and the loop, read
 * from the file as the 3D editor opens it (`AnimationModel.open`, `Player`, `openModelClip`
 * in `@gladoffice/scene3d-core`; clip-plan.test.ts checks they agree). Plain numbers, no
 * three.js, so the exported viewer stays small and this is unit-tested.
 */

/** one animation that plays: its index in the file and its settings */
interface PlannedAction {
  index: number
  /** the scene clip (its own seconds), else a model clip (trimmed, looped, at its speed) */
  scene: boolean
  start: number
  end: number
  loop: boolean
  speed: number
}

interface ClipPlan {
  /** seconds after which the clip starts again; 0: nothing plays (the rest pose) */
  loop: number
  actions: PlannedAction[]
  /**
   * the id of the scene's active camera when it, or any ancestor, has keys: the clip is drawn from it, the
   * element's turn ignored (core's openModelClip; scene3d.md, Phase 2 › Video); the viewer
   * takes it only when it is a perspective camera, as core does
   */
  camera?: string
}

/** the 3D editor's scene and speed limits (core's `ANIM_LIMITS`) */
const MIN_DURATION = 1
const MAX_DURATION = 600
const MIN_SPEED = 0.05
const MAX_SPEED = 20
const DEFAULT_DURATION = 5
const EPS = 1e-4

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const round = (n: number) => Math.round(n * 1e6) / 1e6 || 0

interface SavedClip {
  name?: unknown
  start?: unknown
  end?: unknown
  loop?: unknown
  speed?: unknown
  playing?: unknown
}

/**
 * The plan of a GLB: `extras` its scene's `extras.gladoffice` (what the 3D editor saved, or
 * nothing), `animations` its glTF animations in file order. A plain GLB plays its first
 * clip; a saved one what was saved, with the scene clip when it has keys.
 */
export function clipPlan(
  extras: unknown,
  animations: readonly { name: string; duration: number }[],
  /** a node's ancestors' ids (the viewer reads them from the loaded scene) */
  ancestors: (id: string) => readonly string[] = () => [],
): ClipPlan {
  const x = (extras && typeof extras === 'object' ? extras : {}) as {
    sceneClip?: unknown
    duration?: unknown
    tracks?: unknown
    clips?: unknown
    activeCamera?: unknown
  }
  const duration =
    finite(x.duration) && x.duration >= MIN_DURATION && x.duration <= MAX_DURATION
      ? x.duration
      : DEFAULT_DURATION
  const ours = typeof x.sceneClip === 'string' && Array.isArray(x.tracks)
  const actions: PlannedAction[] = []
  let sceneIndex = -1
  if (ours) sceneIndex = animations.findIndex((a) => a.name === x.sceneClip)
  const keyed = ours && (x.tracks as unknown[]).length > 0
  if (keyed && sceneIndex >= 0)
    actions.push({ index: sceneIndex, scene: true, start: 0, end: duration, loop: true, speed: 1 })
  const settings = (Array.isArray(x.clips) ? x.clips : []) as (SavedClip | null)[]
  // the model clips: every animation but the scene clip, with the settings saved for it
  const rest = animations
    .map((clip, index) => ({ clip, index }))
    .filter(({ index }) => index !== sceneIndex)
  rest.forEach(({ clip, index }, i) => {
    const length = clip.duration
    const entry: PlannedAction = {
      index,
      scene: false,
      start: 0,
      end: round(length),
      loop: true,
      speed: 1,
    }
    // as when a model is added: the first clip plays unless the file says
    let playing = i === 0
    const s =
      settings[i]?.name === clip.name ? settings[i] : settings.find((c) => c?.name === clip.name)
    if (s && typeof s === 'object') {
      if (finite(s.start) && s.start >= 0 && s.start < length) entry.start = s.start
      if (finite(s.end) && s.end > entry.start && s.end <= length + EPS) entry.end = s.end
      if (typeof s.loop === 'boolean') entry.loop = s.loop
      if (finite(s.speed) && s.speed >= MIN_SPEED && s.speed <= MAX_SPEED) entry.speed = s.speed
      if (typeof s.playing === 'boolean') playing = s.playing
    }
    if (playing) actions.push(entry)
  })
  // the loop: the scene clip when it has keys, else the longest playing model clip
  const played = actions.filter((a) => !a.scene).map((a) => (a.end - a.start) / a.speed)
  const loop = Math.min(MAX_DURATION, keyed ? duration : Math.max(0, ...played))
  const active = x.activeCamera
  // keyed on itself or on any ancestor (a camera on an animated dolly)
  const keyedIds = new Set(
    ours
      ? (x.tracks as unknown[])
          .map((t) => t as { id?: unknown; keys?: unknown } | null)
          .filter((t) => Array.isArray(t?.keys) && (t!.keys as unknown[]).length > 0)
          .map((t) => t!.id)
      : [],
  )
  const cameraKeyed =
    typeof active === 'string' &&
    (keyedIds.has(active) || ancestors(active).some((id) => keyedIds.has(id)))
  return { loop, actions, ...(cameraKeyed ? { camera: active as string } : {}) }
}

/** an action's own time `t` seconds into the clip's loop (core's `Player`) */
export function actionTime(action: PlannedAction, t: number): number {
  if (action.scene) return Math.min(Math.max(0, t), action.end)
  const length = action.end - action.start
  if (length <= 0) return action.start
  const local = Math.max(0, t) * action.speed
  return action.start + (action.loop ? local % length : Math.min(local, length))
}

/** the time in the loop for `seconds` on the element's clock */
export const loopTime = (plan: ClipPlan, seconds: number): number =>
  plan.loop > 0 && Number.isFinite(seconds) ? Math.max(0, seconds) % plan.loop : 0

/** the CSS animation a 3D clip's box takes its time from (`./clips.ts` writes it) */
export const CLOCK = 'artboard-model3d-clock'

/**
 * Seconds on a 3D clip's clock: its box's `CLOCK` animation's time less its delay (the
 * scene's time in a deck, the clip's in HyperFrames); null before it starts or without it.
 */
export function clockSeconds(box: { getAnimations(): Animation[] }): number | null {
  const clock = box
    .getAnimations()
    .find((a) => (a as Animation & { animationName?: string }).animationName === CLOCK)
  if (!clock || clock.currentTime === null) return null
  const delay = Number(clock.effect?.getTiming().delay) || 0
  const seconds = (Number(clock.currentTime) - delay) / 1000
  return seconds >= 0 ? seconds : null
}
