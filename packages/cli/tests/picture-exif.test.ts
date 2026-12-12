// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Office compatibility on save, pictures: with no local browser to
// draw it, an Exif-rotated JPEG goes in tagged upright and turned by its drawing.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it, vi } from 'vitest'
import { jpegOrientation } from '@gladoffice/ooxml-repair/hidden-data'
import { run, tempDir } from './helpers'

vi.mock('../src/formats/picture-convert', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/formats/picture-convert')>()),
  // what it does without a browser: the bytes as they came
  officePicture: async (bytes: Uint8Array) => bytes,
}))

/** a JPEG header stored 800 x 400 with Exif orientation `orientation`; no pixels are decoded */
const jpeg = (orientation: number) =>
  // prettier-ignore
  Uint8Array.from([
    0xff, 0xd8,
    0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8,
    0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0,
    0xff, 0xc0, 0, 17, 8, 0x01, 0x90, 0x03, 0x20, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
    0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0, 0, 0xff, 0xd9,
  ])

it('docs insertPicture without a browser turns an Exif-rotated JPEG by its drawing', async () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'photo.jpg'), jpeg(6))
  writeFileSync(join(dir, 'doc.md'), '# Hi\n')
  const doc = join(dir, 'doc.docx')
  expect((await run(['convert', join(dir, 'doc.md'), '--to', 'docx', '--out', doc])).code).toBe(0)
  writeFileSync(
    join(dir, 'ops.json'),
    JSON.stringify([{ op: 'insertPicture', url: 'photo.jpg', width: '1in', afterBlockIndex: 0 }]),
  )
  const r = await run(['docs', 'apply', doc, '--ops', 'ops.json'], { cwd: dir })
  expect(r.code, r.stdout + r.stderr).toBe(0)
  // it shows 1 inch wide and 2 high: a frame 2 inches wide turned a quarter clockwise
  expect(r.stdout).toContain('96x192px')
  const zip = await JSZip.loadAsync(readFileSync(doc))
  const media = Object.keys(zip.files).filter((n) => /^word\/media\/.+\./.test(n))
  expect(media).toHaveLength(1)
  expect(jpegOrientation(await zip.file(media[0]!)!.async('uint8array'))).toBe(1)
  const xml = await zip.file('word/document.xml')!.async('string')
  expect(xml).toContain('<wp:extent cx="1828800" cy="914400"/>')
  expect(xml).toMatch(/<a:xfrm rot="5400000">/)
}, 120_000)
