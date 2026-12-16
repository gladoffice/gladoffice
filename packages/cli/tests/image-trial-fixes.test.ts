// SPDX-License-Identifier: Apache-2.0
// The picture path's trial findings (docs/spec/image-editor.md, AI → CLI and MCP): hidden
// colours, AVIF out, the guide's wording on the models and the text overlay's next step.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { designMoves } from '../src/formats/design-export'
import { findBrowser } from '../src/formats/diagrams'
import { cutoutModelDir } from '../src/resources'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const browser = !!findBrowser()
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

/** a 4 × 2 PNG: its left half red under alpha 0 (a removed background), its right half opaque green */
function cutout(dir: string): string {
  const p = new PNG({ width: 4, height: 2 })
  for (let i = 0; i < 8; i++) p.data.set(i % 4 < 2 ? [255, 0, 0, 0] : [0, 255, 0, 255], i * 4)
  const path = join(dir, 'cutout.png')
  writeFileSync(path, PNG.sync.write(p))
  return path
}

/** a 300 × 150 px PNG that says it is `dpi` dots an inch (a pHYs chunk before IDAT) */
function pngAt(dir: string, dpi: number): string {
  const p = new PNG({ width: 300, height: 150 })
  p.data.fill(128)
  const plain = PNG.sync.write(p)
  const data = Buffer.alloc(9)
  data.writeUInt32BE(Math.round(dpi / 0.0254), 0)
  data.writeUInt32BE(Math.round(dpi / 0.0254), 4)
  data[8] = 1
  const type = Buffer.from('pHYs', 'latin1')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([type, data])) >>> 0)
  const length = Buffer.alloc(4)
  length.writeUInt32BE(9)
  // after the 8-byte signature and the 25-byte IHDR chunk
  const path = join(dir, `at-${dpi}.png`)
  writeFileSync(
    path,
    Buffer.concat([plain.subarray(0, 33), length, type, data, crc, plain.subarray(33)]),
  )
  return path
}

const mediaBox = (path: string) =>
  /MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/
    .exec(readFileSync(path).toString('latin1'))!
    .slice(3, 5)
    .map((n) => Math.round(Number(n)))

describe('a picture to pdf', () => {
  it('a picture to pdf takes its page size from its own dpi, --dpi or --page-size', async () => {
    const dir = tempDir()
    const own = await cli(['convert', pngAt(dir, 300), '--to', 'pdf', '--out', 'own.pdf'], dir)
    expect(own.code, own.stdout + own.stderr).toBe(0)
    expect(mediaBox(join(dir, 'own.pdf'))).toEqual([72, 36])
    const set = await cli(
      ['convert', pngAt(dir, 300), '--to', 'pdf', '--dpi', '150', '--out', 'set.pdf'],
      dir,
    )
    expect(set.code, set.stdout + set.stderr).toBe(0)
    expect(mediaBox(join(dir, 'set.pdf'))).toEqual([144, 72])
    const a4 = await cli(
      ['convert', pngAt(dir, 300), '--to', 'pdf', '--page-size', 'a4', '--out', 'a4.pdf'],
      dir,
    )
    expect(a4.code, a4.stdout + a4.stderr).toBe(0)
    // a wide picture turns the page landscape, as the PDF editor's Images → PDF does
    expect(mediaBox(join(dir, 'a4.pdf'))).toEqual([842, 595])
  })
})

describe('a design to webp', () => {
  it('only a design that moves is an animated WebP', () => {
    const el = { id: 'a', type: 'text', x: 0, y: 0, width: 10, height: 10 }
    const doc = (elements: unknown[], extra: Record<string, unknown> = {}) =>
      ({ kind: 'design', pages: [{ id: 'p', elements }], ...extra }) as unknown as ArtboardDocument
    expect(designMoves(doc([el]))).toBe(false)
    expect(designMoves(doc([{ ...el, animation: { effect: 'fade' } }]))).toBe(true)
    expect(designMoves(doc([{ ...el, type: 'group', children: [{ ...el, type: 'media' }] }]))).toBe(
      true,
    )
    expect(designMoves(doc([el], { kind: 'video' }))).toBe(true)
  })
})

describe('image trial fixes', () => {
  it('image apply writes no colour under fully transparent pixels', async () => {
    const dir = tempDir()
    const path = cutout(dir)
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'flip', direction: 'vertical' }]))
    const r = await cli(['image', 'apply', path, '--ops', ops, '--out', 'out.png'], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const out = PNG.sync.read(readFileSync(join(dir, 'out.png')))
    expect([...out.data.subarray(0, 8)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0])
    expect([...out.data.subarray(8, 12)]).toEqual([0, 255, 0, 255])
    // a plain conversion too
    const tga = await cli(['convert', path, '--to', 'tga', '--out', 'out.tga'], dir)
    expect(tga.code, tga.stdout + tga.stderr).toBe(0)
    const { decodeTga } = await import('@gladoffice/image-editor/formats/tga')
    const back = decodeTga(new Uint8Array(readFileSync(join(dir, 'out.tga'))))
    expect([...back.data.subarray(0, 4)]).toEqual([0, 0, 0, 0])
  })

  it.skipIf(!browser)('a JPEG is written on white where the picture is transparent', async () => {
    const dir = tempDir()
    const r = await cli(['image', 'apply', cutout(dir), '--out', 'out.jpg'], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    // read back by the same browser codec, as a PNG Node can read
    const back = await cli(
      ['convert', join(dir, 'out.jpg'), '--to', 'png', '--out', 'back.png'],
      dir,
    )
    expect(back.code, back.stdout + back.stderr).toBe(0)
    const out = PNG.sync.read(readFileSync(join(dir, 'back.png')))
    // the transparent red half, never black or red; JPEG blurs the edge, so its outer column only
    for (const y of [0, 1]) {
      const i = y * 4 * 4
      for (const c of out.data.subarray(i, i + 3)) expect(c).toBeGreaterThan(235)
      const j = (y * 4 + 3) * 4
      expect(out.data[j + 1]).toBeGreaterThan(200)
      expect(out.data[j]).toBeLessThan(60)
    }
  })

  it('image apply and convert write AVIF with the app encoder', async () => {
    const dir = tempDir()
    const path = cutout(dir)
    const applied = await cli(['image', 'apply', path, '--out', 'a.avif', '--quality', '60'], dir)
    expect(applied.code, applied.stdout + applied.stderr).toBe(0)
    expect(JSON.parse(applied.stdout).detail.saved).toEqual({ format: 'AVIF', quality: 60 })
    const converted = await cli(['convert', path, '--to', 'avif', '--out', 'b.avif'], dir)
    expect(converted.code, converted.stdout + converted.stderr).toBe(0)
    for (const name of ['a.avif', 'b.avif'])
      expect(readFileSync(join(dir, name)).toString('latin1', 4, 12)).toBe('ftypavif')
  }, 60_000)

  it.runIf(cutoutModelDir() !== null)(
    'guide image says the cut-out model runs on this machine',
    async () => {
      const dir = tempDir()
      const r = await run(['guide', 'image', 'picture'], { cwd: dir, env })
      expect(r.code, r.stderr).toBe(0)
      for (const op of ['removeBackground', 'blurBackground']) {
        const block = new RegExp(`^ {2}${op} .*\\n(?: {4}.*\\n)*`, 'm').exec(r.stdout)?.[0] ?? ''
        expect(block, op).not.toMatch(/runs in the GladOffice app/)
        expect(block, op).toMatch(/runs here, on this machine/)
      }
    },
  )
})
