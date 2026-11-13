// SPDX-License-Identifier: Apache-2.0
/** Materials as `MaterialSpec` (docs/spec/scene3d.md, Operations): a MeshStandardMaterial. */
import {
  Color,
  DoubleSide,
  FrontSide,
  MeshStandardMaterial,
  SRGBColorSpace,
  type Material,
  type Mesh,
  type Object3D,
  type Texture,
} from 'three'
import type { MaterialSpec } from './types'

export const COLOR = /^#[0-9a-f]{6}$/i

const unit = (key: string, value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
    ? null
    : `${key} must be a number from 0 to 1`

/** why `spec` is not a valid material, or null; `hasAsset` tells a picture asset id */
export function materialError(spec: unknown, hasAsset: (id: string) => boolean): string | null {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return 'material must be an object'
  for (const [key, value] of Object.entries(spec)) {
    let error: string | null = null
    switch (key) {
      case 'color':
      case 'emissive':
        if (typeof value !== 'string' || !COLOR.test(value)) error = `${key} must be #rrggbb`
        break
      case 'metalness':
      case 'roughness':
      case 'opacity':
        error = unit(key, value)
        break
      case 'emissiveIntensity':
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
          error = 'emissiveIntensity must be a number of 0 or more'
        break
      case 'doubleSided':
        if (typeof value !== 'boolean') error = 'doubleSided must be true or false'
        break
      case 'map':
        if (value !== null && (typeof value !== 'string' || !hasAsset(value)))
          error = 'map must be the id of an image from addAsset, or null'
        break
      default:
        error = `material has no field "${key}"`
    }
    if (error) return error
  }
  return null
}

const hex = (color: Color) => `#${color.getHexString()}`

/** a standard material from any material, keeping its colour, picture and sides */
/**
 * A rebuilt recipe's meshes take the overridden slots' materials of the build they replace
 * (docs/spec/scene3d.md, Material overrides): the colour, a picture and the rest carry over.
 */
export function carryMaterials(from: Object3D[], to: Object3D, slots: string[]): void {
  if (!slots.length) return
  const byName = new Map<string, Material>()
  for (const root of from)
    root.traverse((node) => {
      const m = (node as Mesh).material
      for (const one of m ? [m].flat() : []) if (slots.includes(one.name)) byName.set(one.name, one)
    })
  to.traverse((node) => {
    const mesh = node as Mesh
    if (!mesh.isMesh) return
    const swap = (m: Material) => byName.get(m.name) ?? m
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material)
  })
}

export function toStandard(material: Material): MeshStandardMaterial {
  if (material instanceof MeshStandardMaterial) return material.clone()
  const m = material as Material & { color?: Color; map?: Texture | null }
  const out = new MeshStandardMaterial({ roughness: 0.6, metalness: 0 })
  out.name = material.name
  if (m.color) out.color.copy(m.color)
  if (m.map) out.map = m.map
  out.side = material.side
  out.opacity = material.opacity
  out.transparent = material.transparent
  out.vertexColors = material.vertexColors
  return out
}

/** a new material: `base` (copied) with `spec` applied; `texture` resolves `map` */
export function withSpec(
  base: Material,
  spec: MaterialSpec,
  texture: (id: string) => Texture | undefined,
): MeshStandardMaterial {
  const m = toStandard(base)
  if (spec.color !== undefined) m.color.set(spec.color)
  if (spec.metalness !== undefined) m.metalness = spec.metalness
  if (spec.roughness !== undefined) m.roughness = spec.roughness
  if (spec.emissive !== undefined) m.emissive.set(spec.emissive)
  if (spec.emissiveIntensity !== undefined) m.emissiveIntensity = spec.emissiveIntensity
  if (spec.opacity !== undefined) {
    m.opacity = spec.opacity
    m.transparent = spec.opacity < 1
  }
  if (spec.doubleSided !== undefined) m.side = spec.doubleSided ? DoubleSide : FrontSide
  if (spec.map !== undefined) {
    const map = spec.map === null ? null : (texture(spec.map) ?? null)
    if (map) map.colorSpace = SRGBColorSpace
    m.map = map
  }
  m.needsUpdate = true
  return m
}

/** a new default material for a primitive */
export const defaultMaterial = () =>
  new MeshStandardMaterial({ color: 0xcccccc, roughness: 0.5, metalness: 0 })

const round = (n: number) => Math.round(n * 1e4) / 1e4

/** the spec of a material; `assetOf` names the picture's asset id */
export function specOf(material: Material, assetOf: (texture: Texture) => string): MaterialSpec {
  const m = material as MeshStandardMaterial
  const spec: MaterialSpec = {
    color: m.color ? hex(m.color) : '#ffffff',
    metalness: round(m.metalness ?? 0),
    roughness: round(m.roughness ?? 1),
    emissive: m.emissive ? hex(m.emissive) : '#000000',
    emissiveIntensity: round(m.emissiveIntensity ?? 1),
    opacity: round(material.opacity),
    doubleSided: material.side === DoubleSide,
    map: m.map ? assetOf(m.map) : null,
  }
  return spec
}
