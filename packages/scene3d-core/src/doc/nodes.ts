// SPDX-License-Identifier: Apache-2.0
/**
 * Lights, cameras and node helpers of the scene document (docs/spec/scene3d.md, The
 * document). Lights and cameras face -Z (glTF); a light's target is its child at (0, 0, -1).
 */
import {
  DirectionalLight,
  MathUtils,
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  Skeleton,
  SpotLight,
  type Bone,
  type Camera,
  type Light,
  type Material,
  type Mesh,
  type Object3D,
  type SkinnedMesh,
} from 'three'
import { COLOR } from './material'
import type { CameraProps, CameraType, LightProps, LightType, NodeData } from './types'

/** our data on a node, or undefined for an object that is not a node */
export const dataOf = (object: Object3D): NodeData | undefined =>
  object.userData.gd as NodeData | undefined

/** the node children of `object` (not light targets, a model's parts or built meshes) */
export const nodeChildren = (object: Object3D) => object.children.filter((c) => dataOf(c))

/** puts `object` under `parent` before the node that is now at `index` (or last) */
export function insert(parent: Object3D, object: Object3D, index?: number) {
  if (object.parent !== parent) parent.add(object)
  if (index === undefined) return
  const list = parent.children
  list.splice(list.indexOf(object), 1)
  const before = nodeChildren(parent)[index]
  list.splice(before ? list.indexOf(before) : list.length, 0, object)
}

export const countNodes = (object: Object3D) => {
  let n = 0
  object.traverse((o) => {
    if (dataOf(o)) n++
  })
  return n
}

const LIGHT_DEFAULTS: Record<LightType, Omit<LightProps, 'light'>> = {
  directional: {
    color: '#ffffff',
    intensity: 3,
    range: 0,
    angle: 30,
    penumbra: 0.2,
    castShadow: false,
  },
  point: { color: '#ffffff', intensity: 20, range: 0, angle: 30, penumbra: 0.2, castShadow: false },
  spot: { color: '#ffffff', intensity: 30, range: 0, angle: 30, penumbra: 0.2, castShadow: false },
}
export const LIGHT_POSITIONS: Record<LightType, [number, number, number]> = {
  directional: [2, 4, 3],
  point: [0, 2, 0],
  spot: [2, 3, 2],
}
export const CAMERA_DEFAULTS: Omit<CameraProps, 'camera'> = {
  fov: 50,
  size: 5,
  near: 0.1,
  far: 1000,
}
export const CAMERA_POSITION: [number, number, number] = [4, 3, 5]
/** the frame of a new camera */
const ASPECT = 16 / 9

type Values = Record<string, unknown>

const number = (key: string, value: unknown, min: number, max = Infinity, above = false) => {
  const ok =
    typeof value === 'number' &&
    Number.isFinite(value) &&
    (above ? value > min : value >= min) &&
    value <= max
  if (!ok)
    throw new Error(
      `${key} must be a number ${above ? `more than ${min}` : `of ${min} or more`}${max < Infinity ? ` and at most ${max}` : ''}`,
    )
  return value as number
}

/** checked light properties from `values`; throws with the reason */
export function lightValues(values: Values): Partial<LightProps> {
  const out: Partial<LightProps> = {}
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue
    switch (key) {
      case 'color':
        if (typeof value !== 'string' || !COLOR.test(value))
          throw new Error('color must be #rrggbb')
        out.color = value
        break
      case 'intensity':
        out.intensity = number(key, value, 0)
        break
      case 'range':
        out.range = number(key, value, 0)
        break
      case 'angle':
        out.angle = number(key, value, 0, 90, true)
        break
      case 'penumbra':
        out.penumbra = number(key, value, 0, 1)
        break
      case 'castShadow':
        if (typeof value !== 'boolean') throw new Error('castShadow must be true or false')
        out.castShadow = value
        break
      default:
        throw new Error(
          `a light has no property "${key}" (it has color, intensity, range, angle, penumbra, castShadow)`,
        )
    }
  }
  return out
}

/** checked camera properties from `values`; throws with the reason */
export function cameraValues(values: Values): Partial<CameraProps> {
  const out: Partial<CameraProps> = {}
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue
    switch (key) {
      case 'camera':
        if (value !== 'perspective' && value !== 'orthographic')
          throw new Error('camera must be "perspective" or "orthographic"')
        out.camera = value
        break
      case 'fov':
        out.fov = number(key, value, 1, 179)
        break
      case 'size':
      case 'near':
      case 'far':
        out[key] = number(key, value, 0, Infinity, true)
        break
      default:
        throw new Error(`a camera has no property "${key}" (it has camera, fov, size, near, far)`)
    }
  }
  return out
}

export function makeLight(type: LightType): Light {
  const light =
    type === 'directional'
      ? new DirectionalLight()
      : type === 'point'
        ? new PointLight()
        : new SpotLight()
  light.position.set(0, 0, 0)
  if ('target' in light) {
    const target = (light as DirectionalLight).target
    target.position.set(0, 0, -1)
    light.add(target)
  }
  setLight(light, LIGHT_DEFAULTS[type])
  return light
}

const lightType = (light: Light): LightType =>
  (light as SpotLight).isSpotLight
    ? 'spot'
    : (light as PointLight).isPointLight
      ? 'point'
      : 'directional'

export function setLight(light: Light, props: Partial<LightProps>) {
  if (props.color !== undefined) light.color.set(props.color)
  if (props.intensity !== undefined) light.intensity = props.intensity
  if (props.castShadow !== undefined) light.castShadow = props.castShadow
  const spot = light as SpotLight
  if (props.range !== undefined && 'distance' in light) spot.distance = props.range
  if (props.angle !== undefined && spot.isSpotLight) spot.angle = MathUtils.degToRad(props.angle)
  if (props.penumbra !== undefined && spot.isSpotLight) spot.penumbra = props.penumbra
}

const KEPT =
  'intensity castShadow distance angle penumbra near far fov left right top bottom'.split(' ')
/** what puts a light's or camera's properties back as they are now, unrounded */
export function keepProps(o: Light | Camera): () => void {
  const live = o as Object3D & Record<string, unknown> & Partial<Light & PerspectiveCamera>
  const kept = Object.fromEntries(KEPT.filter((key) => key in o).map((key) => [key, live[key]]))
  const color = live.color?.clone()
  const data = { ...o.userData }
  return () => {
    Object.assign(o, kept, { userData: { ...data } })
    if (color) live.color!.copy(color)
    live.updateProjectionMatrix?.()
  }
}

/** `given` without the values as they are described: sent back, they are no change */
export const changed = <T extends object>(given: T, described: T): T =>
  Object.fromEntries(Object.entries(given).filter(([k, v]) => v !== described[k as keyof T])) as T

const shown = (n: number) => Math.round(n * 1e4) / 1e4

export function lightProps(light: Light): LightProps {
  const spot = light as SpotLight
  const type = lightType(light)
  return {
    light: type,
    color: `#${light.color.getHexString()}`,
    intensity: shown(light.intensity),
    range: shown(spot.distance ?? 0),
    angle: spot.isSpotLight ? shown(MathUtils.radToDeg(spot.angle)) : LIGHT_DEFAULTS[type].angle,
    penumbra: spot.isSpotLight ? shown(spot.penumbra) : LIGHT_DEFAULTS[type].penumbra,
    castShadow: light.castShadow,
  }
}

export function makeCamera(props: CameraProps): Camera {
  const camera =
    props.camera === 'perspective'
      ? new PerspectiveCamera(props.fov, ASPECT, props.near, props.far)
      : new OrthographicCamera(-1, 1, 1, -1, props.near, props.far)
  setCamera(camera, props)
  return camera
}

export const cameraType = (camera: Camera): CameraType =>
  (camera as OrthographicCamera).isOrthographicCamera ? 'orthographic' : 'perspective'

export function setCamera(camera: Camera, props: Partial<CameraProps>) {
  const c = camera as PerspectiveCamera & OrthographicCamera
  if (props.near !== undefined) c.near = props.near
  if (props.far !== undefined) c.far = props.far
  if (c.isPerspectiveCamera) {
    if (props.fov !== undefined) c.fov = props.fov
    // the size is kept for a switch to orthographic
    if (props.size !== undefined) camera.userData.size = props.size
  } else {
    if (props.fov !== undefined) camera.userData.fov = props.fov
    if (props.size !== undefined) {
      const aspect =
        c.right - c.left > 0 && c.top - c.bottom > 0
          ? (c.right - c.left) / (c.top - c.bottom)
          : ASPECT
      c.top = props.size / 2
      c.bottom = -props.size / 2
      c.right = (props.size / 2) * aspect
      c.left = -c.right
    }
  }
  c.updateProjectionMatrix()
}

/** the camera's properties as shown, or with `round` given otherwise (the identity: exact) */
export function cameraProps(camera: Camera, round = shown): CameraProps {
  const c = camera as PerspectiveCamera & OrthographicCamera
  const ortho = cameraType(camera) === 'orthographic'
  return {
    camera: cameraType(camera),
    fov: round(ortho ? ((camera.userData.fov as number) ?? CAMERA_DEFAULTS.fov) : c.fov),
    size: round(
      ortho ? c.top - c.bottom : ((camera.userData.size as number) ?? CAMERA_DEFAULTS.size),
    ),
    near: round(c.near),
    far: round(c.far),
  }
}

/** the materials of an object's parts, each once */
export function materialsOf(object: Object3D): Material[] {
  const all = new Set<Material>()
  object.traverse((node) => [(node as Mesh).material ?? []].flat().forEach((m) => all.add(m)))
  return [...all]
}

/** a model's material names, each once */
export const slotsOf = (object: Object3D): string[] => [
  ...new Set(materialsOf(object).map((m) => m.name)),
]

/**
 * A deep copy of `source` with its own geometries and materials (shared ones stay shared
 * within the copy), each light's target wired to its own copy and each skinned mesh bound
 * to the copies of its bones. `map` gets every source object's copy.
 */
export function cloneNode(source: Object3D, map = new Map<Object3D, Object3D>()): Object3D {
  const copy = source.clone(true)
  const materials = new Map<Material, Material>()
  const own = (m: Material) => {
    let c = materials.get(m)
    if (!c) materials.set(m, (c = m.clone()))
    return c
  }
  const walk = (a: Object3D, b: Object3D) => {
    map.set(a, b)
    const mesh = b as Mesh
    if (mesh.isMesh) {
      mesh.geometry = mesh.geometry.clone()
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material)
    }
    const target = (a as DirectionalLight).target
    if (target) {
      const i = a.children.indexOf(target)
      if (i >= 0) (b as DirectionalLight).target = b.children[i]!
    }
    a.children.forEach((child, i) => walk(child, b.children[i]!))
  }
  walk(source, copy)
  copy.traverse((o) => {
    const skinned = o as SkinnedMesh
    if (!skinned.isSkinnedMesh) return
    const { bones, boneInverses } = skinned.skeleton
    const copies = bones.map((bone) => (map.get(bone) as Bone | undefined) ?? bone)
    skinned.bind(
      new Skeleton(
        copies,
        boneInverses.map((m) => m.clone()),
      ),
      skinned.bindMatrix,
    )
  })
  return copy
}
