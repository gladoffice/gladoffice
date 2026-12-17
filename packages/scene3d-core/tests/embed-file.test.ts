// SPDX-License-Identifier: Apache-2.0
// A model file inserted on a page (docs/spec/scene3d-embed.md, Insert): the GLB the element
// keeps never names a file outside itself, or the saved design would not open again.
import { describe, expect, it } from 'vitest'
import { readModelFile } from '../src/embed/file'
import { gltfJson, outsideFiles } from '../src/io'
import { texturedGlb } from './io-node-helpers'

const file = (bytes: Uint8Array, name: string) => new File([bytes as BlobPart], name)

describe('an inserted model file', () => {
  it('a GLB that names nothing outside itself is kept as it is', async () => {
    const bytes = texturedGlb()
    expect((await readModelFile(file(bytes, 'tile.glb'))).glb).toEqual(bytes)
  })

  it('an inserted GLB naming an outside picture is written without it', async () => {
    for (const uri of ['tex.png', 'https://example.com/tex.png']) {
      const { glb } = await readModelFile(file(texturedGlb(uri), 'tile.glb'))
      const json = gltfJson(glb) as ReturnType<typeof gltfJson> & { meshes?: unknown[] }
      expect(outsideFiles(json)).toEqual([])
      expect(json.meshes).toHaveLength(1)
    }
  })
})
