// SPDX-License-Identifier: Apache-2.0
/**
 * A library model into the scene (docs/spec/scene3d.md, Model library): the GLB as an asset,
 * then one `add` of a `model` node named after the entry, standing on the ground at the
 * given point. `addAsset` only keeps the parsed file, so the whole is one undo step.
 */
import type { ModelEntry } from '@gladoffice/model-library'
import type { SceneNode, SceneOp } from '@gladoffice/scene3d-core/doc'

/** what adding a library model needs of `SceneDoc` */
export interface LibraryDocLike {
  addAsset(bytes: Uint8Array, name: string): Promise<string>
  apply(ops: SceneOp[], label?: string): Promise<void>
  describe(): SceneNode[]
}

export type Point = [number, number, number]

export interface AddLibraryModelOptions {
  /** the new node's id; the document mints one when left out */
  id?: string
  /** the node's name: the entry's name in the interface language; the English name by default */
  name?: string
  /** the undo step's label */
  label?: string
}

/**
 * Adds `bytes` (the entry's GLB) as a model node whose lowest point rests on the ground
 * (y = `at[1]`) at `at`'s x and z. One undo step. Returns the node's id.
 */
export async function addLibraryModel(
  doc: LibraryDocLike,
  entry: Pick<ModelEntry, 'id' | 'name'>,
  bytes: Uint8Array,
  at: Point,
  options: AddLibraryModelOptions = {},
): Promise<string> {
  const before = new Set(doc.describe().map((node) => node.id))
  const asset = await doc.addAsset(bytes, `${entry.id}.glb`)
  const floor = glbFloor(bytes)
  const name = options.name ?? entry.name
  await doc.apply(
    [
      {
        op: 'add',
        ...(options.id ? { id: options.id } : {}),
        node: { kind: 'model', asset, name, position: [at[0], at[1] - floor, at[2]] },
      },
    ],
    options.label ?? name,
  )
  if (options.id) return options.id
  const added = doc.describe().find((node) => !before.has(node.id))
  if (!added) throw new Error(`${entry.id}: the model was not added`)
  return added.id
}

type Matrix = number[]
const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

interface GltfNode {
  matrix?: Matrix
  translation?: number[]
  rotation?: number[]
  scale?: number[]
  mesh?: number
  children?: number[]
}
interface Gltf {
  scene?: number
  scenes?: { nodes?: number[] }[]
  nodes?: GltfNode[]
  meshes?: { primitives: { attributes: { POSITION?: number } }[] }[]
  accessors?: { min?: number[]; max?: number[] }[]
}

function multiply(a: Matrix, b: Matrix): Matrix {
  const out: Matrix = new Array<number>(16).fill(0)
  for (let col = 0; col < 4; col++)
    for (let row = 0; row < 4; row++)
      for (let k = 0; k < 4; k++) out[col * 4 + row]! += a[k * 4 + row]! * b[col * 4 + k]!
  return out
}

function localMatrix(node: GltfNode): Matrix {
  if (node.matrix) return node.matrix
  const [x = 0, y = 0, z = 0, w = 1] = node.rotation ?? []
  const [sx = 1, sy = 1, sz = 1] = node.scale ?? []
  const [tx = 0, ty = 0, tz = 0] = node.translation ?? []
  // prettier-ignore
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ]
}

/**
 * The lowest y of a GLB's default scene: its position accessors' bounds through the node
 * transforms (glTF requires their min and max), as the import tool measures `size`. 0 when
 * the file says nothing, so the model is then placed as it is.
 */
export function glbFloor(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) return 0
  const length = view.getUint32(12, true)
  if (view.getUint32(16, true) !== 0x4e4f534a || 20 + length > bytes.byteLength) return 0
  let json: Gltf
  try {
    json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))) as Gltf
  } catch {
    return 0
  }
  let floor = Infinity
  const visit = (index: number, parent: Matrix, depth: number) => {
    const node = json.nodes?.[index]
    if (!node || depth > 64) return
    const world = multiply(parent, localMatrix(node))
    const mesh = node.mesh != null ? json.meshes?.[node.mesh] : undefined
    for (const primitive of mesh?.primitives ?? []) {
      const accessor = json.accessors?.[primitive.attributes.POSITION ?? -1]
      const { min, max } = accessor ?? {}
      if (!min || !max) continue
      for (let corner = 0; corner < 8; corner++) {
        const p = [0, 1, 2].map((axis) => (corner & (1 << axis) ? max[axis]! : min[axis]!))
        floor = Math.min(
          floor,
          world[1]! * p[0]! + world[5]! * p[1]! + world[9]! * p[2]! + world[13]!,
        )
      }
    }
    for (const child of node.children ?? []) visit(child, world, depth + 1)
  }
  const scene = json.scenes?.[json.scene ?? 0]
  for (const root of scene?.nodes ?? []) visit(root, IDENTITY, 0)
  return Number.isFinite(floor) ? floor : 0
}
