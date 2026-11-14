// SPDX-License-Identifier: Apache-2.0
/**
 * The model as the agent reads it (docs/spec/viewers.md, AI): its format, size, triangles
 * and vertices, its meshes and materials by name, and the files it names that were left
 * out. DOM-free; loaded with the first agent call.
 */
import type { Material, Mesh, Object3D } from 'three'
import type { ViewerReader } from '@gladoffice/viewer-kit'
import type { ModelStats } from '@gladoffice/scene3d-core/io'

const UNNAMED = '(unnamed)'

export function modelReader(
  object: Object3D,
  stats: ModelStats,
  name: string,
  missing: string[],
): ViewerReader {
  const meshes: string[] = []
  const materials = new Set<Material>()
  object.traverse((node) => {
    const mesh = node as Mesh
    if (!mesh.isMesh) return
    meshes.push(mesh.name || UNNAMED)
    for (const material of [mesh.material].flat()) materials.add(material)
  })
  const info = {
    format: /\.([^.]+)$/.exec(name)?.[1]?.toUpperCase() ?? '',
    size: stats.size.map((n) => Math.round(n * 1000) / 1000),
    triangles: stats.triangles,
    vertices: stats.vertices,
    meshes,
    materials: [...materials].map((material) => material.name || UNNAMED),
    ...(missing.length ? { missing } : {}),
  }
  return {
    async info() {
      return { ...info, parts: ['info'] }
    },
    async read({ part = 'info' }) {
      if (part !== 'info') throw new Error(`Unknown part "${part}"; the only part is info.`)
      return { data: info }
    },
  }
}
