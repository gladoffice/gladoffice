// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Office compatibility on save, pictures: with no local browser to
// draw it, an Exif-rotated JPEG goes in tagged upright and turned by its drawing. And
// docs/spec/office-hidden-data.md: a photo an op puts into a file goes without its camera data.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it, vi } from 'vitest'
import { jpegOrientation } from '@gladoffice/ooxml-repair/hidden-data'
import { jpegMetadata } from '@gladoffice/ooxml-repair/jpeg'
import { run, tempDir } from './helpers'
import { REPO, applyOk, businessDeck } from './slides-ops-helpers'

/** what the local browser draws; null without one */
const drawn = vi.hoisted(() => ({ jpeg: null as Uint8Array | null }))
vi.mock('../src/formats/picture-convert', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/formats/picture-convert')>()),
  // what it does without a browser: the bytes as they came
  officePicture: async (bytes: Uint8Array) => bytes,
  pictureConverter: () => ({
    convert: async () => drawn.jpeg,
    close: async () => {},
    missed: () => null,
  }),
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

const cameraPhoto = async () =>
  (
    await JSZip.loadAsync(
      readFileSync(join(REPO, 'packages/ooxml-repair/tests/fixtures/hidden-data.docx')),
    )
  )
    .file('word/media/photo.jpg')!
    .async('nodebuffer')

it('docs apply, sheet apply and a Markdown file made a document add a photo without its camera data', async () => {
  const dir = tempDir()
  const photo = await cameraPhoto()
  writeFileSync(join(dir, 'photo.jpg'), photo)
  writeFileSync(join(dir, 'doc.md'), '# Hi\n\n![Photo](photo.jpg)\n')
  writeFileSync(join(dir, 'table.csv'), 'a,b\n1,2\n')
  const url = `data:image/jpeg;base64,${photo.toString('base64')}`
  const docs = [
    { op: 'insertPicture', url: 'photo.jpg', width: '1in', afterBlockIndex: 0 },
    { op: 'setHeaderFooter', kind: 'header', image: url },
    { op: 'setWatermark', image: url },
  ]
  const sheet = { op: 'addImage', path: 'photo.jpg', anchorCell: 'D2' }
  writeFileSync(join(dir, 'docs.json'), JSON.stringify(docs))
  writeFileSync(join(dir, 'sheets.json'), JSON.stringify([sheet]))
  const steps = [
    ['convert', 'doc.md', '--to', 'docx', '--out', 'doc.docx'],
    ['docs', 'apply', 'doc.docx', '--ops', 'docs.json'],
    ['convert', 'table.csv', '--to', 'xlsx', '--out', 'book.xlsx'],
    ['sheet', 'apply', 'book.xlsx', '--ops', 'sheets.json'],
  ]
  for (const step of steps) {
    const r = await run(step, { cwd: dir })
    expect(r.code, r.stdout + r.stderr).toBe(0)
  }
  // equal pictures are one part, so a picture an op left uncut would be a part of its own
  for (const file of ['doc.docx', 'book.xlsx']) {
    const zip = await JSZip.loadAsync(readFileSync(join(dir, file)))
    const photos = Object.keys(zip.files).filter((n) => /\/media\/.+\.jpe?g$/.test(n))
    expect(photos.length, file).toBeGreaterThan(0)
    for (const name of photos)
      expect(jpegMetadata(await zip.file(name)!.async('uint8array')), name).toBeNull()
  }
}, 120_000)

it('slides apply adds a photo without its camera data, upright where a browser draws it', async () => {
  const photo = await cameraPhoto()
  expect(jpegMetadata(photo)?.kinds).toContain('GPS')
  const base64 = photo.toString('base64')
  const upright = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])
  const offset = { x: '1in', y: '1in', cx: '2in', cy: '2in' }
  for (const jpeg of [null, upright]) {
    drawn.jpeg = jpeg
    const { dir, file } = businessDeck()
    writeFileSync(join(dir, 'photo.jpg'), photo)
    const before = new Set(Object.keys((await JSZip.loadAsync(readFileSync(file))).files))
    const target = { slide: 1 }
    for (const op of [
      { op: 'addPicture', target, bytes: join(dir, 'photo.jpg'), offset },
      { op: 'addPicture', target, bytes: `data:image/jpeg;base64,${base64}`, offset },
      { op: 'addPicture', target, bytes: base64, ext: 'jpg', offset },
      { op: 'setBackground', target, kind: 'image', source: { bytes: join(dir, 'photo.jpg') } },
    ])
      await applyOk(file, [op])
    const zip = await JSZip.loadAsync(readFileSync(file))
    const added = Object.keys(zip.files).filter(
      (n) => /^ppt\/media\/.+\./.test(n) && !before.has(n),
    )
    const jpegs = added.filter((n) => /\.jpe?g$/.test(n))
    expect(jpegs.length).toBeGreaterThan(0)
    for (const name of jpegs) {
      const bytes = await zip.file(name)!.async('uint8array')
      expect(jpegMetadata(bytes)).toBeNull()
      expect(jpegOrientation(bytes)).toBe(jpeg ? 1 : jpegOrientation(photo))
    }
  }
}, 120_000)
