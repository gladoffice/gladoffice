// SPDX-License-Identifier: Apache-2.0
// The 3D model viewer's reader for the agent (docs/spec/viewers.md, AI).
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three'
import { expect, test } from 'vitest'
import { modelReader } from '../src/reader'
import { modelStats } from '@gladoffice/scene3d-core/io'

test('the reader describes the file and reads each part', async () => {
  const wood = new MeshStandardMaterial({ name: 'Wood' })
  const box = new Mesh(new BoxGeometry(2, 1, 1), wood)
  box.name = 'Table'
  const leg = new Mesh(new BoxGeometry(0.1, 1, 0.1), [wood, new MeshStandardMaterial()])
  leg.name = 'Leg'
  const object = new Group().add(box, leg)
  const reader = modelReader(object, modelStats(object), 'chair.glb', ['texture.png'])
  const info = {
    format: 'GLB',
    size: [2, 1, 1],
    triangles: 24,
    vertices: 48,
    meshes: ['Table', 'Leg'],
    materials: ['Wood', '(unnamed)'],
    missing: ['texture.png'],
  }
  expect(await reader.info()).toEqual({ ...info, parts: ['info'] })
  expect((await reader.read({ part: 'info', limit: 20_000 })).data).toEqual(info)
  await expect(reader.read({ part: 'mesh', limit: 20_000 })).rejects.toThrow(/info/)
})
