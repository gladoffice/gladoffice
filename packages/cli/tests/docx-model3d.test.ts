// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-model3d.md, AI and outside agents: the CLI inserts a 3D picture and sets its
// camera without drawing; the file keeps the model and opens with a stale poster.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it, vi } from 'vitest'
import { run, tempDir, tinyGlb } from './helpers'

// the 3D commands and ops with the 3D switch on (docs/spec/scene3d.md, Feature switch)
vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: true,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_BETA_FORMATS: false,
  FEATURE_LIVING: false,
}))

const REPO = resolve(__dirname, '../../..')
const DOCX = join(REPO, 'apps/docs/tests/pagination-corpus/docx/01-simple-english.docx')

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
