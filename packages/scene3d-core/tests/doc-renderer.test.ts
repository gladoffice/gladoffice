// SPDX-License-Identifier: Apache-2.0
// KTX2 needs the view's renderer (docs/spec/scene3d.md, Saving and opening › Decoders):
// SceneDoc's opening and adding pass the one they are given to `./io`.
import { describe, expect, it, vi } from 'vitest'
import { Group, Mesh, BoxGeometry, MeshStandardMaterial } from 'three'

const calls = vi.hoisted(() => [] as { name: string; renderer: unknown }[])
vi.mock('../src/io/load', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/io/load')>()
  return {
    ...real,
    loadModel: async (_bytes: Uint8Array, name: string, options: { renderer?: unknown } = {}) => {
      calls.push({ name, renderer: options.renderer })
      return {
        object: new Group().add(new Mesh(new BoxGeometry(), new MeshStandardMaterial())),
        missing: [],
        animations: [],
      }
    },
  }
})

const { SceneDoc } = await import('../src/doc/index')

describe('the renderer for KTX2', () => {
  it('opening and adding a model pass the renderer to the reader', async () => {
    const renderer = { isWebGLRenderer: true } as never
    const bytes = new Uint8Array([1, 2, 3])
    const doc = await SceneDoc.open(bytes, 'a.obj', { renderer })
    await doc.addAsset(bytes, 'b.obj', { renderer })
    await doc.addAsset(bytes, 'c.obj')
    expect(calls).toEqual([
      { name: 'a.obj', renderer },
      { name: 'b.obj', renderer },
      { name: 'c.obj', renderer: undefined },
    ])
  })
})
