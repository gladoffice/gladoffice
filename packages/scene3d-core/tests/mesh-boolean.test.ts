// SPDX-License-Identifier: Apache-2.0
/** Boolean between two mesh nodes (docs/spec/scene3d.md, Phase 2: modelling, Boolean). */
import { describe, expect, test } from 'vitest'
import type { BufferGeometry } from 'three'
import { SceneDoc, SceneOpError, meshParts } from '../src/doc/index'
import { fromGeometry, isClosed, validate } from '../src/mesh/index'
import { volume } from './recipe-helpers'

async function twoBoxes() {
  const doc = SceneDoc.create()
  await doc.apply([
    { op: 'add', id: 'a', node: { kind: 'primitive', shape: 'box', position: [0, 0, 0] } },
    {
      op: 'add',
      id: 'b',
      node: {
        kind: 'primitive',
        shape: 'box',
        params: { width: 0.5, height: 2, depth: 0.5 },
        position: [0.5, 0, 0],
      },
    },
  ])
  return doc
}
const geometryOf = (doc: SceneDoc, id: string): BufferGeometry =>
  meshParts(doc.node(id)!)[0]!.geometry

describe('boolean', () => {
  test('a boolean subtract of two boxes is one closed mesh', async () => {
    const doc = await twoBoxes()
    const a = doc.node('a')!
    const before = geometryOf(doc, 'a')
    await doc.apply([{ op: 'boolean', a: 'a', b: 'b', mode: 'subtract' }])
    expect(doc.describe().map((n) => [n.id, n.kind])).toEqual([['a', 'model']])
    expect(doc.node('a')).toBe(a)
    const g = geometryOf(doc, 'a')
    const mesh = fromGeometry(g)
    expect(validate(mesh)).toEqual([])
    expect(isClosed(mesh)).toBe(true)
    // the box loses the quarter of the cutter inside it: 1 - 0.25 * 0.5 * 1
    expect(volume(g.index ? g.toNonIndexed() : g)).toBeCloseTo(0.875, 4)
    // one undo step gives both boxes back
    doc.undo()
    expect(doc.describe().map((n) => [n.id, n.kind])).toEqual([
      ['a', 'primitive'],
      ['b', 'primitive'],
    ])
    expect(geometryOf(doc, 'a')).toBe(before)
    doc.redo()
    expect(doc.describe()).toHaveLength(1)
  })

  test('a boolean result keeps the first object’s material, and it can be changed', async () => {
    const doc = await twoBoxes()
    await doc.apply([
      { op: 'material', id: 'a', material: { color: '#ff0000' } },
      { op: 'boolean', a: 'a', b: 'b', mode: 'subtract' },
    ])
    expect(doc.describe()[0]!.material).toMatchObject({ color: '#ff0000', opacity: 1 })
    await doc.apply([{ op: 'material', id: 'a', material: { color: '#00ff00' } }])
    expect(doc.describe()[0]!.material).toMatchObject({ color: '#00ff00' })
  })

  test('union and intersect follow the nodes’ transforms', async () => {
    const doc = await twoBoxes()
    await doc.apply([{ op: 'transform', id: 'a', position: [1, 0, 0], scale: [2, 1, 1] }])
    await doc.apply([{ op: 'transform', id: 'b', position: [1.5, 0, 0] }])
    await doc.apply([{ op: 'boolean', a: 'a', b: 'b', mode: 'intersect' }])
    const g = geometryOf(doc, 'a')
    // in a's local space: the cutter is 0.25 wide there (a is scaled by 2), 1 high
    expect(volume(g.index ? g.toNonIndexed() : g)).toBeCloseTo(0.125, 4)
    doc.undo()
    await doc.apply([{ op: 'boolean', a: 'b', b: 'a', mode: 'union' }])
    expect(doc.describe().map((n) => n.id)).toEqual(['b'])
    expect(isClosed(fromGeometry(geometryOf(doc, 'b')))).toBe(true)
  })

  test('a boolean needs two different mesh nodes and a mode', async () => {
    const doc = await twoBoxes()
    await doc.apply([{ op: 'add', id: 'l', node: { kind: 'light', light: 'point' } }])
    const reject = (op: object) =>
      doc.apply([op as never]).catch((e: unknown) => (e as SceneOpError).message)
    expect(await reject({ op: 'boolean', a: 'a', b: 'a', mode: 'union' })).toMatch(/two different/)
    expect(await reject({ op: 'boolean', a: 'a', b: 'l', mode: 'union' })).toMatch(/no mesh/)
    expect(await reject({ op: 'boolean', a: 'a', b: 'b', mode: 'melt' })).toMatch(
      /union, subtract or intersect/,
    )
    expect(await reject({ op: 'boolean', a: 'a', b: 'b', mode: 'union' })).toBeUndefined()
  })
})
