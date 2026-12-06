// SPDX-License-Identifier: Apache-2.0
// A picture's Info on the command line (docs/spec/document-info.md, Agents; image-editor.md,
// Formats › Info): image apply's setDocumentInfo, the PNG's iTXt chunks and image read.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { pngChunk } from '@gladoffice/platform/png'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

describe('image Info', () => {
  it('image apply sets the Info and a PNG keeps it through image read', async () => {
    const dir = tempDir()
    const file = join(dir, 'harbour.png')
    const p = new PNG({ width: 8, height: 6 })
    p.data.fill(200)
    writeFileSync(file, PNG.sync.write(p))
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        {
          op: 'setDocumentInfo',
          title: 'Harbour',
          authors: [{ name: 'Ada' }, { name: 'Bo' }],
          license: 'CC0-1.0',
          source: 'https://example.org/h',
        },
      ]),
    )
    const r = await cli(['image', 'apply', file, '--ops', ops], dir)
    expect(r.code, r.stdout).toBe(0)
    const bytes = readFileSync(file)
    expect(bytes.includes(Buffer.from('iTXtTitle\0'))).toBe(true)
    expect(bytes.includes(Buffer.from('Author\0\0\0\0\0Ada; Bo'))).toBe(true)
    const read = await cli(['image', 'read', file], dir)
    expect(read.code, read.stdout).toBe(0)
    expect(read.json().detail.info).toEqual({
      title: 'Harbour',
      authors: [{ name: 'Ada' }, { name: 'Bo' }],
      license: 'CC0-1.0',
      source: 'https://example.org/h',
    })
    expect(read.json().detail.text).toContain('Info: {"title":"Harbour"')
    // a field a PNG cannot hold is refused and the file is left alone
    writeFileSync(ops, JSON.stringify([{ op: 'setDocumentInfo', keywords: ['sea'] }]))
    const bad = await cli(['image', 'apply', file, '--ops', ops], dir)
    expect(bad.code).not.toBe(0)
    expect(bad.stdout).toContain('a PNG cannot hold it')
    expect(readFileSync(file).equals(bytes)).toBe(true)
  })

  it('an Info-only batch keeps a PNG’s other chunks, and a format without Info is refused', async () => {
    const dir = tempDir()
    const file = join(dir, 'anim.png')
    const p = new PNG({ width: 4, height: 4 })
    p.data.fill(90)
    const png = new Uint8Array(PNG.sync.write(p))
    // an acTL chunk after IHDR (8 + 25 bytes): an animated PNG the flat re-encode would lose
    const actl = Buffer.from(pngChunk('acTL', [0, 0, 0, 1, 0, 0, 0, 0]))
    writeFileSync(file, Buffer.concat([png.subarray(0, 33), actl, png.subarray(33)]))
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'setDocumentInfo', title: 'Loop' }]))
    const r = await cli(['image', 'apply', file, '--ops', ops], dir)
    expect(r.code, r.stdout).toBe(0)
    const bytes = readFileSync(file)
    expect(bytes.includes(actl)).toBe(true)
    expect(bytes.includes(Buffer.from('iTXtTitle\0'))).toBe(true)
    // a JPEG holds no Info here: refused before anything is written
    const jpeg = join(dir, 'out.jpg')
    const bad = await cli(['image', 'apply', file, '--ops', ops, '--out', jpeg], dir)
    expect(bad.code).not.toBe(0)
    expect(bad.stdout).toContain('setDocumentInfo')
    expect(existsSync(jpeg)).toBe(false)
  })

  it('a plain conversion encodes the output’s format, and a rejected pixel op leaves an Info-only rewrite', async () => {
    const dir = tempDir()
    const file = join(dir, 'anim.png')
    const p = new PNG({ width: 4, height: 4 })
    p.data.fill(90)
    const png = new Uint8Array(PNG.sync.write(p))
    const actl = Buffer.from(pngChunk('acTL', [0, 0, 0, 1, 0, 0, 0, 0]))
    writeFileSync(file, Buffer.concat([png.subarray(0, 33), actl, png.subarray(33)]))
    // no ops: the picture converted, with the JPEG signature under .jpg
    const jpeg = join(dir, 'out.jpg')
    const conv = await cli(['image', 'apply', file, '--out', jpeg], dir)
    expect(conv.code, conv.stdout).toBe(0)
    expect([...readFileSync(jpeg).subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])
    // best effort: the flip is rejected, only the Info applies, so the frames stay
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'setDocumentInfo', title: 'Loop' },
        { op: 'flip', direction: 'sideways' },
      ]),
    )
    const out = join(dir, 'kept.png')
    const r = await cli(
      ['image', 'apply', file, '--ops', ops, '--out', out, '--mode', 'best-effort'],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    const bytes = readFileSync(out)
    expect(bytes.includes(actl)).toBe(true)
    expect(bytes.includes(Buffer.from('iTXtTitle\0'))).toBe(true)
  })

  it('convert passes the source bytes to the PNG encoder, so a PNG’s text is kept', async () => {
    // review r8: `convert scan.jpg --to png` of a PNG named .jpg dropped tEXt Software
    const dir = tempDir()
    const p = new PNG({ width: 4, height: 4 })
    p.data.fill(90)
    const png = new Uint8Array(PNG.sync.write(p))
    const software = Buffer.from(pngChunk('tEXt', new TextEncoder().encode('Software\0Recorder')))
    const file = join(dir, 'scan.jpg')
    writeFileSync(file, Buffer.concat([png.subarray(0, 33), software, png.subarray(33)]))
    const out = join(dir, 'scan.png')
    const r = await cli(['convert', file, '--to', 'png', '--out', out], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(readFileSync(out).includes(software)).toBe(true)
  })
})
