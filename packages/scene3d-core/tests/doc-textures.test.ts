// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import type { Mesh, MeshStandardMaterial } from 'three'
import { SceneDoc } from '../src/doc'
import { glbPictures, png2x2, texturedGlb } from './io-node-helpers'

describe('textures in a saved document (Node)', () => {
  test('a textured GLB opened as a document saves with the same picture bytes', async () => {
    const doc = await SceneDoc.open(texturedGlb(), 'tile.glb')
    const saved = await doc.save()
    expect(glbPictures(saved).images).toEqual([{ mimeType: 'image/png', bytes: png2x2() }])
    // reopened, the model still has its picture, and saves it unchanged once more
    const again = await SceneDoc.open(saved, 'tile.glb')
    let material: MeshStandardMaterial | undefined
    again.root.traverse((o) => {
      if ((o as Mesh).isMesh) material = (o as Mesh).material as MeshStandardMaterial
    })
    expect(material?.map?.image).toMatchObject({ width: 2, height: 2 })
    expect(glbPictures(await again.save()).images[0]!.bytes).toEqual(png2x2())
  })

  test('the same textured document saves to the same bytes twice', async () => {
    const doc = await SceneDoc.open(texturedGlb(), 'tile.glb')
    expect(await doc.save()).toEqual(await doc.save())
  })
})
