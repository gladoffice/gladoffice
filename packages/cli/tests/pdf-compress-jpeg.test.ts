// SPDX-License-Identifier: Apache-2.0
// pdf_compress with the local browser's JPEG encoder (docs/spec/pdf-agent.md, Command line
// and MCP: "a resampled image is re-encoded as JPEG in the local Chrome, Chromium or Edge").
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { findBrowser } from '../src/formats/diagrams'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[]) => run([...argv, '--json'], { env })

/** The image XObjects of the first page: filter, pixel size and stream bytes. */
async function pictures(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes)
  const xobjects = pdf.getPage(0).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
  return xobjects.keys().map((key) => {
    const stream = xobjects.lookup(key) as PDFRawStream
    const number = (name: string) => stream.dict.lookup(PDFName.of(name), PDFNumber).asNumber()
    return {
      filter: String(stream.dict.lookup(PDFName.of('Filter'))),
      width: number('Width'),
      height: number('Height'),
      data: stream.contents,
    }
  })
}

describe.skipIf(!findBrowser())('pdf_compress in the local browser', () => {
  it('pdf apply re-encodes a resampled image as JPEG that still shows the picture', async () => {
    const dir = tempDir()
    // 400 px over one inch: 400 dpi, which medium (150 dpi) resamples
    const png = new PNG({ width: 400, height: 400 })
    for (let y = 0; y < 400; y++)
      for (let x = 0; x < 400; x++) {
        const i = (y * 400 + x) * 4
        const red = x < 200
        png.data[i] = red ? 220 : 20
        png.data[i + 1] = 20
        png.data[i + 2] = red ? 20 : 220
        png.data[i + 3] = 255
      }
    const doc = await PDFDocument.create()
    doc
      .addPage([200, 200])
      .drawImage(await doc.embedPng(PNG.sync.write(png)), { x: 64, y: 64, width: 72, height: 72 })
    const file = join(dir, 'scan.pdf')
    const original = await doc.save()
    writeFileSync(file, original)
    expect((await pictures(original))[0]).toMatchObject({ width: 400, height: 400 })
    const opsPath = join(dir, 'ops.json')
    writeFileSync(opsPath, JSON.stringify([{ op: 'pdf_compress', quality: 'medium' }]))
    const out = join(dir, 'small.pdf')
    const r = await cli(['pdf', 'apply', file, '--ops', opsPath, '--out', out])
    expect(r.code, r.stdout).toBe(0)
    const bytes = readFileSync(out)
    expect(bytes.length).toBeLessThan(original.length)
    const [picture] = await pictures(bytes)
    expect(picture).toMatchObject({ filter: '/DCTDecode', width: 150, height: 150 })
    // a real JPEG: SOI first, EOI last
    expect([...picture!.data.subarray(0, 2)]).toEqual([0xff, 0xd8])
    expect([...picture!.data.subarray(-2)]).toEqual([0xff, 0xd9])

    const shot = await cli(['render', out, '--out', join(dir, 'shots'), '--page', '1'])
    expect(shot.code, shot.stdout).toBe(0)
    const page = PNG.sync.read(readFileSync(shot.json().detail.files[0].path))
    const pixel = (fx: number, fy: number) => {
      const i = (Math.round(fy * page.height) * page.width + Math.round(fx * page.width)) * 4
      return [...page.data.subarray(i, i + 3)]
    }
    // the picture spans 0.32..0.68 of the page each way
    const [lr, lg, lb] = pixel(0.4, 0.5)
    const [rr, rg, rb] = pixel(0.6, 0.5)
    expect(lr! - lb!).toBeGreaterThan(120)
    expect(rb! - rr!).toBeGreaterThan(120)
    expect(Math.max(lg!, rg!)).toBeLessThan(80)
  }, 300_000)
})
