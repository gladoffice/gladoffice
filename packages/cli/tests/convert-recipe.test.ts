// SPDX-License-Identifier: Apache-2.0
// `gladoffice convert --recipe` (docs/spec/conversions.md, 10.9).
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { decryptDocx } from '@gladoffice/docs-core/docx-crypto'
import { parseDocx } from '@gladoffice/docx-engine'
import { readGladImage, unpackGladImage } from '@gladoffice/image-editor/formats/gladimage'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { findBrowser } from '../src/formats/diagrams'
import { run, tempDir } from './helpers'

const FIXTURES = resolve(__dirname, '../../../e2e/fixtures/conversion-matrix')
const REPO = resolve(__dirname, '../../..')
const ENCRYPTED = join(REPO, 'packages/docs-core/tests/fixtures/encrypted/agile.docx')
// the fixture's password, set before the product became GladOffice
const PASSWORD = 'GladOffice pässwörd 1'
const SCAN = resolve(__dirname, 'fixtures/ocr/scan.pdf')

function png(width: number, height: number, [r, g, b] = [255, 255, 255]): Buffer {
  const picture = new PNG({ width, height })
  for (let i = 0; i < picture.data.length; i += 4) picture.data.set([r!, g!, b!, 255], i)
  return PNG.sync.write(picture)
}
const LOGO = bytesToDataUrl(png(40, 20, [200, 0, 0]), 'image/png')

function recipe(dir: string, ...steps: [step: string, options?: object][]): string {
  const path = join(dir, 'my.recipe.json')
  const list = steps.map(([step, options = {}]) => ({ step, options }))
  writeFileSync(path, JSON.stringify({ version: 1, name: 'My recipe', steps: list }))
  return path
}
async function convert(dir: string, files: string[], path: string) {
  const r = await run(['convert', ...files, '--recipe', path, '--out', 'out', '--json'], {
    cwd: dir,
  })
  return { ...r, detail: r.json().detail }
}
/** the pixels that are not white */
function inked(bytes: Uint8Array): { count: number; width: number; height: number } {
  const { data, width, height } = PNG.sync.read(Buffer.from(bytes))
  let count = 0
  for (let i = 0; i < data.length; i += 4) if (data[i + 1]! < 250) count++
  return { count, width, height }
}

describe('convert --recipe', () => {
  it('two steps run on ten files', async () => {
    const dir = tempDir()
    for (let i = 0; i < 10; i++) writeFileSync(join(dir, `p${i}.png`), png(200 + i, 100))
    const path = recipe(
      dir,
      ['image-resize', { mode: 'percent', percent: 50 }],
      ['image-watermark', { mark: 'text', text: '© Draft', position: 'center', opacity: 100 }],
    )
    const r = await convert(dir, ['*.png'], path)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(r.detail.converted).toHaveLength(10)
    expect(readdirSync(join(dir, 'out'))).toHaveLength(10)
    const made = inked(readFileSync(join(dir, 'out/p4.png')))
    expect(made).toMatchObject({ width: 102, height: 50 })
    expect(made.count).toBeGreaterThan(20)
    // the input is as it was
    expect(inked(readFileSync(join(dir, 'p4.png')))).toEqual({ count: 0, width: 204, height: 100 })
  }, 60_000)

  it('the watermark is a layer in .gladimage and burnt in for PNG', async () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'a.png'), png(300, 200))
    const text = { mark: 'text', text: 'DRAFT', angle: 30, position: 'top-left' }
    const layered = recipe(dir, ['image-watermark', text], ['export', { to: 'gladimage' }])
    const first = await convert(dir, ['a.png'], layered)
    expect(first.code, first.stdout + first.stderr).toBe(0)
    const read = (name: string) =>
      readGladImage(unpackGladImage(new Uint8Array(readFileSync(join(dir, 'out', name)))))
    const { layers } = read('a.gladimage')
    expect(layers).toHaveLength(2)
    expect(layers[1]).toMatchObject({ opacity: 0.5, text: { spec: { value: 'DRAFT' } } })

    const tiles = { mark: 'logo', logo: LOGO, position: 'tile', size: 20, angle: 45 }
    writeFileSync(join(dir, 'b.png'), png(300, 200))
    const tiled = recipe(dir, ['image-watermark', tiles], ['export', { to: 'gladimage' }])
    expect((await convert(dir, ['b.png'], tiled)).code).toBe(0)
    expect(read('b.gladimage').layers).toHaveLength(2)

    writeFileSync(join(dir, 'c.png'), png(300, 200))
    expect((await convert(dir, ['c.png'], recipe(dir, ['image-watermark', tiles]))).code).toBe(0)
    expect(inked(readFileSync(join(dir, 'out/c.png'))).count).toBeGreaterThan(2000)
  }, 60_000)

  it('metadata is cut without writing the picture anew', async () => {
    const dir = tempDir()
    const plain = readFileSync(join(FIXTURES, 'viewers/photo.jpg'))
    const comment = Buffer.concat([Buffer.from([0xff, 0xfe, 0, 8]), Buffer.from('SECRET')])
    const photo = Buffer.concat([plain.subarray(0, 2), comment, plain.subarray(2)])
    writeFileSync(join(dir, 'a.jpg'), photo)
    const r = await convert(dir, ['a.jpg'], recipe(dir, ['image-clean']))
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(readFileSync(join(dir, 'out/a.jpg')).equals(plain)).toBe(true)
  }, 60_000)

  it.skipIf(!findBrowser())(
    'a JPEG is compressed and its export goes to PDF',
    async () => {
      const dir = tempDir()
      copyFileSync(join(FIXTURES, 'viewers/photo.jpg'), join(dir, 'a.jpg'))
      const small = await convert(dir, ['a.jpg'], recipe(dir, ['image-compress', { quality: 20 }]))
      expect(small.code, small.stdout + small.stderr).toBe(0)
      const size = readFileSync(join(dir, 'out/a.jpg')).length
      // a file compressing would make larger stays as it is
      expect(size).toBeLessThanOrEqual(readFileSync(join(dir, 'a.jpg')).length)
      const steps = recipe(dir, ['image-compress', { quality: 20 }], ['export', { to: 'pdf' }])
      const pdf = await convert(dir, ['a.jpg'], steps)
      expect(pdf.code, pdf.stdout + pdf.stderr).toBe(0)
      expect(readFileSync(join(dir, 'out/a.pdf')).subarray(0, 5).toString()).toBe('%PDF-')
    },
    120_000,
  )

  it('a scan is read, marked, cleaned and exported as text', async () => {
    const dir = tempDir()
    copyFileSync(SCAN, join(dir, 'scan.pdf'))
    const mark: [string, object] = ['pdf-watermark', { text: 'CONFIDENTIAL', angle: 0 }]
    const pdf = await convert(dir, ['scan.pdf'], recipe(dir, ['pdf-ocr'], mark, ['pdf-clean']))
    expect(pdf.code, pdf.stdout + pdf.stderr).toBe(0)
    const read = (await run(['pdf', 'read', join(dir, 'out/scan.pdf'), '--json'])).json()
    const [page] = read.detail.pages_read
    expect(page.text.toLowerCase()).toContain('invoice')
    expect(page.text).toContain('CONFIDENTIAL')

    const text = recipe(dir, ['pdf-ocr'], mark, ['export', { to: 'txt' }])
    expect((await convert(dir, ['scan.pdf'], text)).code).toBe(0)
    expect(readFileSync(join(dir, 'out/scan.txt'), 'utf8').toLowerCase()).toContain('invoice')
  }, 180_000)

  it('a logo is put on every page of a PDF', async () => {
    const dir = tempDir()
    copyFileSync(SCAN, join(dir, 'scan.pdf'))
    const logo = { mark: 'logo', logo: LOGO, position: 'top-right', angle: 0 }
    const r = await convert(dir, ['scan.pdf'], recipe(dir, ['pdf-watermark', logo]))
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const pictures = async (path: string) => {
      const read = await run(['pdf', 'read', path, '--with', 'images', '--json'])
      return JSON.stringify(read.json().detail).match(/"width"/g)?.length ?? 0
    }
    expect(await pictures(join(dir, 'out/scan.pdf'))).toBeGreaterThan(
      await pictures(join(dir, 'scan.pdf')),
    )
  }, 60_000)

  it('Office files are cleaned, replaced in and marked, and keep their type and password', async () => {
    const dir = tempDir()
    for (const name of ['word.docx', 'locked.docx']) copyFileSync(ENCRYPTED, join(dir, name))
    copyFileSync(join(REPO, 'fixtures/sheets/19-charts-column-bar.xlsx'), join(dir, 'a.xlsx'))
    const steps = recipe(
      dir,
      ['office-clean'],
      ['office-replace', { find: 'e', replace: 'E' }],
      ['word-watermark', { text: 'DRAFT' }],
    )
    const args = ['convert', 'word.docx', 'a.xlsx', '--recipe', steps, '--out', 'out', '--json']
    const r = await run([...args, '--password', PASSWORD], { cwd: dir })
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(r.json().detail.skipped).toMatchObject([{ message: 'the recipe takes Word files' }])
    const made = new Uint8Array(readFileSync(join(dir, 'out/word.docx')))
    const { plain } = await decryptDocx(made, PASSWORD)
    expect((await parseDocx(plain)).watermarkText).toBe('DRAFT')

    const clean = await convert(dir, ['a.xlsx'], recipe(dir, ['office-clean']))
    expect(clean.code, clean.stdout + clean.stderr).toBe(0)
    expect(readdirSync(join(dir, 'out')).sort()).toEqual(['a.xlsx', 'word.docx'])
    const locked = await convert(dir, ['locked.docx'], recipe(dir, ['office-clean']))
    expect(locked.stdout + locked.stderr).toContain('the .docx is encrypted')
    expect(existsSync(join(dir, 'out/locked.docx'))).toBe(false)
  }, 60_000)

  it('--force writes over neither the recipe nor an input behind a link', async () => {
    const dir = tempDir()
    const path = recipe(dir, ['export', { to: 'json' }])
    const before = readFileSync(path)
    writeFileSync(join(dir, 'my.recipe.csv'), 'a,b\n1,2\n')
    const args = ['convert', 'my.recipe.csv', '--recipe', path, '--out', '.', '--force']
    expect((await run(args, { cwd: dir })).code).toBe(0)
    expect(readFileSync(path).equals(before)).toBe(true)
    expect(existsSync(join(dir, 'my.recipe-2.json'))).toBe(true)

    const photo = png(40, 40)
    writeFileSync(join(dir, 'a.png'), photo)
    mkdirSync(join(dir, 'out'))
    linkSync(join(dir, 'a.png'), join(dir, 'out/a.png'))
    const half = recipe(dir, ['image-resize', { mode: 'percent', percent: 50 }])
    const linked = ['convert', 'a.png', '--recipe', half, '--out', 'out', '--force']
    expect((await run(linked, { cwd: dir })).code).toBe(0)
    expect(readFileSync(join(dir, 'a.png')).equals(photo)).toBe(true)
  }, 60_000)

  it('a recipe of an export alone takes any file', async () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'a.md'), '# Title\n')
    const r = await convert(dir, ['a.md'], recipe(dir, ['export', { to: 'html' }]))
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(readFileSync(join(dir, 'out/a.html'), 'utf8')).toContain('Title')
  })

  it('a file that does not fit is skipped with its reason', async () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'a.png'), png(50, 50))
    writeFileSync(join(dir, 'notes.txt'), 'text')
    writeFileSync(join(dir, 'broken.png'), 'not a picture')
    copyFileSync(join(FIXTURES, 'viewers/anim.gif'), join(dir, 'anim.gif'))
    const path = recipe(dir, ['image-resize', { mode: 'percent', percent: 50 }])
    const r = await convert(dir, ['a.png', 'notes.txt', 'broken.png', 'anim.gif'], path)
    expect(r.code).toBe(0)
    expect(r.json().status).toBe('partial')
    expect(readdirSync(join(dir, 'out'))).toEqual(['a.png'])
    const why = Object.fromEntries(
      r.detail.skipped.map((s: { input: string; message: string }) => [
        s.input.split(/[\\/]/).pop(),
        s.message,
      ]),
    )
    expect(why['notes.txt']).toBe('the recipe takes pictures')
    expect(why['broken.png']).toBeTruthy()
    expect(why['anim.gif']).toContain('one frame')

    const quality = await convert(dir, ['a.png'], recipe(dir, ['image-compress']))
    expect(quality.code).not.toBe(0)
    expect(quality.detail.skipped[0].message).toContain('no quality')
  })

  it('a recipe without files prints its steps, and a wrong one says what is wrong', async () => {
    const dir = tempDir()
    const logo: [string, object] = ['image-watermark', { mark: 'logo', logo: LOGO }]
    const r = await run(['convert', '--recipe', recipe(dir, logo, ['export', { to: 'webp' }])])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(r.stdout).toContain('My recipe: 2 step(s) for pictures')
    expect(r.stdout).toContain('1. image-watermark mark=logo logo=(picture)')
    expect(r.stdout).toContain('2. export to=webp')

    const fault = async (path: string, ...more: string[]) => {
      const refused = await run(['convert', '--recipe', path, ...more, '--json'], { cwd: dir })
      expect(refused.code).not.toBe(0)
      return refused.stdout + refused.stderr
    }
    expect(await fault(recipe(dir, ['pdf-shred']))).toContain('unknown step')
    expect(await fault(recipe(dir, ['image-watermark']))).toContain('step 1 needs its text')
    const later = join(dir, 'later.json')
    writeFileSync(later, '{"version":9,"name":"x","steps":[]}')
    expect(await fault(later)).toContain('newer GladOffice')
    expect(await fault(recipe(dir, ['pdf-clean']), '--to', 'pdf')).toContain('part of the recipe')
    expect(existsSync(join(dir, 'out'))).toBe(false)
  })
})
