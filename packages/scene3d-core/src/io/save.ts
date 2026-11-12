// SPDX-License-Identifier: Apache-2.0
/**
 * Save As GLB, OBJ and STL (docs/spec/viewers.md, 3D model; docs/spec/scene3d.md, ./io)
 * with three.js's exporters, each loaded on its own Save As.
 */
import type { Object3D } from 'three'

export type ModelFormat = 'glb' | 'obj' | 'stl'

export async function saveModel(object: Object3D, format: ModelFormat): Promise<Uint8Array> {
  if (format === 'glb') return writeGlb(object)
  if (format === 'obj') {
    const { OBJExporter } = await import('three/examples/jsm/exporters/OBJExporter.js')
    return new TextEncoder().encode(new OBJExporter().parse(object))
  }
  const { STLExporter } = await import('three/examples/jsm/exporters/STLExporter.js')
  const stl = new STLExporter().parse(object, { binary: true })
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
