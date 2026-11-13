// SPDX-License-Identifier: Apache-2.0
/**
 * A GLB's bounding sphere without three.js (docs/spec/scene3d-embed.md, The element;
 * docs/spec/docs-model3d.md): each
 * mesh's POSITION accessor `min` and `max` (glTF requires them) through the node transforms
 * of the default scene, so the AI and the CLI frame a model in Node.
 */
import { fromBase64 } from '@gladoffice/platform/base64'
import { GLB_DATA_URL, clampTurn, type Model3dBounds } from './camera'

type Vec3 = [number, number, number]
type Mat4 = number[]
type Bounds = Model3dBounds

interface GltfNode {
  children?: number[]
  mesh?: number
  matrix?: number[]
  translation?: number[]
  rotation?: number[]
  scale?: number[]
}
interface Gltf {
  scene?: number
  scenes?: { nodes?: number[] }[]
  nodes?: GltfNode[]
  meshes?: { primitives?: { attributes?: { POSITION?: number } }[] }[]
  accessors?: { min?: number[]; max?: number[] }[]
  animations?: unknown[]
}

/** the JSON chunk of a GLB, or null when it is not one */
export function glbJson(bytes: Uint8Array): Gltf | null {
  if (bytes.length < 20) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(4, true) !== 2) return null
  const length = view.getUint32(12, true)
  if (view.getUint32(16, true) !== 0x4e4f534a || 20 + length > bytes.length) return null
  try {
    const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))) as unknown
    return json && typeof json === 'object' ? (json as Gltf) : null
  } catch {
    return null
  }
}

/** the bytes of a GLB data URL, or null */
export function glbBytes(src: string): Uint8Array | null {
  return GLB_DATA_URL.test(src) ? fromBase64(src.slice(src.indexOf(',') + 1)) : null
}

/** column-major a · b */
function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16).fill(0)
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) out[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!
  return out
}

const IDENTITY: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

function local(node: GltfNode): Mat4 {
  if (node.matrix?.length === 16) return node.matrix
  const [tx, ty, tz] = node.translation ?? [0, 0, 0]
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1]
  const [sx, sy, sz] = node.scale ?? [1, 1, 1]
  const [qx, qy, qz, qw] = [x!, y!, z!, w!]
  return [
    (1 - 2 * (qy * qy + qz * qz)) * sx!,
    2 * (qx * qy + qz * qw) * sx!,
    2 * (qx * qz - qy * qw) * sx!,
    0,
    2 * (qx * qy - qz * qw) * sy!,
    (1 - 2 * (qx * qx + qz * qz)) * sy!,
    2 * (qy * qz + qx * qw) * sy!,
    0,
    2 * (qx * qz + qy * qw) * sz!,
    2 * (qy * qz - qx * qw) * sz!,
    (1 - 2 * (qx * qx + qy * qy)) * sz!,
    0,
    tx!,
    ty!,
    tz!,
    1,
  ]
}

const transformPoint = (m: Mat4, [x, y, z]: Vec3): Vec3 => [
  m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
  m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
  m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
]

/** the axis-aligned box of a GLB's meshes in its scene, or null when it has none */
function glbBox(bytes: Uint8Array, matrix: Mat4 = IDENTITY): { min: Vec3; max: Vec3 } | null {
  const gltf = glbJson(bytes)
  if (!gltf) return null
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  const seen = new Set<number>()
  const visit = (index: number, parent: Mat4) => {
    const node = gltf.nodes?.[index]
    // a node met twice (a cycle in a broken file) is skipped
    if (!node || seen.has(index)) return
    seen.add(index)
    const world = multiply(parent, local(node))
    for (const p of node.mesh !== undefined ? (gltf.meshes?.[node.mesh]?.primitives ?? []) : []) {
      const accessor =
        p.attributes?.POSITION !== undefined ? gltf.accessors?.[p.attributes.POSITION] : undefined
      const lo = accessor?.min
      const hi = accessor?.max
      if (lo?.length !== 3 || hi?.length !== 3) continue
      for (let i = 0; i < 8; i++) {
        const corner = transformPoint(world, [
          (i & 1 ? hi : lo)[0]!,
          (i & 2 ? hi : lo)[1]!,
          (i & 4 ? hi : lo)[2]!,
        ])
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k]!, corner[k]!)
          max[k] = Math.max(max[k]!, corner[k]!)
        }
      }
    }
    for (const child of node.children ?? []) visit(child, world)
  }
  const scene = gltf.scenes?.[gltf.scene ?? 0]
  const roots = scene?.nodes ?? (gltf.nodes ?? []).map((_, i) => i)
  for (const root of roots) visit(root, matrix)
  return min.every(Number.isFinite) && max.every(Number.isFinite) ? { min, max } : null
}

/** a box's bounding sphere (a model without a box: a 1 m sphere at the origin) */
function sphereOf(box: { min: Vec3; max: Vec3 } | null): Bounds {
  if (!box) return { center: [0, 0, 0], radius: 1 }
  const center: Vec3 = [0, 1, 2].map((k) => (box.min[k]! + box.max[k]!) / 2) as Vec3
  const radius = Math.hypot(...[0, 1, 2].map((k) => box.max[k]! - box.min[k]!)) / 2
  return { center, radius: radius > 0 ? radius : 1 }
}

/** a GLB's bounding sphere through `matrix` (the scene the element draws it in) */
export const glbBounds = (bytes: Uint8Array, matrix?: Mat4): Bounds =>
  sphereOf(glbBox(bytes, matrix))

/** whether a GLB has animations (docs/spec/scene3d.md, Phase 2: 3D in the other editors › Video) */
export function glbAnimated(bytes: Uint8Array): boolean {
  const json = glbJson(bytes) as { animations?: unknown; nodes?: unknown } | null
  const animations = json?.animations
  if (Array.isArray(animations) && animations.length > 0) return true
  // a recipe's spinning group turns with no animation (Spinning groups)
  return Array.isArray(json?.nodes) && json.nodes.some(spins)
}

/** a node's saved recipe has a spinning group (scene3d.md, Spinning groups) */
const spins = (node: unknown): boolean => {
  const recipe = (node as { extras?: { gladoffice?: { recipe?: { parts?: unknown } } } } | null)
    ?.extras?.gladoffice?.recipe
  return (
    Array.isArray(recipe?.parts) &&
    recipe.parts.some((p: unknown) => !!p && typeof p === 'object' && 'spin' in p)
  )
}

/** whether a 3D clip moves: its GLB has animations or its camera turns; else it is its poster */
export const modelMoves = (bytes: Uint8Array, turn?: number): boolean =>
  clampTurn(turn) !== 0 || glbAnimated(bytes)
