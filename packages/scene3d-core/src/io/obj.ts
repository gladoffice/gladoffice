// SPDX-License-Identifier: Apache-2.0
/**
 * Reading an OBJ with three.js's own loader, here or in a worker, as an STL (stl.ts) is
 * (docs/spec/viewers.md, 3D model): a worker sends the geometry's arrays, moved, and each
 * material's settings.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshPhongMaterial,
  Points,
  PointsMaterial,
  type Material,
} from 'three'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { ModelError } from './gltf'
import { modelStats, type ModelStats } from './stats'
import { MAX_TEXT_TRIANGLES, plain, readStl } from './stl'

/** a line an OBJ file may hold: a statement three's reader knows, or a comment */
const OBJ_STATEMENT = /^[ \t]*(?:#|(?:v|vt|vn|vp|f|l|p|o|g|s|usemtl|mtllib)[ \t])/m

export interface ObjModel {
  object: Group
  /** the material libraries it names, not read */
  missing: string[]
}

/** the model, or a ModelError `unreadable` */
export function readObj(bytes: Uint8Array): ObjModel {
  const text = new TextDecoder().decode(bytes)
  let triangles = 0
  for (const m of text.matchAll(/^[ \t]*f[ \t]+(.*)$/gm)) {
    triangles += Math.max(1, m[1]!.trim().split(/\s+/).length - 2)
    if (triangles > MAX_TEXT_TRIANGLES) throw new ModelError('unreadable')
  }
  const object = new OBJLoader().parse(text)
  // nothing read from bytes with no OBJ statement: not an OBJ (viewers.md, The viewer frame)
  if (!object.children.length && !OBJ_STATEMENT.test(text)) throw new ModelError('unreadable')
  const missing = [...text.matchAll(/^\s*mtllib\s+(.+?)\s*$/gm)].map((m) => m[1]!)
  return { object, missing }
}

/** what the readers make: each kind of object with its kind of material (an STL's is `plain`) */
const OBJECTS = { Mesh, LineSegments, Points }
const MATERIALS = {
  MeshPhongMaterial: () => new MeshPhongMaterial(),
  LineBasicMaterial: () => new LineBasicMaterial(),
  PointsMaterial: () => new PointsMaterial(),
  MeshStandardMaterial: plain,
}
type Part = Mesh<BufferGeometry, Material | Material[]>

export interface PackedModel {
  parts: {
    type: keyof typeof OBJECTS
    name: string
    attributes: [name: string, array: Float32Array, itemSize: number][]
    groups: BufferGeometry['groups']
    userData: BufferGeometry['userData']
    /** places in `materials`; a list when the object has a list */
    material: number | number[]
  }[]
  materials: { type: keyof typeof MATERIALS; settings: Partial<PointsMaterial> }[]
  missing: string[]
  stats: ModelStats
}

/** an OBJ's or STL's model as plain data, and the buffers to move with it */
export function packModel(
  bytes: Uint8Array,
  name: string,
): { packed: PackedModel; transfer: ArrayBuffer[] } {
  const { object, missing } = /\.stl$/i.test(name) ? readStl(bytes) : readObj(bytes)
  const materials: Material[] = []
  const place = (material: Material) =>
    materials.includes(material) ? materials.indexOf(material) : materials.push(material) - 1
  const stats = modelStats(object)
  const parts = (object.children as Part[]).map(({ type, name, geometry, material }) => ({
    type: type as keyof typeof OBJECTS,
    name,
    attributes: Object.entries(geometry.attributes).map(
      ([key, { array, itemSize }]): [string, Float32Array, number] => [
        key,
        array as Float32Array,
        itemSize,
      ],
    ),
    groups: geometry.groups,
    userData: geometry.userData,
    material: Array.isArray(material) ? material.map(place) : place(material),
  }))
  const packed: PackedModel = {
    parts,
    materials: (materials as PointsMaterial[]).map((m) => ({
      type: m.type as keyof typeof MATERIALS,
      settings: {
        name: m.name,
        vertexColors: m.vertexColors,
        // three sets it on lines and points too
        ...('flatShading' in m ? { flatShading: m.flatShading } : {}),
        ...(m.isPointsMaterial ? { size: m.size, sizeAttenuation: m.sizeAttenuation } : {}),
      },
    })),
    missing,
    stats,
  }
  const transfer = parts.flatMap((p) => p.attributes.map(([, a]) => a.buffer as ArrayBuffer))
  return { packed, transfer }
}

/** the model a worker packed */
export function unpackModel({ parts, materials, missing, stats }: PackedModel) {
  const made = materials.map(({ type, settings }) => Object.assign(MATERIALS[type](), settings))
  const object = new Group()
  for (const part of parts) {
    const geometry = new BufferGeometry()
    for (const [name, array, itemSize] of part.attributes)
      geometry.setAttribute(name, new BufferAttribute(array, itemSize))
    geometry.groups = part.groups
    geometry.userData = part.userData
    const { material } = part
    const own = Array.isArray(material) ? material.map((at) => made[at]!) : made[material]!
    const child = new (OBJECTS[part.type] as typeof Mesh)(geometry, own)
    child.name = part.name
    object.add(child)
  }
  return { object, missing, stats }
}
