// SPDX-License-Identifier: Apache-2.0
/**
 * The exported website's orbit (docs/spec/scene3d-embed.md, Live 3D on exported websites):
 * drag, damping, zoom limits, keys and auto-rotation as plain numbers, no three.js and no
 * DOM, so the viewer's behaviour is unit-tested.
 */
import type { Model3dCamera } from '../../types'

interface Orbit {
  /** the camera now; `start` is where it began (Home goes back to it) */
  camera: Model3dCamera
  readonly start: Model3dCamera
  /** the glide after a drag, degrees per second */
  velocity: [number, number]
  /** the nearest and farthest distance */
  readonly limits: [number, number]
}

interface OrbitOptions {
  autoRotate?: boolean
  /** prefers-reduced-motion: no glide, no auto-rotation */
  reducedMotion?: boolean
}

/** degrees the model turns per pixel dragged over a box this tall */
const turnPerPixel = (height: number) => 180 / Math.max(120, height)
/** the auto-rotation, degrees per second */
const AUTO_DEGREES = 12
/** the glide halves in this many seconds */
const HALF_LIFE = 0.12
const KEY_DEGREES = 10
const KEY_ZOOM = 1.15

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180

/**
 * The zoom limits: nearest the start distance × 0.35 but outside the bounding sphere × 1.1,
 * never farther in than the start; farthest the start × 3.
 */
export function zoomLimits(start: number, radius: number): [number, number] {
  const near = Math.min(start, Math.max(start * 0.35, radius * 1.1))
  return [near, start * 3]
}

export function createOrbit(camera: Model3dCamera, radius: number): Orbit {
  const start = { ...camera, target: [...camera.target] as Model3dCamera['target'] }
  return {
    camera: { ...start, target: [...start.target] },
    start,
    velocity: [0, 0],
    limits: zoomLimits(start.distance, radius),
  }
}

function turn(orbit: Orbit, azimuth: number, elevation: number): void {
  orbit.camera.azimuth = wrap(orbit.camera.azimuth + azimuth)
  orbit.camera.elevation = clamp(orbit.camera.elevation + elevation, -89, 89)
}

/**
 * A drag of `dx`, `dy` pixels over a box `height` pixels tall, `dt` seconds after the last:
 * right turns the model to the right (the eye goes left), down tilts it towards the viewer.
 */
export function drag(orbit: Orbit, dx: number, dy: number, height: number, dt: number): void {
  const k = turnPerPixel(height)
  const da = -dx * k
  const de = dy * k
  turn(orbit, da, de)
  if (dt > 0) orbit.velocity = [da / dt, de / dt]
}

/** The pointer let go after resting: no glide. */
export function rest(orbit: Orbit): void {
  orbit.velocity = [0, 0]
}

/** nearer (`factor` < 1) or farther (> 1), within the limits */
export function zoom(orbit: Orbit, factor: number): void {
  if (!(factor > 0)) return
  const [near, far] = orbit.limits
  orbit.camera.distance = clamp(orbit.camera.distance * factor, near, far)
}

/**
 * One frame, `dt` seconds: the glide slows down (none with reduced motion) and the
 * auto-rotation turns. True while the model still moves (the frame loop keeps going).
 */
export function step(orbit: Orbit, dt: number, options: OrbitOptions = {}): boolean {
  let moving = false
  if (options.reducedMotion) orbit.velocity = [0, 0]
  const [va, ve] = orbit.velocity
  if (va || ve) {
    turn(orbit, va * dt, ve * dt)
    const keep = Math.pow(0.5, dt / HALF_LIFE)
    orbit.velocity = [va * keep, ve * keep]
    if (Math.hypot(...orbit.velocity) < 0.5) orbit.velocity = [0, 0]
    else moving = true
  }
  if (options.autoRotate && !options.reducedMotion) {
    turn(orbit, AUTO_DEGREES * dt, 0)
    moving = true
  }
  return moving
}

/** A key on the focused model; true when it was the viewer's. */
export function key(orbit: Orbit, name: string): boolean {
  orbit.velocity = [0, 0]
  switch (name) {
    case 'ArrowLeft':
      turn(orbit, -KEY_DEGREES, 0)
      return true
    case 'ArrowRight':
      turn(orbit, KEY_DEGREES, 0)
      return true
    case 'ArrowUp':
      turn(orbit, 0, KEY_DEGREES)
      return true
    case 'ArrowDown':
      turn(orbit, 0, -KEY_DEGREES)
      return true
    case '+':
    case '=':
      zoom(orbit, 1 / KEY_ZOOM)
      return true
    case '-':
    case '_':
      zoom(orbit, KEY_ZOOM)
      return true
    case 'Home':
      orbit.camera = { ...orbit.start, target: [...orbit.start.target] }
      return true
    default:
      return false
  }
}

/** the distance between two pointers, for a pinch */
export const spread = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y)
