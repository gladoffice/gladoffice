// SPDX-License-Identifier: Apache-2.0
// GladOffice's own models (docs/spec/scene3d.md, Model library, our own models).
import assert from 'node:assert/strict'
import test from 'node:test'
import { measureGlb, parseGlb } from '../lib/glb.mjs'
import { bowlProfile, MODELS, PACK, stonewareBowl } from '../sources/gladoffice.mjs'

test('the stoneware bowl is our own lathe: the same bytes every run, clay and glaze, a hollow bowl standing on its foot', () => {
  const glb = stonewareBowl()
  assert.ok(glb.equals(stonewareBowl()), 'the same bytes every run')
  assert.ok(glb.length < 400_000, `${glb.length} bytes`)
  const { json } = parseGlb(glb)
  // nothing from outside: no picture, no external buffer
  assert.equal(json.images, undefined)
  assert.ok(json.buffers.every((b) => b.uri === undefined))
  assert.deepEqual(
    json.materials.map((m) => m.name),
    ['Clay', 'Blue glaze'],
  )
  const [clay, glaze] = json.meshes[0].primitives
  assert.equal(clay.attributes.COLOR_0, undefined)
  assert.notEqual(glaze.attributes.COLOR_0, undefined, 'the glaze is coloured per vertex')
  const { size, triangles } = measureGlb(glb)
  assert.deepEqual(size, [0.36, 0.158, 0.36])
  assert.ok(triangles > 5000)
  // stands on its foot at y = 0, centred on the axis
  const position = json.accessors[clay.attributes.POSITION]
  assert.equal(position.min[1], 0)
  // hollow: the profile climbs the outer wall, crosses the rim and comes down inside to a well
  // far below the rim
  const { runs, rim } = bowlProfile()
  const points = runs.flatMap((run) => run.points)
  const top = points.findIndex(([, y]) => y === Math.max(...points.map((p) => p[1])))
  const well = points[points.length - 1]
  assert.equal(well[0], 0, 'the profile ends on the axis')
  assert.ok(well[1] < rim * 0.25, 'the well lies low in the bowl')
  assert.ok(top > 0 && top < points.length - 1)
  // its catalogue entry is ours and CC0
  assert.match(PACK.licenceText, /CC0 1\.0/)
  assert.equal(MODELS[0].stem, 'stoneware-bowl')
})
