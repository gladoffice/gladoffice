// SPDX-License-Identifier: Apache-2.0
// The models on the command line (docs/spec/image-editor.md, AI → CLI and MCP;
// docs/spec/pdf-agent.md, Command line and MCP): image apply's and design apply's
// removeBackground run the cut-out model in this process, and image apply's smartDenoise the
// denoise model when it is installed; Recognize text and the PDF editor's OCR and image cut-out
// are refused with where they run instead, the live connection.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { cutoutModelDir, denoiseModelDir } from '../src/resources'
import { readGladFile, run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })
const APP_RUNTIME = "needs the app's browser runtime; offered through the live connection"

/** a 96 × 64 PNG: a red disc on a light grey ground */
function disc(dir: string): string {
  const p = new PNG({ width: 96, height: 64 })
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 96; x++)
      p.data.set(
        (x - 48) ** 2 + (y - 32) ** 2 < 18 ** 2 ? [200, 30, 40, 255] : [235, 235, 235, 255],
        (y * 96 + x) * 4,
      )
  const path = join(dir, 'disc.png')
  writeFileSync(path, PNG.sync.write(p))
  return path
}

const alpha = (path: string, x: number, y: number) => {
  const p = PNG.sync.read(readFileSync(path))
  return p.data[(y * p.width + x) * 4 + 3]
}

const opsFile = (dir: string, ops: unknown[]) => {
  const path = join(dir, 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return path
}

describe('models on the command line', () => {
  it.skipIf(!cutoutModelDir())(
    'image apply removes the background with the cut-out model',
    async () => {
      const dir = tempDir()
      const path = disc(dir)
      const out = join(dir, 'cut.png')
      const ops = opsFile(dir, [{ op: 'removeBackground' }])
      const r = await cli(['image', 'apply', path, '--ops', ops, '--out', out], dir)
      expect(r.code, r.stdout + r.stderr).toBe(0)
      expect(JSON.parse(r.stdout).detail.records[0]).toMatch(
        /^background removed from #0: \d+% of it transparent$/,
      )
      expect(alpha(out, 2, 2)).toBe(0)
      expect(alpha(out, 48, 32)).toBe(255)
      // selectSubject selects the disc, not its ground: a fill paints only the subject
      const filled = join(dir, 'filled.png')
      const fill = opsFile(dir, [{ op: 'selectSubject' }, { op: 'fill', color: '#00ff00' }])
      const s = await cli(['image', 'apply', path, '--ops', fill, '--out', filled], dir)
      expect(s.code, s.stdout + s.stderr).toBe(0)
      const p = PNG.sync.read(readFileSync(filled))
      const rgb = (x: number, y: number) => [
        ...p.data.subarray((y * 96 + x) * 4, (y * 96 + x) * 4 + 3),
      ]
      expect(rgb(48, 32)).toEqual([0, 255, 0])
      expect(rgb(2, 2)).toEqual([235, 235, 235])
    },
    120_000,
  )

  it.skipIf(!cutoutModelDir())(
    "design apply removes a picture's background with the cut-out model",
    async () => {
      const dir = tempDir()
      const src = `data:image/png;base64,${readFileSync(disc(dir)).toString('base64')}`
      const file = join(dir, 'd.glad')
      const made = await cli(['design', 'create', '--blank', '400x300', '--out', file], dir)
      expect(made.code, made.stdout).toBe(0)
      const add = opsFile(dir, [
        { op: 'addElement', page: 0, element: { type: 'image', id: 'pic', src } },
      ])
      expect((await cli(['design', 'apply', file, '--ops', add], dir)).code).toBe(0)
      const cut = opsFile(dir, [{ op: 'removeBackground', id: 'pic' }])
      const r = await cli(['design', 'apply', file, '--ops', cut], dir)
      expect(r.code, r.stdout + r.stderr).toBe(0)
      const pic = (await readGladFile(file)).pages[0].elements.find(
        (el: { id: string }) => el.id === 'pic',
      )
      const png = join(dir, 'cut.png')
      writeFileSync(png, Buffer.from(pic.src.replace(/^data:image\/png;base64,/, ''), 'base64'))
      expect(alpha(png, 2, 2)).toBe(0)
      expect(alpha(png, 48, 32)).toBe(255)
    },
    120_000,
  )

  it.skipIf(!cutoutModelDir())(
    "design apply removes an SVG picture's background, drawn first as the app draws it",
    async () => {
      const dir = tempDir()
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="9600" height="6400" viewBox="0 0 96 64"><rect width="96" height="64" fill="#ebebeb"/><circle cx="48" cy="32" r="18" fill="#c81e28"/></svg>'
      const file = join(dir, 'd.glad')
      expect((await cli(['design', 'create', '--blank', '400x300', '--out', file], dir)).code).toBe(
        0,
      )
      const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
      const add = opsFile(dir, [
        { op: 'addElement', page: 0, element: { type: 'image', id: 'pic', src } },
      ])
      expect((await cli(['design', 'apply', file, '--ops', add], dir)).code).toBe(0)
      const cut = opsFile(dir, [{ op: 'removeBackground', id: 'pic' }])
      const r = await cli(['design', 'apply', file, '--ops', cut], dir)
      expect(r.code, r.stdout + r.stderr).toBe(0)
      const pic = (await readGladFile(file)).pages[0].elements.find(
        (el: { id: string }) => el.id === 'pic',
      )
      const png = join(dir, 'cut.png')
      writeFileSync(png, Buffer.from(pic.src.replace(/^data:image\/png;base64,/, ''), 'base64'))
      // drawn at the editor's largest side (4096 px), as the app draws a large SVG
      expect(PNG.sync.read(readFileSync(png)).width).toBe(4096)
      expect(alpha(png, 40, 40)).toBe(0)
      expect(alpha(png, 2048, 1365)).toBe(255)
    },
    120_000,
  )

  it('image apply refuses recognizeText and names the live connection', async () => {
    const dir = tempDir()
    const path = disc(dir)
    const before = readFileSync(path)
    const r = await cli(
      ['image', 'apply', path, '--ops', opsFile(dir, [{ op: 'recognizeText' }])],
      dir,
    )
    expect(r.code).toBe(4)
    expect(JSON.parse(r.stdout || r.stderr).detail.failures[0]).toMatchObject({
      op: 'recognizeText',
      code: 'unavailable',
      message: `recognizeText: ${APP_RUNTIME}`,
      run_in: 'live_tab_execute',
    })
    expect(readFileSync(path).equals(before)).toBe(true)
  })

  it('the command line runs smartDenoise with the installed model and refuses it without', async () => {
    const dir = tempDir()
    // a mid grey with a fixed pseudo-random noise of about σ 25
    const p = new PNG({ width: 48, height: 32 })
    let seed = 3
    for (let i = 0; i < p.data.length; i += 4) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      const v = 128 + Math.round(((seed / 0x7fffffff) * 2 - 1) * 43)
      p.data.set([v, v, v, 255], i)
    }
    const path = join(dir, 'noisy.png')
    writeFileSync(path, PNG.sync.write(p))
    const out = join(dir, 'clean.png')
    const ops = opsFile(dir, [{ op: 'smartDenoise' }])
    const r = await cli(['image', 'apply', path, '--ops', ops, '--out', out], dir)
    if (!denoiseModelDir()) {
      // the denoise pack is not here (it is not in git): refused with where it runs
      expect(r.code).toBe(4)
      expect(JSON.parse(r.stdout || r.stderr).detail.failures[0]).toMatchObject({
        op: 'smartDenoise',
        code: 'unavailable',
        run_in: 'live_tab_execute',
      })
      return
    }
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(JSON.parse(r.stdout).detail.records[0]).toBe('#0 denoised')
    const spread = (file: string) => {
      const d = PNG.sync.read(readFileSync(file)).data
      let sum = 0
      for (let i = 0; i < d.length; i += 4) sum += (d[i]! - 128) ** 2
      return Math.sqrt(sum / (d.length / 4))
    }
    // about 25 levels of noise before, about 9 after (2026-12-10)
    expect(spread(out)).toBeLessThan(spread(path) / 2)
  }, 300_000)

  it('pdf apply refuses pdf_ocr and pdf_image_cutout and names the live connection', async () => {
    const dir = tempDir()
    const doc = await PDFDocument.create()
    doc.addPage([200, 200])
    const path = join(dir, 'scan.pdf')
    writeFileSync(path, await doc.save())
    for (const [op, reason] of [
      ['pdf_ocr', APP_RUNTIME],
      [
        'pdf_image_cutout',
        "needs the editor's page-image session (P4); offered through the live connection",
      ],
    ]) {
      const r = await cli(['pdf', 'apply', path, '--ops', opsFile(dir, [{ op }])], dir)
      expect(r.code).toBe(4)
      expect(JSON.parse(r.stdout || r.stderr).detail.failures[0]).toMatchObject({
        op,
        code: 'unavailable',
        message: `${op}: ${reason}`,
        run_in: 'live_tab_execute',
      })
    }
  })
})
