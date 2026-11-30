// SPDX-License-Identifier: Apache-2.0
// The GLB lightener (docs/spec/fly-through.md, 4.1, Lighter library models).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { syncBytes } from '../model-library/lib/catalogue.mjs'
import { packGlb, parseGlb } from '../model-library/lib/glb.mjs'
import { hasMagick, lightenGlb } from '../model-library/lighten-glb.mjs'

/** a picture made by ImageMagick: a noisy gradient, opaque or with a transparent half */
function picture(dir, name, opaque) {
  const out = join(dir, name)
  execFileSync('magick', [
    '-size',
    '700x700',
    'gradient:#2a6fdb-#f2b134',
    '-attenuate',
    '0.3',
    '+noise',
    'Uniform',
    ...(opaque
      ? []
      : [
          '-alpha',
          'set',
          '-region',
          '350x700',
          '-channel',
          'A',
          '-evaluate',
          'set',
          '0',
          '+region',
        ]),
    out,
  ])
  return readFileSync(out)
}

test(
  'a lightened GLB keeps its geometry and gets smaller pictures with the right types',
  { skip: !hasMagick() && 'ImageMagick is not here' },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'lighten-test-'))
    try {
      const positions = Buffer.alloc(36)
      ;[0, 0, 0, 1, 0, 0, 0, 2, 0].forEach((v, i) => positions.writeFloatLE(v, i * 4))
      const color = picture(dir, 'color.png', true)
      const cutout = picture(dir, 'cutout.png', false)
      const bin = Buffer.concat([positions, color, cutout])
      const glb = packGlb({
        json: {
          asset: { version: '2.0' },
          scenes: [{ nodes: [0] }],
          nodes: [{ mesh: 0 }],
          meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
          materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
          textures: [{ source: 0 }, { source: 1 }],
          images: [
            { bufferView: 1, mimeType: 'image/png' },
            { bufferView: 2, mimeType: 'image/png' },
          ],
          accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
          bufferViews: [
            { buffer: 0, byteOffset: 0, byteLength: 36 },
            { buffer: 0, byteOffset: 36, byteLength: color.length },
            { buffer: 0, byteOffset: 36 + color.length, byteLength: cutout.length },
          ],
          buffers: [{ byteLength: bin.length }],
        },
        bin,
      })
      const light = lightenGlb(glb, { max: 256 })
      assert.ok(light.length < glb.length / 2, `${light.length} of ${glb.length}`)
      const { json, bin: out } = parseGlb(light)
      // the geometry byte for byte
      const v = json.bufferViews[json.accessors[0].bufferView]
      assert.deepEqual(out.subarray(v.byteOffset, v.byteOffset + 36), positions)
      // the opaque picture as JPEG, the one with transparency as PNG, both at most 256 px
      assert.deepEqual(
        json.images.map((i) => i.mimeType),
        ['image/jpeg', 'image/png'],
      )
      for (const [i, image] of json.images.entries()) {
        const view = json.bufferViews[image.bufferView]
        const file = join(dir, `out${i}`)
        execFileSync('magick', ['-', file], {
          input: out.subarray(view.byteOffset, view.byteOffset + view.byteLength),
        })
        const size = execFileSync('magick', ['identify', '-format', '%w %h', file]).toString()
        assert.equal(size, '256 256')
      }
      // nothing to gain: the same bytes back
      assert.equal(lightenGlb(light, { max: 256 }).length <= light.length, true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test("the catalogue's bytes follow the files", () => {
  const dir = mkdtempSync(join(tmpdir(), 'sync-bytes-test-'))
  try {
    mkdirSync(join(dir, 'models'))
    writeFileSync(join(dir, 'models/a.glb'), Buffer.alloc(120))
    writeFileSync(join(dir, 'models/b.glb'), Buffer.alloc(80))
    const entry = (id, bytes) => ({ id, file: `models/${id}.glb`, bytes })
    // a: lighter than recorded; b: already right; c: not fetched, left as recorded
    const catalogue = { models: [entry('a', 500), entry('b', 80), entry('c', 40)] }
    assert.deepEqual(syncBytes(catalogue, dir), ['a'])
    assert.deepEqual(
      catalogue.models.map((m) => m.bytes),
      [120, 80, 40],
    )
    assert.deepEqual(syncBytes(catalogue, dir), [])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
