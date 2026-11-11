// SPDX-License-Identifier: Apache-2.0
/**
 * Save As GLB, OBJ and STL (docs/spec/viewers.md, 3D model) with three.js's exporters, each
 * loaded on its own Save As.
 */
import type { Object3D } from 'three'

export type ModelFormat = 'glb' | 'obj' | 'stl'

export async function saveModel(object: Object3D, format: ModelFormat): Promise<Uint8Array> {
  if (format === 'glb') {
    const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js')
    const glb = await new GLTFExporter().parseAsync(object, { binary: true })
    return new Uint8Array(glb as ArrayBuffer)
  }
  if (format === 'obj') {
    const { OBJExporter } = await import('three/examples/jsm/exporters/OBJExporter.js')
    return new TextEncoder().encode(new OBJExporter().parse(object))
  }
  const { STLExporter } = await import('three/examples/jsm/exporters/STLExporter.js')
  const stl = new STLExporter().parse(object, { binary: true })
  return new Uint8Array(stl.buffer, stl.byteOffset, stl.byteLength)
}
