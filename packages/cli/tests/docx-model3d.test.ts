// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-model3d.md, AI and outside agents: the CLI inserts a 3D picture and sets its
// camera without drawing; the file keeps the model and opens with a stale poster.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it, vi } from 'vitest'
import { run, tempDir } from './helpers'

// the 3D commands and ops with the 3D switch on (docs/spec/scene3d.md, Feature switch)
vi.mock('@gladoffice/platform/features', () => ({ FEATURE_3D: true, FEATURE_SVG: true, FEATURE_VIDEO: true }))

const REPO = resolve(__dirname, '../../..')
const DOCX = join(REPO, 'apps/docs/tests/pagination-corpus/docx/01-simple-english.docx')

/** a GLB holding only its JSON: one mesh whose box is -1..1 */
function tinyGlb(): string {
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ componentType: 5126, count: 3, type: 'VEC3', min: [-1, -1, -1], max: [1, 1, 1] }],
  })
  const text = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4, ' '))
  const head = Buffer.alloc(20)
  head.writeUInt32LE(0x46546c67, 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(20 + text.length, 8)
  head.writeUInt32LE(text.length, 12)
  head.writeUInt32LE(0x4e4f534a, 16)
  return `data:model/gltf-binary;base64,${Buffer.concat([head, text]).toString('base64')}`
}

describe('gladoffice docs: 3D pictures', () => {
  it('docs apply inserts a 3D picture and sets its camera; docs read shows the model', async () => {
    const dir = tempDir()
    const copy = join(dir, 'doc.docx')
    writeFileSync(copy, readFileSync(DOCX))
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([{ op: 'insertModel3d', afterBlockIndex: 0, src: tinyGlb() }]),
    )
    expect((await run(['docs', 'apply', copy, '--ops', ops, '--json'])).code).toBe(0)
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'setModel3dCamera', target: { nodeType: 'image' }, view: 'front', azimuth: 20 },
      ]),
    )
    expect((await run(['docs', 'apply', copy, '--ops', ops, '--json'])).code).toBe(0)
    const xml = await (
      await JSZip.loadAsync(readFileSync(copy))
    )
      .file('word/document.xml')!
      .async('string')
    expect(xml).toContain('<am3d:model3d r:embed=')
    // drawn by no one: written without am3d:raster, so GladOffice draws it on open
    expect(xml).not.toContain('am3d:raster')
    const read = await run(['docs', 'read', copy, '--range', '1', '--json'])
    expect(read.json().detail.items[0].model3d).toMatch(
      /^3D model \(GLB, [\d.]+ KB; camera azimuth 20, elevation 0, distance [\d.]+, fov 45\)$/,
    )
  })
})
