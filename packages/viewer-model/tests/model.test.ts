// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import {
  ModelError,
  loadModel,
  modelStats,
  saveModel,
  triangles,
} from '@gladoffice/scene3d-core/io'

/** a quad (two triangles) and a triangle on five vertices, 2 × 1 × 1 */
const OBJ = `mtllib house.mtl
v 0 0 0
v 2 0 0
v 2 1 0
v 0 1 0
v 1 1 1
f 1 2 3 4
f 4 3 5
`

// The reading, saving and statistics tests live with the code in
// packages/scene3d-core/tests/io.test.ts; this checks the viewer's path through core.
describe('3D model', () => {
  test('the viewer reads and saves through core as before', async () => {
    const { object, missing } = await loadModel(new TextEncoder().encode(OBJ), 'house.obj')
    expect(missing).toEqual(['house.mtl'])
    expect(modelStats(object)).toMatchObject({ triangles: 3, vertices: 5 })
    for (const format of ['glb', 'obj', 'stl'] as const) {
      const again = await loadModel(await saveModel(object, format), `house.${format}`)
      expect(triangles(again.object)).toBe(3)
    }
    const draco = { asset: { version: '2.0' }, extensionsRequired: ['KHR_draco_mesh_compression'] }
    const error = await loadModel(new TextEncoder().encode(JSON.stringify(draco)), 'a.gltf').catch(
      (e: unknown) => e,
    )
    expect(error).toBeInstanceOf(ModelError)
    expect((error as ModelError).names).toEqual(['Draco'])
  })
})
