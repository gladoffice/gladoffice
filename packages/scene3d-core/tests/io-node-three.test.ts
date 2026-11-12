// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import { BoxGeometry, Mesh } from 'three'

describe('one three.js in Node (docs/spec/scene3d.md, CLI packaging)', () => {
  // three-bvh-csg has no `exports`: Node took its UMD `main`, which requires three's
  // deprecated CommonJS entry; its ES source (`module`) imports three as the document does
  test('CSG runs on the same three module as the document', async () => {
    const csg = await import('three-bvh-csg')
    // a CommonJS module reaches an ES import with a `default`; the ES source has none
    expect('default' in csg).toBe(false)
    const brush = new csg.Brush(new BoxGeometry())
    expect(brush).toBeInstanceOf(Mesh)
    brush.geometry.dispose()
  })
})
