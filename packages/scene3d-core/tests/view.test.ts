// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { BoxGeometry, Mesh, Object3D, PerspectiveCamera } from 'three'
import { SceneDoc } from '../src/doc/index'
import { findNode, nodeIdOf, pickAt, selectionChange } from '../src/view/pick'

const camera = () => {
  const c = new PerspectiveCamera(50, 1, 0.1, 100)
  c.position.set(0, 0.5, 10)
  c.lookAt(0, 0.5, 0)
  c.updateMatrixWorld()
  return c
}

/** the canvas point (100 × 100) of a world point seen by `c` */
const at = (c: PerspectiveCamera, x: number, y: number, z: number) => {
  const p = new Mesh().position.set(x, y, z).project(c)
  return [((p.x + 1) / 2) * 100, ((1 - p.y) / 2) * 100] as const
}

describe('the view', () => {
  test('picking gives the nearest shown node under a point, a part giving its model', async () => {
    const doc = SceneDoc.create()
    await doc.apply([
      { op: 'add', id: 'left', node: { kind: 'primitive', shape: 'box', position: [-2, 0, 0] } },
      { op: 'add', id: 'g', node: { kind: 'group' } },
      {
        op: 'add',
        id: 'front',
        parent: 'g',
        node: { kind: 'primitive', shape: 'box', position: [2, 0, 2] },
      },
      { op: 'add', id: 'back', node: { kind: 'primitive', shape: 'box', position: [2, 0, -2] } },
    ])
    doc.root.updateMatrixWorld(true)
    const c = camera()
    const pick = (x: number, y: number, z: number) =>
      pickAt(c, [doc.root], ...at(c, x, y, z), 100, 100)
    expect(pick(-2, 0.5, 0)).toBe('left')
    // the nearer of two along the ray, and the node inside its group
    expect(pick(2, 0.5, 2)).toBe('front')
    expect(pick(0, 5, 0)).toBeNull()
    await doc.apply([{ op: 'visible', id: 'g', visible: false }])
    expect(pickAt(c, [doc.root], ...at(c, 2, 0.5, -2), 100, 100)).toBe('back')
    expect(pickAt(c, [doc.root], 50, 50, 0, 0)).toBeNull()
    // a part of a model, and a helper drawn for a light, stand for their node
    const part = new Mesh(new BoxGeometry())
    const model = new Object3D()
    model.userData.gd = { id: 'm', kind: 'model' }
    model.add(new Object3D().add(part))
    expect(nodeIdOf(part)).toBe('m')
    const helper = new Object3D()
    helper.userData.gdHelperFor = 'sun'
    expect(nodeIdOf(new Object3D().add(helper).children[0]!)).toBe('sun')
    expect(findNode(doc.root, 'front')?.parent).toBe(findNode(doc.root, 'g'))
  })

  test('selection adds and removes each node once', () => {
    expect(selectionChange([], ['a', 'b', 'a'])).toEqual({
      ids: ['a', 'b'],
      add: ['a', 'b'],
      remove: [],
    })
    expect(selectionChange(['a', 'b'], ['b', 'c'])).toEqual({
      ids: ['b', 'c'],
      add: ['c'],
      remove: ['a'],
    })
    expect(selectionChange(['a'], [])).toEqual({ ids: [], add: [], remove: ['a'] })
  })

  test('the view loads the gizmo only on use and never imports the document', () => {
    const source = (name: string) =>
      readFileSync(new URL(`../src/view/${name}`, import.meta.url), 'utf8')
    const imports = (text: string) =>
      [...text.matchAll(/^import (?!type )[^;]*?from '([^']+)'/gms)].map((m) => m[1])
    for (const name of ['index.ts', 'scene-view.ts', 'pick.ts']) {
      const found = imports(source(name))
      expect(
        found.filter((path) => /gizmo|TransformControls|\/doc\/|\/recipe|\/render/.test(path!)),
        name,
      ).toEqual([])
    }
    expect(source('scene-view.ts')).toContain("import('./gizmo')")
  })
})
