// SPDX-License-Identifier: Apache-2.0
/** The model's size, triangles and vertices (docs/spec/viewers.md, 3D model). */
import { Box3, Vector3, type BufferGeometry, type Mesh, type Object3D } from 'three'

export interface ModelStats {
  /** width, height and depth in the model's units */
  size: [number, number, number]
  triangles: number
  /** distinct vertex positions */
  vertices: number
}

/** the meshes of `object` and their geometries */
function geometries(object: Object3D): BufferGeometry[] {
  const list: BufferGeometry[] = []
  object.traverse((node) => {
    if ((node as Mesh).isMesh) list.push((node as Mesh).geometry)
  })
  return list
}

const countTriangles = (g: BufferGeometry) =>
  Math.floor((g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0)) / 3)

/** the triangles of every mesh in `object` */
export function triangles(object: Object3D): number {
  return geometries(object).reduce((sum, g) => sum + countTriangles(g), 0)
}

/** distinct positions of one geometry (an indexed geometry shares them already) */
function countVertices(g: BufferGeometry): number {
  const position = g.getAttribute('position')
  if (!position) return 0
  if (g.index) return position.count
  const seen = new Set<string>()
  for (let i = 0; i < position.count; i++)
    seen.add(`${position.getX(i)},${position.getY(i)},${position.getZ(i)}`)
  return seen.size
}

export function modelStats(object: Object3D): ModelStats {
  object.updateMatrixWorld(true)
  const size = new Box3().setFromObject(object).getSize(new Vector3())
  const list = geometries(object)
  return {
    size: [size.x, size.y, size.z].map((n) => (Number.isFinite(n) ? n : 0)) as [
      number,
      number,
      number,
    ],
    triangles: list.reduce((sum, g) => sum + countTriangles(g), 0),
    vertices: list.reduce((sum, g) => sum + countVertices(g), 0),
  }
}
