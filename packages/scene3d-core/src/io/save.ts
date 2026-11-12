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
  readerForNode()
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js')
  const glb = await new GLTFExporter().parseAsync(object, { ...options, binary: true })
  return new Uint8Array(glb as ArrayBuffer)
}

/**
 * GLTFExporter reads its blobs with FileReader, which Node (the CLI, unit tests) lacks: the
 * smallest stand-in, on Blob.arrayBuffer, installed only where FileReader is missing.
 */
function readerForNode() {
  if (typeof globalThis.FileReader !== 'undefined') return
  class NodeReader {
    result: ArrayBuffer | string | null = null
    onload: ((event: { target: NodeReader }) => void) | null = null
    onloadend: ((event: { target: NodeReader }) => void) | null = null
    onerror: ((error: unknown) => void) | null = null
    private done(result: ArrayBuffer | string) {
      this.result = result
      this.onload?.({ target: this })
      this.onloadend?.({ target: this })
    }
    readAsArrayBuffer(blob: Blob) {
      blob.arrayBuffer().then(
        (b) => this.done(b),
        (e: unknown) => this.onerror?.(e),
      )
    }
    readAsDataURL(blob: Blob) {
      blob.arrayBuffer().then(
        (b) =>
          this.done(
            `data:${blob.type || 'application/octet-stream'};base64,${btoa(
              Array.from(new Uint8Array(b), (c) => String.fromCharCode(c)).join(''),
            )}`,
          ),
        (e: unknown) => this.onerror?.(e),
      )
    }
  }
  ;(globalThis as { FileReader?: unknown }).FileReader = NodeReader
}
