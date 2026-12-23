// SPDX-License-Identifier: Apache-2.0
/**
 * Save As GLB, OBJ and STL (docs/spec/viewers.md, 3D model; docs/spec/scene3d.md, ./io)
 * with three.js's exporters, each loaded on its own Save As. The model is written as loaded,
 * whatever the view shows: the grid, axes and lights live in the view's scene, not in the
 * model, and the wireframe is the view's (it would make the GLB exporter write lines).
 */
import type { Material, Mesh, Object3D } from 'three'
import type { Credit } from './rest'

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

/** `credit`: that of the file `object` was read from, which a GLB keeps */
export async function saveModel(
  object: Object3D,
  format: ModelFormat,
  credit?: Credit,
): Promise<Uint8Array> {
  if (format === 'glb') return asLoaded(object, () => writeGlb(object, { credit }))
  if (format === 'obj') {
    const { OBJExporter } = await import('three/examples/jsm/exporters/OBJExporter.js')
    const obj = await asLoaded(object, () =>
      shownOnly(object, () => new OBJExporter().parse(object)),
    )
    return new TextEncoder().encode(obj)
  }
  const { STLExporter } = await import('three/examples/jsm/exporters/STLExporter.js')
  const stl = await asLoaded(object, () =>
    shownOnly(object, () => new STLExporter().parse(object, { binary: true })),
  )
  return new Uint8Array(stl.buffer, stl.byteOffset, stl.byteLength)
}

/**
 * `write` with the hidden nodes taken out and the world matrices brought up to date: three's
 * OBJ and STL writers ignore `visible` and read `matrixWorld` as it is (GLTFExporter skips
 * hidden nodes itself). `write` is synchronous, so no frame sees the nodes gone.
 */
function shownOnly<T>(object: Object3D, write: () => T): T {
  object.updateMatrixWorld(true)
  const out: [Object3D, number, Object3D][] = []
  // last child first, so each parent's indices stay valid while they are spliced out
  const walk = (node: Object3D) => {
    for (let i = node.children.length - 1; i >= 0; i--) {
      const child = node.children[i]!
      if (child.visible) walk(child)
      else out.push([node, i, child])
    }
  }
  walk(object)
  for (const [parent, i] of out) parent.children.splice(i, 1)
  try {
    return write()
  } finally {
    for (const [parent, i, child] of out.reverse()) parent.children.splice(i, 0, child)
  }
}

/** a GLB of `object`; `options` and `plugin` go to GLTFExporter (the document passes its own) */
export async function writeGlb(
  object: Object3D | Object3D[],
  options: Record<string, unknown> = {},
  plugin?: (writer: never) => { name: string },
): Promise<Uint8Array> {
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js')
  const { writePictures } = await import('./pictures')
  // pictures with known bytes are written unchanged and the GLB is put together without
  // canvas or FileReader, so this runs in Node too (pictures.ts)
  const exporter = new GLTFExporter().register(writePictures as never)
  if (plugin) exporter.register(plugin as never)
  // the unknown extensions the reader left in userData go back where they were (rest.ts)
  const glb = await exporter.parseAsync(object, {
    ...options,
    includeCustomExtensions: true,
    binary: true,
  })
  return new Uint8Array(glb as ArrayBuffer)
}
