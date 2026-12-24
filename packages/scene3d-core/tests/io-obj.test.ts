// SPDX-License-Identifier: Apache-2.0
// An OBJ or STL read in a worker (docs/spec/viewers.md, 3D model): what comes back is the model
// three.js reads on the page.
import { expect, test } from 'vitest'
import type { Object3D } from 'three'
import { loadModel } from '../src/io/load'
import { packModel, unpackModel } from '../src/io/obj'
import { modelStats } from '../src/io/stats'

const utf8 = (s: string) => new TextEncoder().encode(s)

/** groups, several materials in one object, one shared, normals, UVs, colours, lines, points */
const RICH = `mtllib a.mtl
mtllib b.mtl
v 0 0 0 1 0 0
v 2 0 0 0 1 0
v 2 1 0 0 0 1
v 0 1 0 1 1 1
v 1 1 1 1 1 0
vt 0 0
vt 1 0
vt 1 1
vn 0 0 1
o house
usemtl wall
f 1/1/1 2/2/1 3/3/1
usemtl roof
s off
f 4 3 5
o yard
usemtl wall
f 1 2 3 4
o wire
l 1 2 3
o dots
p 1 2 3
`
const CLOUD = 'v 0 0 0 1 0 0\nv 1 0 0 0 1 0\nv 0 2 0 0 0 1\n'

const facet = (z: number) =>
  `facet normal 0 0 1\nouter loop\nvertex 0 0 ${z}\nvertex 1 0 ${z}\nvertex 0 1 ${z}\nendloop\nendfacet\n`
/** two solids: two groups, and their names */
const SOLIDS = `solid one\n${facet(0)}${facet(1)}endsolid one\nsolid two\n${facet(2)}endsolid two\n`
/** one triangle with its own colour */
function colouredStl(): Uint8Array {
  const bytes = new Uint8Array(84 + 50)
  bytes.set(utf8('COLOR=abcd'))
  const view = new DataView(bytes.buffer)
  view.setUint32(80, 1, true)
  ;[0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 2, 0].forEach((n, i) => view.setFloat32(84 + i * 4, n, true))
  view.setUint16(84 + 48, 0x1f, true)
  return bytes
}

/** the object as three.js writes it, its random ids numbered in order */
function written(object: Object3D): string {
  const ids: string[] = []
  return JSON.stringify(object.toJSON()).replace(
    /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi,
    (id) => `#${ids.includes(id) ? ids.indexOf(id) : ids.push(id) - 1}`,
  )
}

test.each([
  ['a rich OBJ', 'x.obj', utf8(RICH)],
  ['a point cloud', 'x.obj', utf8(CLOUD)],
  ['an OBJ with comments only', 'x.obj', utf8('# nothing yet\n')],
  ['a text STL of two solids', 'x.STL', utf8(SOLIDS)],
  ['a binary STL with colours', 'x.stl', colouredStl()],
])('a file sent from a worker is the model the page reads: %s', async (_, name, bytes) => {
  const here = await loadModel(bytes, name)
  const { packed, transfer } = packModel(bytes, name)
  const sent = unpackModel(structuredClone(packed, { transfer }))
  expect(written(sent.object)).toBe(written(here.object))
  expect(sent.missing).toEqual(here.missing)
  expect(sent.stats).toEqual(modelStats(here.object))
})
