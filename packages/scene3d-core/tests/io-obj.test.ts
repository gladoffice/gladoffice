// SPDX-License-Identifier: Apache-2.0
// An OBJ read in a worker (docs/spec/viewers.md, 3D model): what comes back is the model
// three.js reads on the page.
import { expect, test } from 'vitest'
import type { Object3D } from 'three'
import { loadModel } from '../src/io/load'
import { packObj, readObj, unpackObj } from '../src/io/obj'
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

/** the object as three.js writes it, its random ids numbered in order */
function written(object: Object3D): string {
  const ids: string[] = []
  return JSON.stringify(object.toJSON()).replace(
    /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi,
    (id) => `#${ids.includes(id) ? ids.indexOf(id) : ids.push(id) - 1}`,
  )
}

test.each([
  ['a rich file', RICH],
  ['a point cloud', CLOUD],
  ['a file with comments only', '# nothing yet\n'],
])('an OBJ sent from a worker is the model the page reads: %s', async (_, text) => {
  const here = await loadModel(utf8(text), 'x.obj')
  const { packed, transfer } = packObj(readObj(utf8(text)))
  const sent = unpackObj(structuredClone(packed, { transfer }))
  expect(written(sent.object)).toBe(written(here.object))
  expect(sent.missing).toEqual(here.missing)
  expect(sent.stats).toEqual(modelStats(here.object))
})
