// SPDX-License-Identifier: Apache-2.0
// The score as a PDF and an image (docs/spec/music.md, Score PDF and image). jsdom has no
// canvas, so text metrics come from a stub; the music font and the PDF text faces are
// read from the workspace as the browser would fetch them from our own origin.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { pdfToText } from '@gladoffice/file-parse'
import { parseMusicFile } from '@gladoffice/music-core'
import sample from '../../../fixtures/music/morning-light.gladmusic?raw'
import { exportScore, paperFor } from '../src/score-export'
import { en } from '../src/strings'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  // jsdom has no FontFace: VexFlow only needs the family's name to write its glyphs
  loadNotationFont: async () => (await import('vexflow/core')).VexFlow.setFonts('Bravura'),
}))

const ROOT = join(import.meta.dirname, '..', '..', '..')
const bravura = createRequire(join(ROOT, 'apps', 'music', 'package.json')).resolve(
  '@vexflow-fonts/bravura/bravura.woff2',
)

beforeAll(() => {
  const metrics = (text: string) => ({
    width: 10 * Math.max(1, text.length),
    actualBoundingBoxAscent: 8,
    actualBoundingBoxDescent: 2,
    actualBoundingBoxLeft: 0,
    actualBoundingBoxRight: 10,
    fontBoundingBoxAscent: 10,
    fontBoundingBoxDescent: 3,
  })
  HTMLCanvasElement.prototype.getContext = (() => ({
    font: '',
    measureText: metrics,
  })) as unknown as HTMLCanvasElement['getContext']
})

const fetched: string[] = []
beforeEach(() => {
  fetched.length = 0
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input)
    fetched.push(url)
    const served = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]!
    const path = url.startsWith('file:')
      ? fileURLToPath(url)
      : /bravura\.woff2$/.test(served)
        ? bravura
        : served.startsWith('/@fs/')
          ? served.slice('/@fs'.length)
          : join(ROOT, served)
    try {
      const bytes = readFileSync(path)
      return {
        ok: true,
        arrayBuffer: async () =>
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
        json: async () => JSON.parse(bytes.toString('utf8')),
      }
    } catch {
      return { ok: false }
    }
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const doc = () => {
  const score = parseMusicFile(sample)
  score.meta.title = 'Morning Light Étude'
  score.meta.composer = 'Ada Composer'
  return score
}
const options = (locale = 'de-DE') => ({ lang: 'en', strings: en, locale })

it('music score PDF lays the systems out on pages with title and page numbers', async () => {
  const bytes = await exportScore(doc(), 'full', 'pdf', options())
  expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe('%PDF-')
  const pdf = await PDFDocument.load(bytes)
  const pages = pdf.getPageCount()
  expect(pages).toBeGreaterThan(1)
  expect(pdf.getTitle()).toBe('Morning Light Étude')
  const text = (await pdfToText(bytes)).split('\n\n')
  expect(text).toHaveLength(pages)
  expect(text[0]).toContain('Morning Light Étude')
  expect(text[0]).toContain('Ada Composer')
  // the title only on page 1; each page carries its number
  for (let i = 1; i < pages; i++) expect(text[i]).not.toContain('Morning Light Étude')
  text.forEach((page, i) => expect(page).toMatch(new RegExp(`(^|\\s)${i + 1}(\\s|$)`)))
  // the melody score has fewer staves, so fewer pages
  const melody = await PDFDocument.load(await exportScore(doc(), 'melody', 'pdf', options()))
  expect(melody.getPageCount()).toBeLessThan(pages)
  // no third-party request: the music font and the text faces come from our own files
  expect(fetched.every((url) => !/^https?:/.test(url) || url.startsWith(location.origin))).toBe(
    true,
  )
})

it('music score PDF uses Letter where the locale does and A4 elsewhere', async () => {
  for (const locale of ['en', 'en-US', 'fr-CA', 'es-MX']) expect(paperFor(locale)).toBe('letter')
  for (const locale of ['en-GB', 'de', 'fr', 'zh-CN', 'ja', 'not a locale'])
    expect(paperFor(locale)).toBe('a4')
  const size = async (locale: string) =>
    (await PDFDocument.load(await exportScore(doc(), 'melody', 'pdf', options(locale))))
      .getPage(0)
      .getSize()
  const letter = await size('en-US')
  expect([letter.width, letter.height]).toEqual([612, 792])
  const a4 = await size('fr-FR')
  expect(a4.width).toBeCloseTo(595.28, 1)
  expect(a4.height).toBeCloseTo(841.89, 1)
})

it('music score PDF opens in pdf.js with its title in the text layer', async () => {
  const score = doc()
  score.meta.title = 'Canon 卡农'
  const text = await pdfToText(await exportScore(score, 'melody', 'pdf', options()))
  // CJK falls back to the GladOffice CJK face, so the whole title is in the text layer
  expect(text).toContain('Canon 卡农')
})

it('music score image draws music glyphs as paths on white paper', async () => {
  const svg = new TextDecoder().decode(await exportScore(doc(), 'full', 'svg', options()))
  expect(svg).toMatch(/^<\?xml[^>]*>\n<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
  expect(svg).toContain('<rect width="100%" height="100%" fill="#ffffff"/>')
  expect(svg).toContain('Morning Light Étude')
  expect(svg).toContain('class="music-glyph"')
  // no text needs the music font any more
  expect(svg).not.toMatch(/font-family="[^"]*Bravura/i)
  // fixed document colours, never the theme's tokens or the page's text colour
  expect(svg).not.toMatch(/var\(|currentColor/)
  for (const [, colour] of svg.matchAll(/(?:fill|stroke)="([^"]+)"/g))
    expect(colour).toMatch(/^(#[0-9a-f]{3,8}|black|none)$/i)
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml')
  expect(parsed.querySelector('parsererror')).toBeNull()
})
