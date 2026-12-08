// SPDX-License-Identifier: Apache-2.0
// A pixel-art picture stays crisp through the app's own export, drawn in a real browser
// (docs/spec/editors/design-styles.md, Pixel-art pictures): the DOM capture keeps
// `image-rendering: pixelated`, so a scaled-up picture has no blended edge.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { createDocument, createImage } from '@gladoffice/artboard/utils/factory'
import { findBrowser } from '../src/formats/diagrams'
import { run, tempDir, writeGladFile } from './helpers'

/** a 2 × 2 checker: black and white */
function checker(): string {
  const png = new PNG({ width: 2, height: 2 })
  for (let i = 0; i < 4; i++) {
    const v = i === 0 || i === 3 ? 0 : 255
    png.data.set([v, v, v, 255], i * 4)
  }
  return `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`
}

it.skipIf(!findBrowser())(
  'a pixelated picture exports to PNG with crisp pixels',
  async () => {
    const dir = tempDir()
    const doc = createDocument({ name: 'Sprite', width: 200, height: 200 })
    doc.pages[0]!.elements = [
      createImage({
        id: 'px',
        src: checker(),
        x: 0,
        y: 0,
        width: 200,
        height: 200,
        pixelated: true,
      }),
    ]
    const glad = await writeGladFile(join(dir, 'sprite.glad'), doc)
    const out = join(dir, 'sprite.png')
    const r = await run(['convert', glad, '--to', 'png', '--scale', '1', '--out', out, '--json'], {
      cwd: dir,
    })
    expect(r.code, r.stdout).toBe(0)
    const png = PNG.sync.read(readFileSync(out))
    expect([png.width, png.height]).toEqual([200, 200])
    // a row through the top half: black, then white, nothing in between
    const row = Array.from({ length: 200 }, (_, x) => png.data[(50 * 200 + x) * 4]!)
    expect(row.filter((v) => v > 8 && v < 247)).toEqual([])
    expect(row[10]).toBeLessThan(8)
    expect(row[190]).toBeGreaterThan(247)
  },
  120_000,
)

it.skipIf(!findBrowser())(
  'a pixelated picture exports to Word pre-scaled by a whole factor',
  async () => {
    const dir = tempDir()
    const doc = createDocument({ name: 'Sprite', width: 200, height: 200 })
    doc.pages[0]!.elements = [
      createImage({
        id: 'px',
        src: checker(),
        x: 0,
        y: 0,
        width: 200,
        height: 200,
        pixelated: true,
      }),
    ]
    const glad = await writeGladFile(join(dir, 'sprite.glad'), doc)
    const out = join(dir, 'sprite.docx')
    const r = await run(['convert', glad, '--to', 'docx', '--out', out, '--json'], { cwd: dir })
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const zip = await JSZip.loadAsync(readFileSync(out))
    const media = Object.keys(zip.files).filter((n) => /^word\/media\/./.test(n))
    expect(media).toHaveLength(1)
    const png = PNG.sync.read(Buffer.from(await zip.file(media[0]!)!.async('uint8array')))
    // drawn at 200 page px, 2 px each: 400 / 2 = a factor of 200, every block one source pixel
    expect([png.width, png.height]).toEqual([400, 400])
    const row = Array.from({ length: 400 }, (_, x) => png.data[(100 * 400 + x) * 4]!)
    expect(row.filter((v) => v > 8 && v < 247)).toEqual([])
    // the checker itself: black then white, and the document places it
    expect([row[10], row[390]]).toEqual([0, 255])
    const body = await zip.file('word/document.xml')!.async('string')
    expect(body).toMatch(/<a:blip r:embed=/)
  },
  120_000,
)
