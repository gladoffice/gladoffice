// SPDX-License-Identifier: Apache-2.0
// The lights a render adds (docs/spec/scene3d.md, Rendering a picture › Lights): the neutral
// rig of the viewport when the scene has no light but its ambient one, and the ambient once.
import { describe, expect, test } from 'vitest'
import { AmbientLight, DirectionalLight, HemisphereLight, type Light } from 'three'
import { SceneDoc } from '../src/doc/index'
import { RIG } from '../src/view/rig'
import { renderCamera, sceneSphere, stageLights } from '../src/render/stage'

const kinds = (lights: Light[]) =>
  lights.map((l) => [l.type, l.intensity]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))

describe('render lights', () => {
  test("a scene with only its ambient light gets the viewport's rig, and the ambient once", async () => {
    const doc = SceneDoc.create()
    await doc.apply([{ op: 'add', node: { kind: 'primitive', shape: 'box' } }])
    const sphere = sceneSphere(doc.root)
    const camera = renderCamera(null, sphere, 1)
    // the editor's source: the document's root, which holds the scene's ambient light
    const added = stageLights(doc.root, { ambient: 0.4, ambientColor: '#ffffff' }, camera, sphere)
    expect(kinds(added)).toEqual([
      ['DirectionalLight', RIG.key],
      ['HemisphereLight', RIG.hemisphere],
    ])
    const key = added.find((l) => l instanceof DirectionalLight)!
    expect(key.castShadow).toBe(true)
    expect(added.some((l) => l instanceof HemisphereLight)).toBe(true)
  })

  test("a scene light replaces the rig; a root without an ambient light gets the source's", async () => {
    const doc = SceneDoc.create()
    await doc.apply([
      { op: 'add', node: { kind: 'primitive', shape: 'box' } },
      { op: 'add', node: { kind: 'light', light: 'point', position: [1, 2, 1] } },
    ])
    const sphere = sceneSphere(doc.root)
    const camera = renderCamera(null, sphere, 1)
    expect(stageLights(doc.root, { ambient: 0.4 }, camera, sphere)).toEqual([])
    doc.ambientLight.removeFromParent()
    const added = stageLights(doc.root, { ambient: 0.5, ambientColor: '#ff0000' }, camera, sphere)
    expect(added).toHaveLength(1)
    expect(added[0]).toBeInstanceOf(AmbientLight)
    expect(added[0]!.intensity).toBe(0.5)
  })
})
