// SPDX-License-Identifier: Apache-2.0
// The model library in the 3D editor (docs/spec/scene3d.md, Model library): a library model
// into a real SceneDoc, and the browser kept out of the editor's first open.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { SceneDoc } from '@gladoffice/scene3d-core/doc'
import { addLibraryModel, glbFloor } from '../src/library/place'

const here = dirname(fileURLToPath(import.meta.url))
const SRC = join(here, '..', 'src')
// an untextured model of the library (its files are outside git: present after assets:fetch)
const LIBRARY_GLB = join(
  here,
  '../../../packages/model-library/files/models/kenney-furniture-bench.glb',
)

/** A GLB of a 1 m cube whose centre is at the origin (so half of it under the ground). */
function cubeGlb(): Uint8Array {
  const p = [
    [-0.5, -0.5, -0.5],
    [0.5, -0.5, -0.5],
    [0.5, 0.5, -0.5],
    [-0.5, 0.5, -0.5],
    [-0.5, -0.5, 0.5],
    [0.5, -0.5, 0.5],
    [0.5, 0.5, 0.5],
    [-0.5, 0.5, 0.5],
  ]
  // prettier-ignore
  const faces = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5]
  const positions = new Float32Array(p.flat())
  const indices = new Uint16Array(faces)
  const bin = new Uint8Array(positions.byteLength + indices.byteLength + 2)
  bin.set(new Uint8Array(positions.buffer), 0)
  bin.set(new Uint8Array(indices.buffer), positions.byteLength)
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'cube' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
      { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 8,
        type: 'VEC3',
        min: [-0.5, -0.5, -0.5],
        max: [0.5, 0.5, 0.5],
      },
      { bufferView: 1, componentType: 5123, count: indices.length, type: 'SCALAR' },
    ],
  }
  let text = new TextEncoder().encode(JSON.stringify(json))
  const padded = new Uint8Array(Math.ceil(text.byteLength / 4) * 4).fill(0x20)
  padded.set(text)
  text = padded
  const total = 12 + 8 + text.byteLength + 8 + bin.byteLength
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, total, true)
  view.setUint32(12, text.byteLength, true)
  view.setUint32(16, 0x4e4f534a, true)
  out.set(text, 20)
  view.setUint32(20 + text.byteLength, bin.byteLength, true)
  view.setUint32(24 + text.byteLength, 0x004e4942, true)
  out.set(bin, 28 + text.byteLength)
  return out
}

describe('model library in the editor', () => {
  it('a library model is added on the ground as one undo step', async () => {
    const real = existsSync(LIBRARY_GLB)
    const bytes = real ? new Uint8Array(readFileSync(LIBRARY_GLB)) : cubeGlb()
    const entry = real
      ? { id: 'kenney-furniture-bench', name: 'Bench' }
      : { id: 'test-cube', name: 'Cube' }
    const doc = SceneDoc.create()
    expect(doc.canUndo).toBe(false)
    const id = await addLibraryModel(doc, entry, bytes, [2, 0, -1])
    const tree = doc.describe()
    expect(tree).toHaveLength(1)
    expect(tree[0]).toMatchObject({ id, kind: 'model', name: entry.name })
    // its lowest point rests on the ground at the given x and z
    const { Box3 } = await import('three')
    const object = doc.node(id)!
    object.updateWorldMatrix(true, true)
    const box = new Box3().setFromObject(object)
    expect(box.min.y).toBeCloseTo(0, 4)
    expect(tree[0]!.position[0]).toBeCloseTo(2)
    expect(tree[0]!.position[2]).toBeCloseTo(-1)
    // one undo step takes it all away
    expect(doc.undo()).toBe(true)
    expect(doc.describe()).toEqual([])
    expect(doc.canUndo).toBe(false)
    expect(doc.redo()).toBe(true)
    expect(doc.describe()[0]).toMatchObject({ id, name: entry.name })
    doc.dispose()
  })

  it('a GLB floor is read through the node transforms', () => {
    expect(glbFloor(cubeGlb())).toBeCloseTo(-0.5)
    expect(glbFloor(new Uint8Array([1, 2, 3]))).toBe(0)
  })

  it("the library browser stays out of the editor's first open", () => {
    // every module of the editor outside src/library/ reaches the browser only through a
    // dynamic import(); none imports it statically. (Vacuous until the editor is merged.)
    const files: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, name.name)
        if (name.isDirectory()) {
          if (path !== join(SRC, 'library')) walk(path)
        } else if (/\.(ts|svelte)$/.test(name.name)) files.push(path)
      }
    }
    walk(SRC)
    // a static import or re-export (types are erased, so `import type` is allowed)
    const statically = (spec: string) =>
      new RegExp(String.raw`(?:^|\n)\s*(?:import|export)\s+(?!type\s)[^;]*?from\s+['"]${spec}['"]`)
    const library = statically(String.raw`[^'"]*\/library\/[^'"]*`)
    // the catalogue and the sample scenes' list (scene3d.md, New from template)
    const catalogue = statically(String.raw`@gladoffice/model-library(?:\/[^'"]*)?`)
    const offenders = files.filter((file) => {
      const text = readFileSync(file, 'utf8')
      return library.test(text) || catalogue.test(text)
    })
    expect(offenders.map((file) => relative(SRC, file))).toEqual([])
  })
})
