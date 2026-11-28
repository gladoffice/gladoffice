// SPDX-License-Identifier: Apache-2.0
import { BufferGeometry, Mesh, MeshStandardMaterial, type Object3D } from 'three'
import { describe, expect, it } from 'vitest'
import { bodyObject } from '../scenery'

const PLANETS = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune']

const meshes = (o: Object3D) => {
  const list: Mesh[] = []
  o.traverse((n) => {
    if (n instanceof Mesh) list.push(n)
  })
  return list
}

describe('built-in bodies', () => {
  it('a planet is a lit sphere; Saturn and Uranus carry rings in their equator', async () => {
    // the planets need no canvas: their procedural maps are data textures
    const opts = { light: false, doc: {} as Document }
    expect(await bodyObject('planet-x', {}, opts)).toBeNull()
    for (const body of PLANETS) {
      const object = (await bodyObject(body, {}, opts))!
      expect(object, body).not.toBeNull()
      const globe = meshes(object).find((m) => m.name === 'globe')!
      // lit by the scene's lights, so its night side is dark
      expect(globe.material, body).toBeInstanceOf(MeshStandardMaterial)
      const rings = meshes(object).find((m) => m.name === 'rings')
      expect(!!rings, body).toBe(body === 'saturn' || body === 'uranus')
      if (!rings) continue
      const position = (rings.geometry as BufferGeometry).getAttribute('position')
      let inner = Infinity
      let outer = 0
      for (let i = 0; i < position.count; i++) {
        expect(Math.abs(position.getY(i))).toBeLessThan(1e-6)
        const r = Math.hypot(position.getX(i), position.getZ(i))
        inner = Math.min(inner, r)
        outer = Math.max(outer, r)
      }
      expect(inner).toBeGreaterThan(1.1)
      expect(outer).toBeLessThan(2.5)
    }
  })
})
