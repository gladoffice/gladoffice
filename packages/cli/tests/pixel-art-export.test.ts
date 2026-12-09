// SPDX-License-Identifier: Apache-2.0
// A pixel-art picture stays crisp through the app's own export, drawn in a real browser
// (docs/spec/editors/design-styles.md, Pixel-art pictures): the DOM capture keeps
// `image-rendering: pixelated`, so a scaled-up picture has no blended edge.
import { spawnSync } from 'node:child_process'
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

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0

/** a 200 × 200 page filled by the checker, drawn pixelated */
async function sprite(dir: string): Promise<string> {
  const doc = createDocument({ name: 'Sprite', width: 200, height: 200 })
  doc.pages[0]!.elements = [
    createImage({ id: 'px', src: checker(), x: 0, y: 0, width: 200, height: 200, pixelated: true }),
  ]
  return writeGladFile(join(dir, 'sprite.glad'), doc)
}

it.skipIf(!findBrowser())(
  'a pixelated picture exports to PNG with crisp pixels',
  async () => {
    const dir = tempDir()
    const glad = await sprite(dir)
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

/**
 * The grey values of a row through the checker's top half. Smoothed, the 2 px checker scaled
 * to 200 is a ramp across most of the row; crisp, only a lossy codec's few edge values are grey.
 */
const greys = (row: number[]) => row.filter((v) => v > 24 && v < 231).length

it.skipIf(!findBrowser())(
  'a pixelated picture exports to PDF with crisp pixels',
  async () => {
    const dir = tempDir()
    const glad = await sprite(dir)
    const pdf = join(dir, 'sprite.pdf')
    const r = await run(['convert', glad, '--to', 'pdf', '--out', pdf, '--json'], { cwd: dir })
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const shots = join(dir, 'shots')
    const drawn = await run(['render', pdf, '--out', shots, '--json'], { cwd: dir })
    expect(drawn.code, drawn.stdout + drawn.stderr).toBe(0)
    const file = (drawn.json().detail.files as { path: string }[])[0]!.path
    const png = PNG.sync.read(readFileSync(file))
    const y = Math.round(png.height / 4)
    const row = Array.from({ length: png.width }, (_, x) => png.data[(y * png.width + x) * 4]!)
    expect(greys(row)).toBeLessThanOrEqual(4)
    expect(row[Math.round(png.width / 20)]).toBeLessThan(24)
    expect(row[Math.round((png.width * 19) / 20)]).toBeGreaterThan(231)
  },
  120_000,
)

it.skipIf(!findBrowser() || !hasFfmpeg)(
  'a pixelated picture exports to MP4 with crisp pixels',
  async () => {
    const dir = tempDir()
    const glad = await sprite(dir)
    const mp4 = join(dir, 'sprite.mp4')
    const r = await run(
      ['convert', glad, '--to', 'mp4', '--seconds-per-page', '1', '--out', mp4, '--json'],
      { cwd: dir },
    )
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const frame = spawnSync(
      'ffmpeg',
      ['-v', 'error', '-i', mp4, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
      { maxBuffer: 1 << 24 },
    )
    expect(frame.status, String(frame.stderr)).toBe(0)
    // the video's own size (a square page), whatever export size it picks
    const side = Math.sqrt(frame.stdout.length)
    expect(Number.isInteger(side)).toBe(true)
    const y = Math.round(side / 4)
    const row = Array.from(frame.stdout.subarray(y * side, (y + 1) * side))
    // H.264 rings a little at the one hard edge; a smoothed picture is grey for half the row
    expect(greys(row)).toBeLessThanOrEqual(8)
    expect(row[Math.round(side / 20)]).toBeLessThan(24)
    expect(row[Math.round((side * 19) / 20)]).toBeGreaterThan(231)
  },
  180_000,
)

it.skipIf(!findBrowser())(
  'a pixelated picture exports to Word pre-scaled by a whole factor',
  async () => {
    const dir = tempDir()
    const glad = await sprite(dir)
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
