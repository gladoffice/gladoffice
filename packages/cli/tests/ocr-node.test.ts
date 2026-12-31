// SPDX-License-Identifier: Apache-2.0
// OCR without the app (docs/spec/pdf-agent.md, OCR without the app): the real recognizer on
// small fixtures, the language data from the checkout, and the download with a stub fetch.
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { TESSDATA_FOLDER, TESSDATA_SHA256 } from '@gladoffice/ocr/tessdata'
import { describe, expect, it } from 'vitest'
import { tessdataDir } from '../src/formats/ocr-node'
import { CliError } from '../src/result'
import { run, tempDir, writeMinimalPdf } from './helpers'

const FIXTURES = resolve(__dirname, 'fixtures/ocr')
const SHIPPED = resolve(__dirname, '../../../apps/pdf/assets/tessdata')
const FONTS = resolve(__dirname, '../../fonts/hosted')
const words = (text: string) => text.toLowerCase().split(/\W+/).filter(Boolean)

describe('OCR without the app', () => {
  it('pdf apply pdf_ocr makes a scanned PDF searchable without the app', async () => {
    const dir = tempDir()
    const out = join(dir, 'searchable.pdf')
    writeFileSync(join(dir, 'ops.json'), JSON.stringify([{ op: 'pdf_ocr' }]))
    const r = await run(
      [
        'pdf',
        'apply',
        join(FIXTURES, 'scan.pdf'),
        '--ops',
        join(dir, 'ops.json'),
        '--out',
        out,
        '--json',
      ],
      { cwd: dir },
    )
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const read = (await run(['pdf', 'read', out, '--json'])).json()
    expect(words(read.detail.pages_read[0].text)).toEqual(
      expect.arrayContaining(['invoice', '4071', 'paid', 'full', 'thank']),
    )
    const found = (await run(['pdf', 'read', out, '--find', 'Invoice', '--json'])).json()
    expect(found.detail.matches.length).toBeGreaterThan(0)
  }, 180_000)

  it('convert reads a scanned PDF to text and Word through OCR', async () => {
    const dir = tempDir()
    const txt = await run([
      'convert',
      join(FIXTURES, 'scan.pdf'),
      '--to',
      'txt',
      '--out',
      join(dir, 'scan.txt'),
      '--json',
    ])
    expect(txt.code, txt.stdout + txt.stderr).toBe(0)
    expect(txt.json().warnings ?? []).toEqual([])
    expect(words(readFileSync(join(dir, 'scan.txt'), 'utf8'))).toEqual(
      expect.arrayContaining(['invoice', '4071', 'paid']),
    )
    const docx = join(dir, 'scan.docx')
    const word = await run([
      'convert',
      join(FIXTURES, 'scan.pdf'),
      '--to',
      'docx',
      '--out',
      docx,
      '--ocr-lang',
      'eng+deu',
    ])
    expect(word.code, word.stdout + word.stderr).toBe(0)
    const read = await run(['docs', 'read', docx, '--json'])
    expect(words(JSON.stringify(read.json().detail))).toEqual(
      expect.arrayContaining(['invoice', '4071']),
    )
  }, 300_000)

  it('image read --ocr gives the words of a JPEG with their boxes', async () => {
    const r = await run(['image', 'read', join(FIXTURES, 'words.jpg'), '--ocr', '--json'])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const { detail } = r.json()
    expect(words(detail.text)).toEqual(['harbour', 'lights', 'glow', 'at', 'dusk'])
    const harbour = detail.words.find((w: { text: string }) => w.text === 'Harbour')
    // drawn at x 40, baseline 110, 56 px type, in a 900 × 260 picture
    expect(harbour.x0).toBeGreaterThan(30)
    expect(harbour.x0).toBeLessThan(55)
    expect(harbour.y1).toBeGreaterThan(100)
    expect(harbour.y1).toBeLessThan(130)
    expect(harbour).toMatchObject({ line: 0, confidence: expect.any(Number) })
  }, 120_000)

  it('image apply recognizeText reads a picture here and leaves its file as it is', async () => {
    const dir = tempDir()
    const path = join(dir, 'scan.png')
    copyFileSync(resolve(__dirname, '../../pdf2docx/ocr-helper/fixtures/smoke-en.png'), path)
    const before = readFileSync(path)
    const apply = (ops: unknown[], ...rest: string[]) => {
      writeFileSync(join(dir, 'ops.json'), JSON.stringify(ops))
      return run(['image', 'apply', path, '--ops', join(dir, 'ops.json'), ...rest, '--json'])
    }
    const r = await apply([{ op: 'recognizeText' }])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const record = String(r.json().detail.records[0])
    expect(record).toMatch(/QUICK BROWN FOX/i)
    const lines = JSON.parse(record.slice(record.indexOf('; lines: ') + 9))
    expect(lines.length).toBeGreaterThan(0)
    for (const { box } of lines) {
      expect(box[2]).toBeGreaterThan(box[0])
      expect(box[3]).toBeGreaterThan(box[1])
    }
    expect(readFileSync(path).equals(before)).toBe(true)
    // the lines as text layers, a line each, in a file that keeps them
    const out = join(dir, 'layers.psd')
    const added = await apply([{ op: 'recognizeText', addLayers: true }], '--out', out)
    expect(added.code, added.stdout + added.stderr).toBe(0)
    expect(added.json().detail.layers).toBe(1 + lines.length)
  }, 300_000)

  // the descriptor file comes with the fonts' next asset pack
  it.skipIf(!existsSync(join(FONTS, 'font-shapes')))(
    'recognizeText replace puts text layers in the fonts found over the repaired ground',
    async () => {
      const dir = tempDir()
      const out = join(dir, 'real.gladimage')
      const path = join(dir, 'scan.png')
      copyFileSync(resolve(__dirname, '../../pdf2docx/ocr-helper/fixtures/smoke-en.png'), path)
      writeFileSync(
        join(dir, 'ops.json'),
        JSON.stringify([{ op: 'recognizeText', language: 'eng', replace: true }]),
      )
      const r = await run([
        'image',
        'apply',
        path,
        '--ops',
        join(dir, 'ops.json'),
        '--out',
        out,
        '--json',
      ])
      expect(r.code, r.stdout + r.stderr).toBe(0)
      const { detail } = r.json()
      const [, replaced, lines] = /; replaced (\d+) of (\d+) line/.exec(detail.records[0])!
      expect(replaced).toBe(lines)
      expect(detail.records[0]).toMatch(/"fonts":\["[^"]+ \d00/)
      // the picture, the repaired ground and a layer a line
      expect(detail.layers).toBe(2 + Number(lines))
    },
    300_000,
  )

  it('recognizeText without its language data is refused alone, with what to do', async () => {
    const dir = tempDir()
    const path = join(dir, 'scan.png')
    copyFileSync(resolve(__dirname, '../../pdf2docx/ocr-helper/fixtures/smoke-en.png'), path)
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'fill', color: '#00ff00' }, { op: 'recognizeText' }]))
    const before = readFileSync(path)
    const env = noLanguageData()
    const strict = await run(['image', 'apply', path, '--ops', ops, '--json'], { env })
    expect(strict.json()).toMatchObject({
      code: 'unavailable',
      suggestion: expect.stringContaining('GLADOFFICE_TESSDATA_DIR'),
    })
    expect(readFileSync(path).equals(before)).toBe(true)
    // a picture's batch stops at the refused op: the ones before it are applied
    const best = await run(
      ['image', 'apply', path, '--ops', ops, '--mode', 'best-effort', '--json'],
      { env },
    )
    expect(best.code, best.stdout + best.stderr).toBe(0)
    expect(best.json().detail).toMatchObject({
      batch: { total: 2, applied: 1, failed: 1 },
      failures: [{ index: 1, op: 'recognizeText', code: 'unavailable' }],
    })
  })

  const served = (body: (lang: string) => Uint8Array) => {
    const asked: string[] = []
    const fetch = (async (url: string, init?: RequestInit) => {
      // a redirect is refused, never followed to another host
      expect(init?.redirect).toBe('error')
      asked.push(url)
      const lang = /\/([a-z_]+)\.traineddata\.gz$/.exec(url)![1]!
      return new Response(body(lang) as Uint8Array<ArrayBuffer>)
    }) as typeof globalThis.fetch
    return { asked, fetch }
  }

  it('language data is downloaded from our own site, checked and cached', async () => {
    const cache = tempDir()
    const env = { GLADOFFICE_CACHE_DIR: cache }
    const site = served((lang) => readFileSync(join(SHIPPED, `${lang}.traineddata.gz`)))
    const dir = await tessdataDir(['eng', 'deu'], env, { fetch: site.fetch, checkout: null })
    expect(site.asked).toEqual([
      `https://gladoffice.com/${TESSDATA_FOLDER}eng.traineddata.gz`,
      `https://gladoffice.com/${TESSDATA_FOLDER}deu.traineddata.gz`,
    ])
    expect(dir).toBe(join(cache, TESSDATA_FOLDER.replace(/^pdf\//, '')))
    const bytes = readFileSync(join(dir, 'eng.traineddata.gz'))
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(TESSDATA_SHA256.eng)
    // the second time from the cache, nothing asked
    await tessdataDir(['eng'], env, { fetch: site.fetch, checkout: null })
    expect(site.asked).toHaveLength(2)
  })

  it('parallel downloads of one language each write their own file and leave no part behind', async () => {
    const cache = tempDir()
    const env = { GLADOFFICE_CACHE_DIR: cache }
    const site = served((lang) => readFileSync(join(SHIPPED, `${lang}.traineddata.gz`)))
    const dirs = await Promise.all(
      [1, 2, 3].map(() => tessdataDir(['eng'], env, { fetch: site.fetch, checkout: null })),
    )
    expect(site.asked).toHaveLength(3)
    expect(readdirSync(dirs[0]!)).toEqual(['eng.traineddata.gz'])
  })

  it('language data whose SHA-256 differs is refused and not kept', async () => {
    const cache = tempDir()
    const site = served(() => new TextEncoder().encode('<html>not the file</html>'))
    const failed = await tessdataDir(
      ['fra'],
      { GLADOFFICE_CACHE_DIR: cache },
      { fetch: site.fetch, checkout: null },
    ).catch((err: unknown) => err)
    expect(failed).toBeInstanceOf(CliError)
    expect(failed).toMatchObject({
      reason: 'unavailable',
      message: expect.stringContaining('SHA-256'),
    })
    expect(
      existsSync(join(cache, TESSDATA_FOLDER.replace(/^pdf\//, ''), 'fra.traineddata.gz')),
    ).toBe(false)
  })

  // an empty offline folder: any attempt to load language data is refused as unavailable
  const noLanguageData = () => ({ ...process.env, GLADOFFICE_TESSDATA_DIR: tempDir() })

  it('pdf_ocr on a PDF that already has text needs no language data', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'text.pdf'), 'Plenty of real text here')
    writeFileSync(join(dir, 'ops.json'), JSON.stringify([{ op: 'pdf_ocr' }]))
    const r = await run(['pdf', 'apply', pdf, '--ops', join(dir, 'ops.json'), '--json'], {
      env: noLanguageData(),
    })
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(r.stdout).toContain('nothing changed: 1 page already had text')
  })

  it('best-effort keeps the other ops when the OCR language data cannot be had', async () => {
    const dir = tempDir()
    const pdf = join(dir, 'scan.pdf')
    copyFileSync(join(FIXTURES, 'scan.pdf'), pdf)
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([{ op: 'pdf_ocr' }, { op: 'pdf_metadata_set', title: 'Kept' }]),
    )
    const env = noLanguageData()
    const strict = await run(['pdf', 'apply', pdf, '--ops', ops, '--json'], { env })
    expect(strict.json()).toMatchObject({
      code: 'unavailable',
      suggestion: expect.stringContaining('GLADOFFICE_TESSDATA_DIR'),
    })
    const best = await run(['pdf', 'apply', pdf, '--ops', ops, '--mode', 'best-effort', '--json'], {
      env,
    })
    expect(best.code, best.stdout + best.stderr).toBe(0)
    expect(best.json()).toMatchObject({
      status: 'partial',
      detail: {
        batch: { total: 2, applied: 1, failed: 1 },
        failures: [{ index: 0, op: 'pdf_ocr', code: 'unavailable' }],
      },
    })
    const info = (await run(['pdf', 'read', pdf, '--json'])).json()
    expect(JSON.stringify(info.detail)).toContain('Kept')
  })

  it('GLADOFFICE_TESSDATA_DIR reads the language data offline', async () => {
    const offline = tempDir()
    mkdirSync(offline, { recursive: true })
    copyFileSync(join(SHIPPED, 'eng.traineddata.gz'), join(offline, 'eng.traineddata.gz'))
    const site = served(() => new Uint8Array())
    const env = { GLADOFFICE_TESSDATA_DIR: offline, GLADOFFICE_CACHE_DIR: tempDir() }
    expect(await tessdataDir(['eng'], env, { fetch: site.fetch, checkout: null })).toBe(offline)
    const missing = await tessdataDir(['jpn'], env, { fetch: site.fetch, checkout: null }).catch(
      (e: unknown) => e,
    )
    expect(missing).toMatchObject({
      reason: 'unavailable',
      message: expect.stringContaining('jpn.traineddata.gz'),
    })
    expect(site.asked).toEqual([])
  })
})
