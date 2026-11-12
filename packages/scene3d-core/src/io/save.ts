// SPDX-License-Identifier: Apache-2.0
/**
 * Save As GLB, OBJ and STL (docs/spec/viewers.md, 3D model; docs/spec/scene3d.md, ./io)
 * with three.js's exporters, each loaded on its own Save As. The model is written as loaded,
 * whatever the view shows: the grid, axes and lights live in the view's scene, not in the
 * model, and the wireframe is the view's (it would make the GLB exporter write lines).
 */
import type { Material, Mesh, Object3D } from 'three'

export type ModelFormat = 'glb' | 'obj' | 'stl'

type Wire = Material & { wireframe?: boolean }

/**
 * `write` on the model with its wireframe materials swapped for copies without it, the
 * view's own materials put back afterwards (also when the export fails)
 */
async function asLoaded<T>(object: Object3D, write: () => Promise<T> | T): Promise<T> {
  const swapped: [Mesh, Mesh['material']][] = []
  const copies = new Map<Material, Material>()
  const plain = (m: Wire) => {
    if (!m.wireframe) return m
    let copy = copies.get(m) as Wire | undefined
    if (!copy) {
      copy = m.clone() as Wire
      copy.wireframe = false
      copies.set(m, copy)
    }
    return copy
  }
  object.traverse((node) => {
    const mesh = node as Mesh
    const m = mesh.material as Wire | Wire[] | undefined
    if (!m || !(Array.isArray(m) ? m.some((x) => x.wireframe) : m.wireframe)) return
    swapped.push([mesh, m])
    mesh.material = Array.isArray(m) ? m.map(plain) : plain(m)
  })
  try {
    return await write()
  } finally {
    for (const [mesh, m] of swapped) mesh.material = m
    for (const copy of copies.values()) copy.dispose()
  }
}

export async function saveModel(object: Object3D, format: ModelFormat): Promise<Uint8Array> {
  if (format === 'glb') return asLoaded(object, () => writeGlb(object))
  if (format === 'obj') {
    const { OBJExporter } = await import('three/examples/jsm/exporters/OBJExporter.js')
    return new TextEncoder().encode(await asLoaded(object, () => new OBJExporter().parse(object)))
  }
  const { STLExporter } = await import('three/examples/jsm/exporters/STLExporter.js')
  const stl = await asLoaded(object, () => new STLExporter().parse(object, { binary: true }))
  return new Uint8Array(stl.buffer, stl.byteOffset, stl.byteLength)
}

/** a GLB of `object`; `options` go to GLTFExporter (the document passes its own) */
export async function writeGlb(
  object: Object3D | Object3D[],
  options: Record<string, unknown> = {},
): Promise<Uint8Array> {
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js')
  const { writePictures } = await import('./pictures')
  // pictures with known bytes are written unchanged and the GLB is put together without
  // canvas or FileReader, so this runs in Node too (pictures.ts)
  const exporter = new GLTFExporter().register(writePictures as never)
  const glb = await exporter.parseAsync(object, { ...options, binary: true })
  return new Uint8Array(glb as ArrayBuffer)
}
