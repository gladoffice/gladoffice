// SPDX-License-Identifier: Apache-2.0
/** Move, rotate and scale of the selected elements: one matrix on their vertices. */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { MeshEditError, cloneMesh, type EditMesh } from './mesh'
import { selectedVerts, type MeshSelection } from './select'
import { finish, type ToolResult } from './tool'
import type { Vec3 } from './vec'

export interface TransformParams {
  /** a column-major 4 × 4 matrix (three.js `Matrix4.elements`); when given, the rest is ignored */
  matrix?: number[]
  translate?: Vec3
  /** degrees, Euler XYZ */
  rotate?: Vec3
  scale?: Vec3
  /** the centre of rotation and scale; default the selected vertices' centre */
  pivot?: Vec3
}

/** the matrix of a transform's parameters for the given selected vertices */
export function transformMatrix(mesh: EditMesh, verts: number[], p: TransformParams): Matrix4 {
  if (p.matrix) {
    if (p.matrix.length !== 16 || !p.matrix.every(Number.isFinite))
      throw new MeshEditError('params', 'matrix must be 16 finite numbers')
    return new Matrix4().fromArray(p.matrix)
  }
  let pivot = p.pivot
  if (!pivot) {
    const c: Vec3 = [0, 0, 0]
    for (const v of verts)
      for (let k = 0; k < 3; k++) c[k]! += mesh.positions[3 * v + k]! / verts.length
    pivot = c
  }
  const r = p.rotate ?? [0, 0, 0]
  const d = Math.PI / 180
  const q = new Quaternion().setFromEuler(new Euler(r[0] * d, r[1] * d, r[2] * d, 'XYZ'))
  const s = p.scale ?? [1, 1, 1]
  const t = p.translate ?? [0, 0, 0]
  const local = new Matrix4().compose(
    new Vector3(...t).add(new Vector3(...pivot)),
    q,
    new Vector3(...s),
  )
  return local.multiply(new Matrix4().makeTranslation(-pivot[0], -pivot[1], -pivot[2]))
}

export function transform(mesh: EditMesh, sel: MeshSelection, p: TransformParams): ToolResult {
  const out = cloneMesh(mesh)
  const verts = selectedVerts(out, sel)
  if (!verts.length) throw new MeshEditError('selection', 'nothing is selected')
  const m = transformMatrix(out, verts, p)
  const v = new Vector3()
  for (const i of verts) {
    v.fromArray(out.positions, 3 * i).applyMatrix4(m)
    out.positions[3 * i] = v.x
    out.positions[3 * i + 1] = v.y
    out.positions[3 * i + 2] = v.z
  }
  return finish(out, sel, 'the transform')
}
