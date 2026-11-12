// SPDX-License-Identifier: Apache-2.0
/**
 * Keyable properties and the three.js tracks of the scene clip (docs/spec/scene3d.md,
 * Phase 2: animation). A key's ease applies from it to the next key, so one track may mix
 * eases; `KeyInterpolant` plays that, and the glTF writer gets standard tracks (one
 * interpolation each, sampled at 30 per second where the eases are mixed).
 */
import {
  BooleanKeyframeTrack,
  Color,
  ColorKeyframeTrack,
  Euler,
  InterpolateDiscrete,
  InterpolateLinear,
  Interpolant,
  MathUtils,
  NumberKeyframeTrack,
  Quaternion,
  QuaternionKeyframeTrack,
  VectorKeyframeTrack,
  type Camera,
  type KeyframeTrack,
  type Light,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
  type PerspectiveCamera,
  type TypedArray,
} from 'three'
import { COLOR } from '../doc/material'
import { dataOf } from '../doc/nodes'
import type { AnimKey, AnimProperty, AnimTrack, Ease, KeyValue } from './types'

/** two key times closer than this are the same time */
export const EPS = 1e-4
export const EASES: readonly Ease[] = ['linear', 'step', 'smooth']
/** samples per second where a written track mixes eases */
const BAKE_RATE = 30

const round = (n: number, d = 1e6) => {
  const r = Math.round(n * d) / d
  return r === 0 ? 0 : r
}
const isVec3 = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n))

/** the meshes under `o` (itself included) that have the morph target `name` */
function morphMeshes(o: Object3D, name: string): Mesh[] {
  const out: Mesh[] = []
  o.traverse((m) => {
    const dict = (m as Mesh).morphTargetDictionary
    if (dict && dict[name] !== undefined && (m as Mesh).morphTargetInfluences) out.push(m as Mesh)
  })
  return out
}

/** the properties a node can key, in the order the timeline lists them */
export function keyable(o: Object3D): AnimProperty[] {
  const list: AnimProperty[] = ['position', 'rotation', 'scale', 'visible']
  const kind = dataOf(o)?.kind
  if (kind === 'primitive') list.push('color', 'opacity', 'emissiveIntensity')
  if (kind === 'light') list.push('color', 'intensity')
  if (kind === 'camera' && (o as PerspectiveCamera).isPerspectiveCamera) list.push('fov')
  if (kind === 'model') {
    const names = new Set<string>()
    o.traverse((m) => {
      for (const name of Object.keys((m as Mesh).morphTargetDictionary ?? {})) names.add(name)
    })
    for (const name of names) list.push(`morph:${name}`)
  }
  return list
}

/** why `property` is not keyable on `o`, or null */
export function propertyError(o: Object3D, property: unknown): string | null {
  if (typeof property !== 'string') return 'property must be a property name'
  const list = keyable(o)
  if (list.includes(property as AnimProperty)) return null
  return `a ${dataOf(o)?.kind ?? 'node'} has no keyable property "${property}" (it has ${list.join(', ')})`
}

/** the property's present value on `o` */
export function presentValue(o: Object3D, property: AnimProperty): KeyValue {
  const material = (o as Mesh).material as MeshStandardMaterial
  switch (property) {
    case 'position':
      return o.position.toArray().map((n) => round(n)) as [number, number, number]
    case 'scale':
      return o.scale.toArray().map((n) => round(n)) as [number, number, number]
    case 'rotation': {
      const e = new Euler().setFromQuaternion(o.quaternion, 'XYZ')
      return [e.x, e.y, e.z].map((r) => round(MathUtils.radToDeg(r))) as [number, number, number]
    }
    case 'visible':
      return o.visible
    case 'color':
      return `#${((o as Light).isLight ? (o as Light).color : material.color).getHexString()}`
    case 'opacity':
      return round(material.opacity)
    case 'emissiveIntensity':
      return round(material.emissiveIntensity)
    case 'intensity':
      return round((o as Light).intensity)
    case 'fov':
      return round((o as PerspectiveCamera).fov)
    default: {
      const name = property.slice('morph:'.length)
      const mesh = morphMeshes(o, name)[0]
      return round(mesh?.morphTargetInfluences?.[mesh.morphTargetDictionary![name]!] ?? 0)
    }
  }
}

/** why `value` is not a value of `property`, or null */
export function valueError(property: AnimProperty, value: unknown): string | null {
  switch (property) {
    case 'position':
    case 'rotation':
    case 'scale':
      return isVec3(value) ? null : `the value of ${property} must be [x, y, z]`
    case 'visible':
      return typeof value === 'boolean' ? null : 'the value of visible must be true or false'
    case 'color':
      return typeof value === 'string' && COLOR.test(value)
        ? null
        : 'the value of color must be #rrggbb'
    case 'opacity':
      return typeof value === 'number' && value >= 0 && value <= 1
        ? null
        : 'the value of opacity must be a number from 0 to 1'
    case 'fov':
      return typeof value === 'number' && value >= 1 && value <= 179
        ? null
        : 'the value of fov must be a number from 1 to 179'
    case 'emissiveIntensity':
    case 'intensity':
      return typeof value === 'number' && Number.isFinite(value) && value >= 0
        ? null
        : `the value of ${property} must be a number of 0 or more`
    default:
      return typeof value === 'number' && Number.isFinite(value)
        ? null
        : 'the value of a morph target must be a number'
  }
}

/** a key value as it is stored: rounded, colours in lower case */
export function cleanValue(value: KeyValue): KeyValue {
  if (Array.isArray(value)) return value.map((n) => round(n)) as [number, number, number]
  if (typeof value === 'number') return round(value)
  if (typeof value === 'string') return value.toLowerCase()
  return value
}

type Layout = 'vector' | 'quaternion' | 'color' | 'number' | 'boolean'

/** what a track drives on `o`: three.js track names and the value layout */
function targetsOf(o: Object3D, property: AnimProperty): { names: string[]; layout: Layout } {
  const at = (path: string) => [`${o.uuid}.${path}`]
  switch (property) {
    case 'position':
    case 'scale':
      return { names: at(property), layout: 'vector' }
    case 'rotation':
      return { names: at('quaternion'), layout: 'quaternion' }
    case 'visible':
      return { names: at('visible'), layout: 'boolean' }
    case 'color':
      return {
        names: at((o as Light).isLight ? 'color' : 'material.color'),
        layout: 'color',
      }
    case 'opacity':
    case 'emissiveIntensity':
      return { names: at(`material.${property}`), layout: 'number' }
    case 'intensity':
    case 'fov':
      return { names: at(property), layout: 'number' }
    default: {
      const name = property.slice('morph:'.length)
      return {
        names: morphMeshes(o, name).map((m) => `${m.uuid}.morphTargetInfluences[${name}]`),
        layout: 'number',
      }
    }
  }
}

const quaternion = new Quaternion()
const euler = new Euler()
const color = new Color()

/** the keys' values as one flat list in the track's layout (quaternions on one hemisphere) */
function flatValues(keys: AnimKey[], layout: Layout): number[] {
  const out: number[] = []
  for (const key of keys) {
    const v = key.value
    if (layout === 'vector') out.push(...(v as number[]))
    else if (layout === 'number') out.push(v as number)
    else if (layout === 'color') out.push(...color.set(v as string).toArray())
    else if (layout === 'quaternion') {
      const [x, y, z] = (v as number[]).map((d) => MathUtils.degToRad(d))
      quaternion.setFromEuler(euler.set(x!, y!, z!, 'XYZ'))
      const n = out.length
      // the short way round from the key before
      if (
        n &&
        quaternion.x * out[n - 4]! +
          quaternion.y * out[n - 3]! +
          quaternion.z * out[n - 2]! +
          quaternion.w * out[n - 1]! <
          0
      )
        quaternion.set(-quaternion.x, -quaternion.y, -quaternion.z, -quaternion.w)
      out.push(quaternion.x, quaternion.y, quaternion.z, quaternion.w)
    }
  }
  return out
}

/** automatic tangents (per second): the slope through the neighbours; flat at the ends */
function tangentsOf(times: ArrayLike<number>, values: ArrayLike<number>, size: number) {
  const n = times.length
  const out = new Float32Array(values.length)
  for (let k = 1; k < n - 1; k++) {
    const dt = times[k + 1]! - times[k - 1]!
    for (let i = 0; i < size; i++)
      out[k * size + i] = (values[(k + 1) * size + i]! - values[(k - 1) * size + i]!) / dt
  }
  return out
}

/**
 * Plays a track whose keys each name the ease to the next key: step holds, linear
 * interpolates (slerp for rotations), smooth is a cubic Hermite with automatic tangents,
 * as glTF CUBICSPLINE evaluates it.
 */
export class KeyInterpolant extends Interpolant {
  private readonly tangents: Float32Array | null
  constructor(
    times: TypedArray,
    values: TypedArray,
    size: number,
    result: TypedArray | null | undefined,
    private readonly eases: readonly Ease[],
    private readonly rotation: boolean,
  ) {
    // null: the mixer gives the buffer when it binds the track
    super(times, values, size, result as TypedArray)
    this.tangents = eases.includes('smooth') ? tangentsOf(times, values, size) : null
  }

  interpolate_(i1: number, t0: number, t: number, t1: number): TypedArray {
    const r = this.resultBuffer
    const v = this.sampleValues
    const n = this.valueSize
    const a = (i1 - 1) * n
    const b = i1 * n
    const ease = this.eases[i1 - 1]
    if (ease === 'step') {
      for (let i = 0; i < n; i++) r[i] = v[a + i]!
      return r
    }
    const s = (t - t0) / (t1 - t0)
    if (ease === 'smooth' && this.tangents) {
      const m = this.tangents
      const dt = t1 - t0
      const s2 = s * s
      const s3 = s2 * s
      const h00 = 2 * s3 - 3 * s2 + 1
      const h10 = s3 - 2 * s2 + s
      const h01 = -2 * s3 + 3 * s2
      const h11 = s3 - s2
      for (let i = 0; i < n; i++)
        r[i] = h00 * v[a + i]! + h10 * dt * m[a + i]! + h01 * v[b + i]! + h11 * dt * m[b + i]!
      if (this.rotation) {
        const len = Math.hypot(r[0]!, r[1]!, r[2]!, r[3]!) || 1
        for (let i = 0; i < 4; i++) r[i] = r[i]! / len
      }
      return r
    }
    if (this.rotation) {
      Quaternion.slerpFlat(
        r as unknown as number[],
        0,
        v as unknown as number[],
        a,
        v as unknown as number[],
        b,
        s,
      )
      return r
    }
    for (let i = 0; i < n; i++) r[i] = v[a + i]! + (v[b + i]! - v[a + i]!) * s
    return r
  }
}

type Factory = ((this: KeyframeTrack, result?: TypedArray | null) => Interpolant) & {
  isInterpolantFactoryMethodGLTFCubicSpline?: boolean
}
const factoryOf = (track: KeyframeTrack) => track as unknown as { createInterpolant: Factory }

function makeTrack(name: string, layout: Layout, times: number[], values: number[]) {
  if (layout === 'quaternion') return new QuaternionKeyframeTrack(name, times, values)
  if (layout === 'vector') return new VectorKeyframeTrack(name, times, values)
  if (layout === 'color') return new ColorKeyframeTrack(name, times, values)
  return new NumberKeyframeTrack(name, times, values)
}

/** gives `track` the interpolant of our keys */
function withKeyInterpolant(track: KeyframeTrack, eases: Ease[], rotation: boolean) {
  factoryOf(track).createInterpolant = function (this: KeyframeTrack, result?: TypedArray | null) {
    return new KeyInterpolant(this.times, this.values, this.getValueSize(), result, eases, rotation)
  }
  return track
}

/** the three.js tracks that play `track` on `o` (empty when nothing there is driven) */
export function playTracks(track: AnimTrack, o: Object3D): KeyframeTrack[] {
  const { names, layout } = targetsOf(o, track.property)
  const times = track.keys.map((k) => k.time)
  if (layout === 'boolean')
    return names.map(
      (name) =>
        new BooleanKeyframeTrack(
          name,
          times,
          track.keys.map((k) => k.value as boolean),
        ),
    )
  const values = flatValues(track.keys, layout)
  const eases = track.keys.map((k) => k.ease)
  return names.map((name) =>
    withKeyInterpolant(makeTrack(name, layout, times, values), eases, layout === 'quaternion'),
  )
}

/**
 * The tracks a glTF file gets for `track`: translation, rotation, scale and morph weights
 * (glTF's own channels; the other properties are kept only in our extras). One
 * interpolation per channel: the keys' own when they share one, else sampled linearly.
 */
export function exportTracks(track: AnimTrack, o: Object3D): KeyframeTrack[] {
  const { names, layout } = targetsOf(o, track.property)
  const morph = track.property.startsWith('morph:')
  if (!['position', 'rotation', 'scale'].includes(track.property) && !morph) return []
  const keys = track.keys
  const times = keys.map((k) => k.time)
  const values = flatValues(keys, layout)
  const eases = new Set(keys.slice(0, -1).map((k) => k.ease))
  const ease = eases.size <= 1 ? ([...eases][0] ?? 'linear') : null
  const rotation = layout === 'quaternion'
  if (ease === 'linear' || ease === 'step')
    return names.map((name) => {
      const t = makeTrack(name, layout, times, values)
      t.setInterpolation(ease === 'step' ? InterpolateDiscrete : InterpolateLinear)
      return t
    })
  const size = layout === 'quaternion' ? 4 : layout === 'number' ? 1 : 3
  const play = new KeyInterpolant(
    new Float32Array(times),
    new Float32Array(values),
    size,
    undefined,
    keys.map((k) => k.ease),
    rotation,
  )
  if (ease === 'smooth' && !morph) {
    // glTF CUBICSPLINE: in-tangent, value, out-tangent per key
    const m = tangentsOf(times, values, size)
    const out: number[] = []
    for (let k = 0; k < times.length; k++) {
      const slice = (from: ArrayLike<number>) =>
        Array.from({ length: size }, (_, i) => from[k * size + i]!)
      out.push(...slice(m), ...slice(values), ...slice(m))
    }
    return names.map((name) => {
      const t = makeTrack(name, layout, times, out)
      const factory: Factory = () => play
      factory.isInterpolantFactoryMethodGLTFCubicSpline = true
      factoryOf(t).createInterpolant = factory
      return t
    })
  }
  // mixed eases (or smooth morph weights, which glTF writers merge linearly): sampled
  const first = times[0]!
  const last = times.at(-1)!
  const samples = new Set(times)
  for (let t = first; t < last; t += 1 / BAKE_RATE) samples.add(round(t))
  const sampled = [...samples].sort((x, y) => x - y)
  const out: number[] = []
  for (const t of sampled) out.push(...play.evaluate(t))
  return names.map((name) => makeTrack(name, layout, sampled, out))
}

/** the cameras and materials whose driven values need a refresh after a pose */
export function refreshAfterPose(o: Object3D, property: AnimProperty) {
  if (property === 'fov') (o as Camera as PerspectiveCamera).updateProjectionMatrix()
  if (property === 'opacity') {
    const m = (o as Mesh).material as MeshStandardMaterial
    const transparent = m.opacity < 1
    if (m.transparent !== transparent) {
      m.transparent = transparent
      m.needsUpdate = true
    }
  }
}
