// SPDX-License-Identifier: Apache-2.0
/**
 * The modelling operations of the document (docs/spec/scene3d.md, Phase 2: modelling):
 * `mesh`, one edit of edit mode on a node's mesh, and `boolean`, two mesh nodes into one.
 * `./doc` imports this module when such an operation first runs; it brings `./mesh`, and
 * `boolean` loads `./recipe`'s CSG module on its first use.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Matrix3,
  type Matrix4,
  Mesh,
  Vector3,
  type InstancedMesh,
  type Material,
  type Object3D,
  type SkinnedMesh,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { triangles } from '../io/stats'
import {
  MeshEditError,
  MeshEditRejected,
  applyMeshEdit,
  fromGeometry,
  toGeometry,
} from '../mesh/index'
import { dataOf } from './nodes'
import { meshParts } from './parts'
import type { NodeData, SceneOp } from './types'

/** what an operation did, and how to undo and redo it (`Ran` of `./doc`) */
export interface Change {
  ids: string[]
  structure?: boolean
  triangles?: number
  nodes?: number
  undo(): void
  redo(): void
}
type Need = (id: unknown) => Object3D

const MESH_KINDS = ['primitive', 'recipe', 'model']
const MODES = ['union', 'subtract', 'intersect']

const fail = (reason: string): never => {
  throw new Error(reason)
}

/** the parts of a node that decide how it looks: its data, its children, a mesh's geometry and material */
interface Look {
  gd: NodeData
  children: Object3D[]
  geometry?: BufferGeometry
  material?: Material | Material[]
}

function lookOf(o: Object3D): Look {
  const mesh = o as Mesh
  return {
    gd: dataOf(o)!,
    children: [...o.children],
    ...(mesh.isMesh ? { geometry: mesh.geometry, material: mesh.material } : {}),
  }
}

function putLook(o: Object3D, look: Look) {
  o.userData.gd = look.gd
  const mesh = o as Mesh
  if (mesh.isMesh && look.geometry) mesh.geometry = look.geometry
  if (mesh.isMesh && look.material) mesh.material = look.material
  if (
    o.children.length !== look.children.length ||
    o.children.some((c, i) => c !== look.children[i])
  ) {
    o.clear()
    for (const child of look.children) o.add(child)
  }
}

/** `o` changed to `after`, undoable; the triangles it adds are counted for the limit */
function restyle(o: Object3D, after: Look): Change {
  const before = lookOf(o)
  const from = triangles(o)
  const change: Change = {
    ids: [dataOf(o)!.id],
    redo: () => putLook(o, after),
    undo: () => putLook(o, before),
  }
  change.redo()
  change.triangles = triangles(o) - from
  return change
}

function combine(ids: string[], changes: Change[], structure = false): Change {
  return {
    ids,
    structure,
    triangles: changes.reduce((n, c) => n + (c.triangles ?? 0), 0),
    nodes: changes.reduce((n, c) => n + (c.nodes ?? 0), 0),
    redo: () => changes.forEach((c) => c.redo()),
    undo: () => [...changes].reverse().forEach((c) => c.undo()),
  }
}

/** runs `steps` in order; when one throws, those done are undone */
function all(steps: (() => Change)[]): Change[] {
  const done: Change[] = []
  try {
    for (const step of steps) done.push(step())
  } catch (error) {
    for (const c of done.reverse()) c.undo()
    throw error
  }
  return done
}

/**
 * A geometry's triangles moved by `matrix`, as plain positions, normals and UVs (every
 * other attribute dropped, quantized ones read as numbers); a mirroring matrix keeps the
 * triangles facing out.
 */
export function bake(source: BufferGeometry, matrix: Matrix4): BufferGeometry {
  const position = source.getAttribute('position')
  const normal = source.getAttribute('normal')
  const uv = source.getAttribute('uv')
  const index = source.getIndex()
  const count = index ? index.count : (position?.count ?? 0)
  const corners = count - (count % 3)
  const flip = matrix.determinant() < 0
  const normalMatrix = new Matrix3().getNormalMatrix(matrix)
  const p = new Float32Array(3 * corners)
  const n = new Float32Array(3 * corners)
  const t = new Float32Array(2 * corners)
  const v = new Vector3()
  for (let c = 0; c < corners; c++) {
    const k = flip ? c - (c % 3) + [0, 2, 1][c % 3]! : c
    const i = index ? index.getX(k) : k
    v.fromBufferAttribute(position, i)
      .applyMatrix4(matrix)
      .toArray(p, 3 * c)
    if (normal)
      v.fromBufferAttribute(normal, i)
        .applyMatrix3(normalMatrix)
        .normalize()
        .toArray(n, 3 * c)
    if (uv) {
      t[2 * c] = uv.getX(i)
      t[2 * c + 1] = uv.getY(i)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(p, 3))
  g.setAttribute('normal', new BufferAttribute(n, 3))
  g.setAttribute('uv', new BufferAttribute(t, 2))
  if (!normal) g.computeVertexNormals()
  return g
}

/** the meshes of `node` in the space of `space` (default: its own), as one geometry (a group per part with `groups`) */
function merged(node: Object3D, groups: boolean, space: Object3D = node): BufferGeometry {
  node.updateWorldMatrix(true, true)
  space.updateWorldMatrix(true, false)
  const into = space.matrixWorld.clone().invert()
  const list = meshParts(node).map((part) =>
    bake(part.geometry, into.clone().multiply(part.matrixWorld)),
  )
  if (list.length === 1) return list[0]!
  return mergeGeometries(list, groups) ?? fail('the parts could not be joined')
}

const firstMaterial = (m: Material | Material[]): Material => (Array.isArray(m) ? m[0]! : m)

/** the look of a primitive or recipe node as a plain mesh: a model node of one mesh */
function plainLook(o: Object3D): Look {
  const gd: NodeData = { id: dataOf(o)!.id, kind: 'model' }
  // a primitive is already one mesh: only its parameters go
  if ((o as Mesh).isMesh) return { ...lookOf(o), gd }
  const parts = meshParts(o)
  if (!parts.length) fail('the node has no mesh')
  const materials = parts.map((p) => firstMaterial(p.material))
  const one = materials.every((m) => m === materials[0])
  const mesh = new Mesh(merged(o, !one), one ? materials[0] : materials)
  mesh.name = o.name
  return { gd, children: [mesh] }
}

function needMesh(need: Need, id: unknown): Object3D {
  const o = need(id)
  const kind = dataOf(o)!.kind
  if (!MESH_KINDS.includes(kind)) fail(`"${String(id)}" has no mesh (a ${kind} node has no mesh)`)
  if (!meshParts(o).length) fail(`"${String(id)}" has no mesh`)
  return o
}

/** one edit of part `part` of `o`: a new geometry in place of the old one, which undo puts back */
function editPart(o: Object3D, part: number, edit: unknown): Change {
  const parts = meshParts(o)
  const mesh =
    parts[part] ??
    fail(
      parts.length
        ? `the node has no part ${part} (its parts are 0 to ${parts.length - 1})`
        : 'the node has no mesh',
    )
  if (
    (mesh as SkinnedMesh).isSkinnedMesh ||
    (mesh as InstancedMesh).isInstancedMesh ||
    Object.keys(mesh.geometry.morphAttributes).length
  )
    fail('a skinned, morphing or instanced mesh cannot be edited')
  let geometry: BufferGeometry
  try {
    geometry = applyMeshEdit(mesh.geometry, edit).geometry
  } catch (error) {
    if (error instanceof MeshEditRejected) fail(`${error.message}. The edit: ${error.usage}`)
    if (error instanceof MeshEditError) fail(error.message)
    throw error
  }
  const before = mesh.geometry
  const change: Change = {
    ids: [dataOf(o)!.id],
    triangles: triangles(new Mesh(geometry)) - triangles(new Mesh(before)),
    redo: () => (mesh.geometry = geometry),
    undo: () => (mesh.geometry = before),
  }
  change.redo()
  return change
}

/**
 * `mesh`: a primitive or a recipe becomes a plain mesh (a model node of one mesh, a
 * recipe's parts merged with a material group each) in the same step; then the edit, if
 * any, runs on part `part` (default 0).
 */
export function meshOp(need: Need, op: Extract<SceneOp, { op: 'mesh' }>): Change {
  const o = need(op.id)
  const kind = dataOf(o)!.kind
  if (!MESH_KINDS.includes(kind)) fail(`a ${kind} node has no mesh`)
  if (op.part !== undefined && (!Number.isInteger(op.part) || op.part < 0))
    fail('part must be a whole number of 0 or more')
  const steps: (() => Change)[] = []
  if (kind !== 'model') steps.push(() => restyle(o, plainLook(o)))
  if (op.edit !== undefined) steps.push(() => editPart(o, op.part ?? 0, op.edit))
  return combine([op.id], all(steps))
}

/** `node` taken out of its parent, put back in its place by undo */
function removal(node: Object3D): Change {
  const parent = node.parent!
  const index = parent.children.indexOf(node)
  const change: Change = {
    ids: [dataOf(node)!.id],
    structure: true,
    nodes: -1,
    triangles: -triangles(node),
    redo: () => node.removeFromParent(),
    undo: () => {
      parent.add(node)
      parent.children.splice(parent.children.indexOf(node), 1)
      parent.children.splice(index, 0, node)
    },
  }
  change.redo()
  return change
}

/**
 * `boolean`: `a` becomes one mesh (a model node, in its own place, with its first
 * material), `b` joined to it, cut from it or intersected with it, and `b` goes.
 */
export async function booleanOp(
  need: Need,
  op: Extract<SceneOp, { op: 'boolean' }>,
): Promise<Change> {
  if (!MODES.includes(op.mode)) fail('mode must be union, subtract or intersect')
  if (typeof op.a !== 'string' || op.a === op.b) fail('a and b must be two different mesh nodes')
  const a = needMesh(need, op.a)
  const b = needMesh(need, op.b)
  // both in a's space
  const ga = merged(a, false)
  const gb = merged(b, false, a)
  const { applyCsg } = await import('../recipe/csg')
  const raw = applyCsg(op.mode, [ga, gb])
  if (!raw.getAttribute('position').count)
    fail('the result is empty: the two objects do not overlap')
  let geometry = raw
  try {
    // as polygons, so that edit mode reads the faces back
    geometry = toGeometry(fromGeometry(raw))
    raw.dispose()
  } catch {
    // a result the edit mesh cannot hold stays triangles
  }
  const material = firstMaterial(meshParts(a)[0]!.material)
  const gd: NodeData = { id: op.a, kind: 'model' }
  const after: Look = (a as Mesh).isMesh
    ? { gd, children: [], geometry, material }
    : { gd, children: [new Mesh(geometry, material)] }
  return combine([op.a, op.b], all([() => restyle(a, after), () => removal(b)]), true)
}
