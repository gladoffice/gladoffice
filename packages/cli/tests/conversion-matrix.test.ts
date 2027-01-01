// SPDX-License-Identifier: Apache-2.0
// The conversion matrix of `gladoffice convert` (docs/spec/conversions.md, CLI matrix): every
// route of ROUTES runs on a small real file from e2e/fixtures/conversion-matrix (README there
// says how each was made) and the output is checked on its own terms: the zip and every XML
// part parse, the EPUB's OPF and spine resolve, the key content (a heading, a table cell, a
// picture, the counts) survived. The routes the CLI refuses name the command that does work.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { PNG } from 'pngjs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { encodeTga } from '@gladoffice/image-editor/formats/tga'
import { parseMusicFile } from '@gladoffice/music-core'
import {
  convertText,
  plainText,
  readDocument,
  type SubtitleFormat,
} from '@gladoffice/subtitles-core/document'
import { ROUTES, SUBTITLES } from '../src/commands/convert'
import { DATA_EXPORTS } from '../src/exports/data-routes'
import { DESIGN_EXPORTS } from '../src/exports/design-routes'
import { PDF_EXPORTS } from '../src/exports/pdf-routes'
import { ensureDom } from '../src/dom'
import { findBrowser } from '../src/formats/diagrams'
import { sfntToWoff2 } from '@gladoffice/viewer-font/woff2-write'
import {
  deckAs,
  fontCollection,
  readGladFile,
  run,
  storedWoff,
  tempDir,
  withMacros,
  writeGladFile,
} from './helpers'

// every route, the Beta formats' too (docs/spec/architecture.md, Feature switches)
vi.mock(import('@gladoffice/platform/features'), async (original) => ({
  ...(await original()),
  FEATURE_BETA_FORMATS: true,
}))

const REPO = resolve(__dirname, '../../..')
const FX = join(REPO, 'e2e/fixtures/conversion-matrix')
const fx = (name: string) => join(FX, name)
const repo = (path: string) => join(REPO, path)
/**
 * the design rows' source: a .glad package built from the fixture's JSON (design.md, The .glad
 * file: fixtures stay text in git)
 */
const MATRIX_GLAD = join(tempDir(), 'matrix.glad')
const MATRIX_AI = join(tempDir(), 'matrix.ai')
/** the same page as a deck and as a website, for the handouts and Astro rows */
const MATRIX_DECK_GLAD = join(tempDir(), 'matrix-deck.glad')
const MATRIX_SITE_GLAD = join(tempDir(), 'matrix-site.glad')
const MATRIX_VIDEO_GLAD = join(tempDir(), 'matrix-video.glad')

type Files = Record<string, Uint8Array>
const zip = (path: string): Files => unzipSync(new Uint8Array(readFileSync(path)))
const text = (path: string) => readFileSync(path, 'utf8')
const xmlText = (xml: string) =>
  xml
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')

/** every XML part of a package parses */
function parsesAll(files: Files) {
  const bad: string[] = []
  for (const [name, bytes] of Object.entries(files)) {
    if (!/\.(xml|rels|opf|xhtml|ncx)$/.test(name)) continue
    const doc = new DOMParser().parseFromString(strFromU8(bytes), 'application/xml')
    if (doc.getElementsByTagName('parsererror').length) bad.push(name)
  }
  expect(bad).toEqual([])
}

function docx(path: string) {
  const files = zip(path)
  parsesAll(files)
  const xml = strFromU8(files['word/document.xml']!)
  return {
    text: xmlText(xml),
    headings: [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)]
      .filter((m) => /<w:pStyle w:val="(Heading|heading|Title)/.test(m[0]))
      .map((m) => xmlText(m[0]).trim()),
    tables: (xml.match(/<w:tbl>/g) ?? []).length,
    pictures: (xml.match(/<pic:pic\b/g) ?? []).length,
    media: Object.keys(files).filter((n) => n.startsWith('word/media/') && files[n]!.length).length,
  }
}

function xlsx(path: string) {
  const files = zip(path)
  parsesAll(files)
  const shared = files['xl/sharedStrings.xml']
    ? [...strFromU8(files['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
        xmlText(m[1]!).trim(),
      )
    : []
  const sheets = [...strFromU8(files['xl/workbook.xml']!).matchAll(/<sheet [^>]*name="([^"]+)"/g)]
  const cells: Record<string, string> = {}
  const first = Object.keys(files)
    .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort()[0]
  for (const m of strFromU8(files[first!]!).matchAll(
    /<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
  )) {
    const type = /t="(\w+)"/.exec(m[2]!)?.[1]
    const v = /<v>([\s\S]*?)<\/v>/.exec(m[3] ?? '')?.[1]
    const inline = /<is>([\s\S]*?)<\/is>/.exec(m[3] ?? '')?.[1]
    cells[m[1]!] =
      type === 's' ? shared[Number(v)]! : type === 'inlineStr' ? xmlText(inline!).trim() : v!
  }
  return { sheets: sheets.map((m) => m[1]), cells }
}

function pptx(path: string) {
  const files = zip(path)
  parsesAll(files)
  const slides = Object.keys(files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
  return {
    slides: slides.length,
    text: slides.map((s) => xmlText(strFromU8(files[s]!))).join(' '),
    pictures: slides.reduce((n, s) => n + (strFromU8(files[s]!).match(/<p:pic>/g) ?? []).length, 0),
  }
}

/** EPUB layout: mimetype first and stored, container → OPF, every spine and manifest item there */
function epub(path: string) {
  const raw = readFileSync(path)
  expect(raw.toString('latin1', 30, 30 + raw.readUInt16LE(26))).toBe('mimetype')
  expect(raw.readUInt16LE(8)).toBe(0)
  const files = zip(path)
  parsesAll(files)
  expect(strFromU8(files.mimetype!)).toBe('application/epub+zip')
  const opfPath = /full-path="([^"]+)"/.exec(strFromU8(files['META-INF/container.xml']!))![1]!
  const root = opfPath.slice(0, opfPath.lastIndexOf('/') + 1)
  const opf = strFromU8(files[opfPath]!)
  const items = new Map(
    [...opf.matchAll(/<item\b([^>]*)\/?>/g)].map((m) => [
      /id="([^"]+)"/.exec(m[1]!)![1]!,
      {
        href: root + decodeURI(/href="([^"]+)"/.exec(m[1]!)![1]!),
        type: /media-type="([^"]+)"/.exec(m[1]!)![1]!,
      },
    ]),
  )
  for (const item of items.values()) expect(files[item.href], item.href).toBeDefined()
  const spine = [...opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)].map((m) => items.get(m[1]!)!)
  expect(spine.length).toBeGreaterThan(0)
  return {
    text: spine.map((s) => xmlText(strFromU8(files[s.href]!))).join(' '),
    pictures: [...items.values()].filter((i) => i.type.startsWith('image/')).length,
  }
}

/** a .gladmusic output: a score with sections of bars, and `music check` finds nothing */
async function gladmusic(path: string) {
  const song = parseMusicFile(readFileSync(path))
  const check = await run(['music', 'check', path, '--json'])
  expect(check.json().status, check.stdout).toBe('ok')
  return {
    title: song.meta.title,
    tracks: song.tracks.length,
    bars: song.sections.reduce((n, s) => n + s.bars.length, 0),
    notes: song.sections.reduce(
      (n, s) => n + s.bars.reduce((m, b) => m + Object.values(b.notes ?? {}).flat().length, 0),
      0,
    ),
  }
}

/** the written music file comes back as .gladmusic with the source's 27 bars */
async function musicRoundTrip(path: string) {
  const back = `${path}.gladmusic`
  const r = await run(['convert', path, '--to', 'gladmusic', '--out', back, '--json'])
  expect(r.code, r.stdout).toBe(0)
  expect((await gladmusic(back)).bars).toBe(27)
}

function csvRows(path: string) {
  const t = text(path)
  expect(t.startsWith('﻿')).toBe(true)
  return t.slice(1).split(/\r?\n/).filter(Boolean)
}

const zipNames = (path: string) =>
  Object.keys(zip(path))
    .filter((n) => !n.endsWith('/'))
    .sort()

interface Row {
  /** the source file; its extension is the route's `from` unless `alias` names another */
  source: string
  alias?: string
  to: string
  /** the route draws in a local browser: skipped where none is installed */
  browser?: true
  /** `alias` is a PowerPoint form: the source is that real form of the deck (helpers deckAs) */
  deckForm?: true
  /** more `convert` options */
  args?: string[]
  check: (out: string, detail: Record<string, any>, warnings: { code: string }[]) => unknown
}

const MORNING = repo('fixtures/music/morning-light.gladmusic')
const DECK = repo('packages/pptx-engine/tests/fixtures/01_standard_business.pptx')

/** a PDF's pages and text, read by PDFium (`pdf read`) */
async function pdfText(path: string) {
  const r = await run(['pdf', 'read', path, '--full', '--json'])
  expect(r.code, r.stdout).toBe(0)
  const { pages, pages_read } = r.json().detail
  return { pages, text: pages_read.map((p: { text: string }) => p.text).join(' ') }
}

const isJpeg = (path: string) =>
  expect([...readFileSync(path).subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])

/** an SVG file parses as SVG; its text */
function svgText(bytes: Uint8Array) {
  const doc = new DOMParser().parseFromString(strFromU8(bytes), 'image/svg+xml')
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0)
  expect(doc.documentElement.localName).toBe('svg')
  return doc.documentElement.textContent ?? ''
}

/** where `tag` occurs in `b` */
function places(b: Buffer, tag: string | number[]): number[] {
  const needle = typeof tag === 'string' ? Buffer.from(tag, 'latin1') : Buffer.from(tag)
  const at: number[] = []
  for (let i = b.indexOf(needle); i >= 0; i = b.indexOf(needle, i + 1)) at.push(i)
  return at
}

/**
 * An animation's frames and the ms they last, read from the file: a GIF's graphic control
 * extensions, an APNG's fcTL chunks, an animated WebP's ANMF chunks, a WebM's Duration
 * (frames 0: a WebM is checked by its length). Null when the file is not of that kind.
 */
function animation(b: Buffer, to: string): { frames: number; ms: number } | null {
  const sum = (at: number[], ms: (i: number) => number) => ({
    frames: at.length,
    ms: at.reduce((total, i) => total + ms(i), 0),
  })
  if (to === 'gif')
    return b.toString('latin1', 0, 6) === 'GIF89a'
      ? sum(places(b, '\x21\xf9\x04'), (i) => b.readUInt16LE(i + 4) * 10)
      : null
  if (to === 'apng')
    // fcTL data: sequence, width, height, x, y, then the delay's numerator and denominator
    return b.toString('latin1', 1, 4) === 'PNG' && b.includes('acTL')
      ? sum(
          places(b, 'fcTL'),
          (i) => (b.readUInt16BE(i + 24) * 1000) / (b.readUInt16BE(i + 26) || 100),
        )
      : null
  if (to === 'webp')
    // ANMF data: x, y, width - 1, height - 1, then the 24-bit duration
    return b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'
      ? sum(places(b, 'ANMF'), (i) => b.readUIntLE(i + 20, 3))
      : null
  if (b.readUInt32BE(0) !== 0x1a45dfa3) return null
  // the Segment Info's Duration (0x4489), a float of TimecodeScale units (1 ms by default)
  const [at] = places(b, [0x44, 0x89])
  if (at === undefined) return null
  const duration = b[at + 2] === 0x84 ? b.readFloatBE(at + 3) : b.readDoubleBE(at + 3)
  return { frames: 0, ms: duration }
}
const TIF = repo('packages/image-editor/tests/fixtures/tiny-lzw.tif')
/** a TGA has no fixture: written from pixels before the rows run */
const MATRIX_TGA = join(tempDir(), 'matrix.tga')
/** the data rows' sources: the same two records in each format (matrix.csv has a third) */
const DATA_SOURCES: Record<string, string> = {
  json: 'matrix.json',
  yaml: 'matrix.yaml',
  yml: 'matrix.yaml',
  toml: 'matrix.toml',
  xml: 'matrix-data.xml',
  csv: 'matrix.csv',
  tsv: 'matrix.tsv',
}

/** a data file in `format` is well formed and holds the records */
function dataParses(source: string, format: string) {
  expect(source).toContain('Widget')
  expect(source).toContain('42')
  if (format === 'json') JSON.parse(source)
  // YAML and TOML parse back in the round-trip test, through convert
  else if (format === 'yaml' || format === 'yml') expect(source).toMatch(/^\s*(- )?Item: Widget$/m)
  else if (format === 'toml') expect(source).toMatch(/^Item = "Widget"$/m)
  else if (format === 'xml') {
    const doc = new DOMParser().parseFromString(source, 'application/xml')
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0)
  } else
    expect(source.split('\n')[0]).toBe(['Item', 'Qty', 'Price'].join(format === 'tsv' ? '\t' : ','))
}
const EVENTS = repo('packages/music-core/tests/fixtures/musicxml/events.musicxml')

/** a font of each form the Font viewer opens; the WOFF, WOFF2 and collections written in beforeAll */
const CARLITO = repo('packages/ui/src/fonts/Carlito-Regular.ttf')
const FONT_DIR = tempDir()
const FONTS: Record<string, string> = {
  ttf: CARLITO,
  otf: fx('viewers/matrix.otf'),
  ...Object.fromEntries(
    ['woff', 'woff2', 'ttc', 'otc'].map((ext) => [ext, join(FONT_DIR, `matrix.${ext}`)]),
  ),
}

/** a font route's output: the format asked, and the font read again with its outlines */
async function fontOut(path: string, to: string, from: string) {
  const bytes = new Uint8Array(readFileSync(path))
  const { fontFile } = await import('@gladoffice/viewer-font/load')
  const { readFont } = await import('@gladoffice/viewer-font/sfnt')
  const font = await fontFile(bytes)
  expect(font.format).toBe(to === 'woff2' ? 'woff2' : 'sfnt')
  expect(readFont(font.sfnt).cff).toBe(from === 'otf')
}

/** the matrix design as a video with a caption (video.md, 10) */
const CAPTIONED_GLAD = join(tempDir(), 'captioned.glad')

/** the matrix table's columns of numbers as charts (conversions.md, 13) */
const matrixCharts: Row['check'] = async (out, detail) => {
  const doc = await readGladFile(out)
  expect([doc.kind, detail.slides]).toEqual(['deck', doc.pages.length])
  const chart = doc.pages[1].elements.find((el: { type: string }) => el.type === 'chart').chart
  expect(chart.categories).toContain('Widget')
  expect(chart.series[0].values).toContain(42)
}

/** the matrix document's headings, table and list as slides (conversions.md, 12) */
const matrixDeck: Row['check'] = async (out, detail) => {
  const doc = await readGladFile(out)
  expect([doc.kind, doc.name, detail.slides]).toEqual([
    'deck',
    'Conversion Matrix',
    doc.pages.length,
  ])
  const pages = JSON.stringify(doc.pages)
  expect(pages).toContain('Widget')
  expect(pages).toMatch(/first bullet|Second Page/)
}

const TURNS = ['site', 'video'] as const
/** a deck, or the matrix document's slides, as a website or a video (conversions.md, 14) */
const matrixTurn =
  (to: (typeof TURNS)[number]): Row['check'] =>
  async (out) => {
    const doc = await readGladFile(out.replace(/\.\w+$/, `-${to}.glad`))
    expect(doc.kind).toBe(to)
    if (to === 'site') expect(doc.pages).toHaveLength(1)
    else expect(doc.pages[0].advanceAfter).toBeGreaterThanOrEqual(3500)
  }

const ROWS: Row[] = [
  {
    source: fx('matrix.pdf'),
    to: 'docx',
    check: (out) => {
      const d = docx(out)
      for (const s of ['Conversion Matrix', 'Widget', '42', 'Second Page'])
        expect(d.text).toContain(s)
      expect(d.tables).toBe(1)
      expect(d.pictures).toBeGreaterThanOrEqual(1)
    },
  },
  {
    source: fx('matrix.pdf'),
    to: 'pptx',
    check: (out) => {
      const p = pptx(out)
      expect(p.slides).toBe(2)
      for (const s of ['Conversion Matrix', 'Widget', 'Second Page']) expect(p.text).toContain(s)
      expect(p.pictures).toBeGreaterThanOrEqual(1)
    },
  },
  {
    source: fx('matrix.pdf'),
    to: 'xlsx',
    check: (out) => {
      const x = xlsx(out)
      expect(x.sheets).toEqual(['Page 1', 'Page 2'])
      expect(x.cells).toMatchObject({ A1: 'Conversion Matrix', A4: 'Widget', B4: '42' })
    },
  },
  // an .ai saved with "Create PDF Compatible File" is a PDF: the matrix PDF under that name
  ...[fx('matrix.pdf'), MATRIX_AI].map((source) => ({
    source,
    to: 'svg',
    check: (out: string, detail: Record<string, unknown>) => {
      const svg = text(out)
      expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true)
      // the title stays text (Helvetica draws as Liberation Sans) and the picture comes along
      expect(xmlText(svg)).toContain('Conversion Matrix')
      expect(svg).toContain('href="data:image/png;base64,')
      expect(detail).toMatchObject({ page: 1, pages: 2 })
    },
  })),
  ...['csv', 'xls', 'xlsb', 'ods'].map((ext) => ({
    source: fx(`matrix.${ext}`),
    to: 'xlsx',
    check: (out: string) => {
      const x = xlsx(out)
      expect(x.sheets).toHaveLength(1)
      expect(x.cells).toMatchObject({
        A1: 'Item',
        A2: 'Widget',
        B2: '42',
        C2: '3.5',
        A3: 'Gadget, large',
        A4: 'Ünïcode 中文',
      })
    },
  })),
  ...['md', 'markdown'].flatMap((ext) => [
    {
      source: fx('matrix.md'),
      alias: ext,
      to: 'docx',
      check: (out: string) => {
        const d = docx(out)
        expect(d.headings).toEqual(['Conversion Matrix', 'Second Heading'])
        for (const s of ['Widget', '42', 'first bullet', 'print("hello")'])
          expect(d.text).toContain(s)
        expect(d.tables).toBe(1)
        expect(d.pictures).toBe(1)
        expect(d.media).toBe(1)
      },
    },
    {
      source: fx('matrix.md'),
      alias: ext,
      to: 'html',
      check: (out: string) => {
        const html = text(out)
        expect(html).toMatch(/<h1[^>]*>Conversion Matrix<\/h1>/)
        expect(html).toMatch(/<td[^>]*>(<p>)?Widget/)
        expect(html).toMatch(/<img [^>]*src="pic\.png"/)
      },
    },
    {
      source: fx('matrix.md'),
      alias: ext,
      to: 'epub',
      check: (out: string, _d: unknown, warnings: { code: string }[]) => {
        const e = epub(out)
        for (const s of ['Conversion Matrix', 'Widget', 'first bullet']) expect(e.text).toContain(s)
        // the picture beside the Markdown file is embedded, not left as its alt text
        expect(e.pictures).toBe(1)
        expect(warnings.map((w) => w.code)).not.toContain('pictures_dropped')
      },
    },
    {
      source: fx('matrix.md'),
      alias: ext,
      to: 'glad',
      check: matrixDeck,
    },
    ...TURNS.map((to): Row => ({ source: fx('matrix.md'), alias: ext, to, check: matrixTurn(to) })),
  ]),
  { source: fx('matrix.docx'), to: 'glad', check: matrixDeck },
  ...TURNS.map((to): Row => ({ source: fx('matrix.docx'), to, check: matrixTurn(to) })),
  { source: fx('matrix.csv'), to: 'glad', check: matrixCharts },
  { source: fx('matrix.xlsx'), to: 'glad', check: matrixCharts },
  { source: fx('matrix.xlsx'), alias: 'xlsm', to: 'glad', check: matrixCharts },
  // the same outline in a library template's design (conversions.md, 12)
  {
    source: fx('matrix.md'),
    to: 'glad',
    args: ['--template', 'presentation-a-bowl-your-way-g10181'],
    check: async (out, detail) => {
      const doc = await readGladFile(out)
      expect(detail.template).toBe('presentation-a-bowl-your-way-g10181')
      expect(JSON.stringify(doc)).toContain('first bullet')
      expect(doc.pages.length).toBe(detail.slides)
    },
  },
  {
    source: fx('matrix.docx'),
    to: 'md',
    check: (out) => {
      const md = text(out)
      expect(md).toMatch(/^# Conversion Matrix$/m)
      expect(md).toMatch(/^\|\s*Widget\s*\|\s*42\s*\|$/m)
      expect(md).toMatch(/^## Second Page$/m)
    },
  },
  {
    // Save As › Plain text's words (docs-format-entry.md): a table row is tab-separated
    source: fx('matrix.docx'),
    to: 'txt',
    check: (out, _detail, warnings) => {
      const lines = text(out).split('\n')
      expect(lines).toContain('Conversion Matrix')
      expect(lines).toContain('Widget\t42')
      expect(lines).toContain('Second Page')
      expect(warnings.map((w: { code: string }) => w.code)).toContain('formatting_dropped')
    },
  },
  {
    source: repo('fixtures/docs/06-images-inline.docx'),
    to: 'html',
    check: (out) => {
      const html = text(out)
      expect(html).toContain('Inline Pictures')
      // 3 pictures of their own, 3 sharing a paragraph with text and 2 in table cells
      expect((html.match(/<img [^>]*src="data:image\//g) ?? []).length).toBe(8)
      expect(html).toContain('<table')
    },
  },
  {
    source: repo('fixtures/docs/06-images-inline.docx'),
    to: 'epub',
    check: (out) => {
      const e = epub(out)
      expect(e.text).toContain('Inline Pictures')
      expect(e.pictures).toBe(8)
    },
  },
  {
    // a Word document kept in git (docs/spec/gladdoc.md); back to docx: tests/gladdoc.test.ts
    source: repo('fixtures/docs/06-images-inline.docx'),
    to: 'gladdoc',
    check: (out) => {
      const names = zipNames(out)
      expect(names).toContain('mimetype')
      expect(names).toContain('document.json')
      expect(names.filter((n) => n.startsWith('media/'))).not.toHaveLength(0)
    },
  },
  // Word's templates and PowerPoint's macro-enabled deck: the package with another main type
  ...(
    [
      [repo('fixtures/docs/06-images-inline.docx'), 'dotx', 'wordprocessingml.template.main'],
      [
        withMacros(repo('fixtures/docs/06-images-inline.docx'), 'docm', tempDir()),
        'dotm',
        'ms-word.template.macroEnabledTemplate.main',
      ],
      [withMacros(DECK, 'potm', tempDir()), 'pptm', 'ms-powerpoint.presentation.macroEnabled.main'],
      [withMacros(DECK, 'ppsm', tempDir()), 'pptm', 'ms-powerpoint.presentation.macroEnabled.main'],
    ] as const
  ).map(([source, to, type]): Row => ({
    source,
    to,
    check: (out) => {
      const files = zip(out)
      parsesAll(files)
      expect(strFromU8(files['[Content_Types].xml']!)).toContain(type)
      expect(Object.keys(files).some((n) => n.endsWith('vbaProject.bin'))).toBe(to !== 'dotx')
    },
  })),
  {
    // a workbook kept in git (docs/spec/gladsheet.md); back to xlsx: tests/gladsheet.test.ts
    source: fx('matrix.xlsx'),
    to: 'gladsheet',
    check: (out) => {
      const names = zipNames(out)
      expect(names).toContain('mimetype')
      expect(names).toContain('workbook.json')
      expect(names.filter((n) => /^sheets\/[^/]+\.gst$/.test(n))).not.toHaveLength(0)
    },
  },
  {
    source: fx('matrix.xlsx'),
    to: 'csv',
    check: (out) =>
      expect(csvRows(out)).toEqual([
        'Item,Qty,Price',
        'Widget,42,3.5',
        '"Gadget, large",7,12',
        'Ünïcode 中文,1,0.25',
      ]),
  },
  {
    source: fx('matrix.xlsx'),
    to: 'tsv',
    check: (out) =>
      expect(csvRows(out)).toEqual([
        'Item\tQty\tPrice',
        'Widget\t42\t3.5',
        'Gadget, large\t7\t12',
        'Ünïcode 中文\t1\t0.25',
      ]),
  },
  {
    // the active sheet's records, numbers typed, no byte-order mark (conversions.md, 6)
    source: fx('matrix.xlsx'),
    to: 'json',
    check: (out) =>
      expect(JSON.parse(text(out))).toEqual([
        { Item: 'Widget', Qty: 42, Price: 3.5 },
        { Item: 'Gadget, large', Qty: 7, Price: 12 },
        { Item: 'Ünïcode 中文', Qty: 1, Price: 0.25 },
      ]),
  },
  {
    // the editor's File › Export HTML page from the CSV export's cells (conversions.md, 6)
    source: fx('matrix.xlsx'),
    to: 'html',
    check: (out, detail) => {
      const html = text(out)
      expect(html.startsWith('<!doctype html>')).toBe(true)
      expect(html).toContain('<tr><td>Item</td><td>Qty</td><td>Price</td></tr>')
      expect(html).toContain('<td>Gadget, large</td>')
      expect(html).toContain('<td>Ünïcode 中文</td>')
      expect(html.match(/<table>/g)).toHaveLength(detail.sheets as number)
      expect(html).not.toMatch(/<script|https?:/)
    },
  },
  {
    // a macro workbook kept in git: the VBA project rides along (docs/spec/gladsheet.md, Macros)
    source: repo('apps/sheets/fixtures/compatibility-macro.xlsm'),
    to: 'gladsheet',
    check: (out) => expect(zipNames(out)).toContain('workbook.json'),
  },
  {
    source: repo('apps/sheets/fixtures/compatibility-macro.xlsm'),
    to: 'csv',
    check: (out) => expect(csvRows(out).length).toBeGreaterThan(0),
  },
  {
    source: MORNING,
    to: 'musicxml',
    check: async (out) => {
      const xml = text(out)
      expect(
        new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName('parsererror'),
      ).toHaveLength(0)
      expect((xml.match(/<score-part\b/g) ?? []).length).toBe(8)
      expect((xml.match(/<measure\b/g) ?? []).length).toBe(8 * 27)
      await musicRoundTrip(out)
    },
  },
  ...['mid', 'midi'].map((to) => ({
    source: MORNING,
    to,
    check: async (out: string) => {
      const b = readFileSync(out)
      expect(b.toString('latin1', 0, 4)).toBe('MThd')
      expect(b.readUInt16BE(8)).toBe(1)
      await musicRoundTrip(out)
    },
  })),
  {
    source: MORNING,
    to: 'abc',
    check: async (out) => {
      const abc = text(out)
      expect(abc).toMatch(/^X:1$/m)
      expect(abc).toMatch(/^T:.*Morning Light$/m)
      await musicRoundTrip(out)
    },
  },
  {
    source: fx('matrix.abc'),
    to: 'gladmusic',
    check: async (out) =>
      expect(await gladmusic(out)).toMatchObject({ title: 'Matrix Tune', tracks: 1, bars: 4 }),
  },
  ...['musicxml', 'xml'].map((ext) => ({
    source: EVENTS,
    alias: ext,
    to: 'gladmusic',
    check: async (out: string) =>
      expect(await gladmusic(out)).toMatchObject({ title: 'Feature study', tracks: 2, bars: 2 }),
  })),
  {
    source: repo('packages/music-core/tests/fixtures/musicxml/openscore/lc6019054.mxl'),
    to: 'gladmusic',
    check: async (out) => expect(await gladmusic(out)).toMatchObject({ tracks: 3, bars: 4 }),
  },
  ...['mscz', 'mscx'].map((ext) => ({
    source: repo('packages/music-core/tests/fixtures/musicxml/openscore/lc6019054.mscz'),
    alias: ext,
    to: 'gladmusic',
    check: async (out: string) =>
      expect(await gladmusic(out)).toMatchObject({ tracks: 3, bars: 4 }),
  })),
  ...['mid', 'midi'].map((ext) => ({
    source: fx('matrix.mid'),
    alias: ext,
    to: 'gladmusic',
    check: async (out: string) =>
      expect(await gladmusic(out)).toMatchObject({ tracks: 1, bars: 1, notes: 4 }),
  })),
  {
    source: fx('matrix.epub'),
    to: 'azw3',
    check: (out) => {
      const b = readFileSync(out)
      expect(b.toString('latin1', 60, 68)).toBe('BOOKMOBI')
      const record0 = b.readUInt32BE(78)
      expect(b.toString('latin1', record0 + 16, record0 + 20)).toBe('MOBI')
      expect(b.readUInt32BE(record0 + 36)).toBe(8)
      // the chapter picture is a record of its own
      let pictures = 0
      for (let i = 0, n = b.readUInt16BE(76); i < n; i++) {
        const at = b.readUInt32BE(78 + i * 8)
        if (b[at] === 0x89 && b.toString('latin1', at + 1, at + 4) === 'PNG') pictures++
      }
      expect(pictures).toBe(1)
    },
  },
  {
    source: fx('matrix.msg'),
    to: 'eml',
    check: (out) => {
      const eml = text(out)
      expect(eml).toMatch(/^From: Ann Lee <ann@example\.com>$/m)
      expect(eml).toMatch(/^To: Bob Stone <bob@example\.com>$/m)
      const subject = /^Subject: =\?UTF-8\?B\?([^?]+)\?=$/m.exec(eml)![1]!
      expect(Buffer.from(subject, 'base64').toString()).toBe('Matrix mail subject ✓')
      expect(eml).toContain('filename="numbers.csv"')
      expect(eml).toContain(Buffer.from('q,n\n1,2\n').toString('base64'))
    },
  },
  {
    source: fx('matrix.ics'),
    to: 'csv',
    check: (out) => {
      const rows = csvRows(out)
      expect(rows).toHaveLength(3)
      expect(rows[1]).toMatch(
        /^Matrix Review,2026-11-20 \d\d:00,2026-11-20 \d\d:00,No,Room 4,Check every route,/,
      )
      expect(rows[2]).toMatch(/^"All-day Planning, part 2",2026-12-01,2026-12-01,Yes,/)
    },
  },
  {
    source: fx('matrix.vcf'),
    to: 'csv',
    check: (out) => {
      const rows = csvRows(out)
      expect(rows).toHaveLength(3)
      expect(rows[1]).toBe('Ada Matrix,Example Org,,+1 555 0100,ada@example.com,,,')
      expect(rows[2]).toContain('Bo Zhang')
    },
  },
  {
    source: fx('matrix.ipynb'),
    to: 'py',
    check: (out) => {
      const py = text(out)
      expect(py).toContain('# # Matrix Notebook')
      expect(py).toContain('x = 6 * 7\nprint(x)')
    },
  },
  {
    source: fx('matrix.ipynb'),
    to: 'html',
    check: (out) => {
      const html = text(out)
      expect(html).toContain('Matrix Notebook')
      expect(html).toMatch(/<img[^>]+src="data:image\/png/)
      expect(html).toContain("default-src 'none'")
    },
  },
  {
    source: fx('matrix.ipynb'),
    to: 'pdf',
    check: async (out) => expect((await pdfText(out)).text).toContain('Matrix Notebook'),
  },
  ...[
    [fx('viewers/mail.eml'), 'revenue rose 12 percent'],
    [fx('matrix.msg'), 'Matrix body line.'],
  ].map(([source, body]) => ({
    source: source!,
    to: 'pdf',
    check: async (out: string) => expect((await pdfText(out)).text).toContain(body),
  })),
  {
    source: fx('matrix.ics'),
    to: 'xlsx',
    check: (out) => {
      const x = xlsx(out)
      expect(x.sheets).toEqual(['Events'])
      expect(x.cells).toMatchObject({ A1: 'Title', A2: 'Matrix Review' })
    },
  },
  {
    source: fx('matrix.vcf'),
    to: 'xlsx',
    check: (out) => {
      const x = xlsx(out)
      expect(x.sheets).toEqual(['Contacts'])
      expect(x.cells).toMatchObject({ A2: 'Ada Matrix', B2: 'Example Org' })
    },
  },
  // every font file to TrueType, OpenType and WOFF2, as the Font viewer saves it
  ...Object.entries(FONTS).flatMap(([from, source]) =>
    ['ttf', 'otf', 'woff2']
      .filter((to) => to !== from)
      .map((to) => ({ source, to, check: (out: string) => fontOut(out, to, from) })),
  ),
  {
    source: repo('packages/viewer-archive/tests/fixtures/copy.7z'),
    to: 'zip',
    check: (out) => {
      expect(zipNames(out)).toEqual([
        'docs/code.bin',
        'docs/empty.txt',
        'docs/notes/long.txt',
        'docs/readme.txt',
      ])
      expect(zip(out)['docs/notes/long.txt']!.length).toBe(31390)
    },
  },
  ...['tar', 'tgz'].map((ext) => ({
    source: fx(`matrix.${ext}`),
    to: 'zip',
    check: (out: string) => {
      expect(zipNames(out)).toEqual(['docs/a.txt', 'docs/pic.png', 'readme.txt'])
      expect(strFromU8(zip(out)['docs/a.txt']!)).toBe('alpha\n')
    },
  })),
  {
    source: fx('matrix.txt.gz'),
    to: 'zip',
    check: (out) => {
      expect(zipNames(out)).toEqual(['matrix.txt'])
      expect(strFromU8(zip(out)['matrix.txt']!)).toContain('Single gzipped text line')
    },
  },
  {
    source: fx('matrix.dxf'),
    to: 'svg',
    check: (out, detail) => {
      const svg = text(out)
      expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true)
      expect(svg).toContain('Conversion Matrix')
      expect(detail.layers).toBe(2)
    },
  },
  // the same files and the same output as Code & Text's Save As (apps/code/tests/convert.test.ts)
  {
    source: fx('matrix.srt'),
    to: 'vtt',
    check: (out, detail) => {
      expect(text(out)).toBe(
        'WEBVTT\n\n00:00:01.000 --> 00:00:03.500\n<i>Conversion Matrix</i> &amp; subtitles\n\n' +
          '00:00:04.000 --> 00:01:02.250\nSecond cue,\ntwo lines\n',
      )
      expect(detail.cues).toBe(2)
    },
  },
  {
    source: fx('matrix.vtt'),
    to: 'srt',
    check: (out, detail) => {
      expect(text(out)).toBe(
        '1\n00:00:01,000 --> 00:00:03,500\n<b>Conversion Matrix</b> & subtitles\n\n' +
          '2\n01:00:04,000 --> 01:00:06,000\nPast an hour\n',
      )
      expect(detail.cues).toBe(2)
    },
  },
  {
    // the app's video export in the local browser (docs/spec/video.md, 6)
    source: MATRIX_GLAD,
    to: 'mp4',
    browser: true,
    check: (out, detail) => {
      expect(text(out).slice(4, 8)).toBe('ftyp')
      expect(detail).toMatchObject({ format: 'mp4', video_codec: expect.stringMatching(/^avc/) })
    },
  },
  // the Export dialog's exports in the local browser (conversions.md, Headless exports)
  {
    source: MATRIX_GLAD,
    to: 'pdf',
    browser: true,
    check: async (out) => {
      const pdf = await pdfText(out)
      expect(pdf.pages).toBe(1)
      expect(pdf.text).toContain('Conversion Matrix')
    },
  },
  {
    source: MATRIX_GLAD,
    to: 'png',
    browser: true,
    check: (out, detail) => {
      expect(readFileSync(out).subarray(1, 4).toString('latin1')).toBe('PNG')
      expect(detail).toMatchObject({ pages: 1, scale: 2 })
    },
  },
  {
    source: MATRIX_GLAD,
    to: 'jpg',
    browser: true,
    check: (out) => isJpeg(out),
  },
  {
    source: MATRIX_GLAD,
    to: 'pptx',
    browser: true,
    check: (out) => {
      const deck = pptx(out)
      expect(deck.slides).toBe(1)
      expect(deck.text).toContain('Conversion Matrix')
    },
  },
  {
    source: MATRIX_GLAD,
    to: 'html',
    browser: true,
    check: (out) => {
      const html = text(out)
      expect(html.slice(0, 15).toLowerCase()).toBe('<!doctype html>')
      expect(html).toContain('Conversion Matrix')
    },
  },
  {
    source: MATRIX_GLAD,
    to: 'hyperframes',
    browser: true,
    check: (out) => {
      // the default name is the dialog's: <name>-hyperframes.zip
      const html = strFromU8(zip(out.replace(/\.hyperframes$/, '-hyperframes.zip'))['index.html']!)
      expect(html).toContain('data-composition-id')
    },
  },
  {
    source: MATRIX_GLAD,
    to: 'zip',
    browser: true,
    check: (out, detail) => {
      const html = strFromU8(zip(out)['index.html']!)
      expect(html).toContain('data-composition-id')
      expect(html).toContain('Conversion Matrix')
      expect(detail.format).toContain('video composition')
    },
  },
  {
    source: DECK,
    to: 'pdf',
    browser: true,
    check: async (out) => expect((await pdfText(out)).pages).toBe(5),
  },
  {
    source: DECK,
    to: 'png',
    browser: true,
    check: (out, detail) => {
      // several pages: <stem>-NN.png beside the output
      expect(detail.pages).toBe(5)
      expect(existsSync(out.replace(/\.png$/, '-05.png'))).toBe(true)
    },
  },
  {
    source: DECK,
    to: 'jpg',
    browser: true,
    check: (out) => isJpeg(out.replace(/\.jpg$/, '-01.jpg')),
  },
  // a design's and a deck's other dialog exports (AB1-AB3, SL1); video and animated pictures
  // at 2 fps, 120 px, so a five-slide deck stays quick
  {
    source: MATRIX_GLAD,
    to: 'svg',
    browser: true,
    check: (out, detail) => {
      expect(detail).toMatchObject({ format: 'svg', pages: 1 })
      expect(svgText(readFileSync(out))).toContain('Conversion Matrix')
    },
  },
  // a video's captions as Export subtitles writes them (no browser)
  {
    source: CAPTIONED_GLAD,
    to: 'srt',
    check: (out, detail) => {
      expect(detail).toMatchObject({ format: 'srt', cues: 1 })
      expect(text(out)).toBe('1\r\n00:00:00,200 --> 00:00:01,500\r\nA caption\r\n')
    },
  },
  {
    source: CAPTIONED_GLAD,
    to: 'vtt',
    check: (out) =>
      expect(text(out)).toMatch(/^WEBVTT[\s\S]*00:00:00\.200 --> 00:00:01\.500\s+A caption/),
  },
  {
    source: DECK,
    to: 'svg',
    browser: true,
    check: (out, detail) => {
      // several pages: one SVG each in <stem>-svg.zip
      expect(detail).toMatchObject({ format: 'svg pages (zip)', pages: 5 })
      const files = Object.values(zip(out.replace(/\.svg$/, '-svg.zip')))
      expect(files).toHaveLength(5)
      for (const file of files) svgText(file)
    },
  },
  ...(['glad', 'pptx'] as const).flatMap((from): Row[] => {
    const [source, pages] = from === 'glad' ? [MATRIX_GLAD, 1] : [DECK, 5]
    const motion = (to: string): Row => ({
      source,
      to,
      browser: true,
      args: ['--fps', '2', '--resolution', '120'],
      check: (out, detail) => {
        // five seconds a page at 2 fps; an animated picture holds a still page as one frame,
        // so the file has a frame or more a page and lasts every page's five seconds
        expect(detail).toMatchObject({ format: to, fps: 2, frames: pages * 10 })
        const made = animation(readFileSync(out), to)
        expect(made).not.toBeNull()
        expect(made!.ms).toBeGreaterThanOrEqual(pages * 5000 - 500)
        expect(made!.ms).toBeLessThanOrEqual(pages * 5000 + 500)
        if (to !== 'webm') expect(made!.frames).toBeGreaterThanOrEqual(pages)
        expect(made!.frames).toBeLessThanOrEqual(pages * 10)
      },
    })
    return [
      motion('webm'),
      motion('gif'),
      motion('apng'),
      // a one-page design that does not move is a still WebP the size of its PNG; a deck animates
      from === 'glad'
        ? {
            source,
            to: 'webp',
            browser: true,
            args: ['--scale', '1'],
            check: (out, detail) => {
              const b = readFileSync(out)
              expect(b.toString('latin1', 8, 12)).toBe('WEBP')
              expect(b.includes('ANMF')).toBe(false)
              expect(detail).toMatchObject({ animated: false, pages: 1, scale: 1 })
            },
          }
        : motion('webp'),
      {
        source,
        to: 'docx',
        browser: true,
        check: (out, detail) => {
          expect(detail).toMatchObject({ format: 'docx', pages })
          const d = docx(out)
          if (from === 'glad') expect(d.text).toContain('Conversion Matrix')
          else expect(d.text.trim().length).toBeGreaterThan(20)
        },
      },
    ]
  }),
  {
    source: DECK,
    to: 'mp4',
    browser: true,
    args: ['--fps', '2', '--resolution', '120'],
    check: (out, detail) => {
      expect(text(out).slice(4, 8)).toBe('ftyp')
      expect(detail).toMatchObject({ format: 'mp4', frames: 50 })
    },
  },
  {
    source: DECK,
    to: 'html',
    browser: true,
    check: (out, detail) => {
      // a deck is one self-contained file
      expect(detail.format).toBe('html')
      expect(text(out).slice(0, 15).toLowerCase()).toBe('<!doctype html>')
    },
  },
  {
    source: DECK,
    to: 'hyperframes',
    browser: true,
    check: (out) => {
      const html = strFromU8(zip(out.replace(/\.hyperframes$/, '-hyperframes.zip'))['index.html']!)
      expect(html).toContain('data-composition-id')
    },
  },
  {
    source: DECK,
    to: 'zip',
    browser: true,
    check: (out, detail) => {
      // a deck's zip is its slides as pictures, as Slides exports it
      expect(detail.pages).toBe(5)
      const files = Object.entries(zip(out))
      expect(files).toHaveLength(5)
      for (const [, png] of files) expect(strFromU8(png.subarray(1, 4))).toBe('PNG')
    },
  },
  // a deck as a Remotion project, under the dialog's name (docs/spec/video.md, 13)
  ...(['glad', 'pptx', 'pptm', 'ppsx', 'potx'] as const).map((from): Row => ({
    source: from === 'glad' ? MATRIX_DECK_GLAD : DECK,
    ...(from === 'glad' || from === 'pptx' ? {} : { alias: from, deckForm: true as const }),
    to: 'remotion',
    browser: true,
    check: (out, detail) => {
      expect(detail.format).toContain('Remotion project')
      const files = zip(out.replace(/\.remotion$/, '-remotion.zip'))
      expect(Object.keys(files)).toContain('package.json')
    },
  })),
  // Slides' project file, in Node (conversions.md, Headless exports, Designs and decks)
  ...(['pptx', 'pptm', 'ppsx', 'potx'] as const).map((form): Row => ({
    source: DECK,
    ...(form === 'pptx' ? {} : { alias: form, deckForm: true as const }),
    to: 'glad',
    check: async (out, detail) => {
      const doc = await readGladFile(out)
      expect([doc.kind, doc.pages.length]).toEqual(['deck', 5])
      expect(detail).toMatchObject({ format: 'glad', pages: 5 })
    },
  })),
  // a deck as a website or a video, in Node (conversions.md, 14)
  ...TURNS.flatMap((to) => [
    { source: MATRIX_DECK_GLAD, to, check: matrixTurn(to) } satisfies Row,
    ...(['pptx', 'pptm', 'ppsx', 'potx'] as const).map((form): Row => ({
      source: DECK,
      ...(form === 'pptx' ? {} : { alias: form, deckForm: true as const }),
      to,
      check: matrixTurn(to),
    })),
  ]),
  // a video as a deck, in Node (video.md, Videos as presentations)
  {
    source: CAPTIONED_GLAD,
    to: 'deck',
    check: async (out, _, warnings) => {
      const doc = await readGladFile(out.replace(/\.\w+$/, '-deck.glad'))
      expect(doc.kind).toBe('deck')
      expect(doc.pages[0].timeline.segments).toEqual([{ start: 0 }])
      expect(warnings.map(({ code }) => code)).toContain('video_parts_dropped')
    },
  },
  // Slides' handouts and a website's Astro and Hugo projects (SL2, AB13), under the dialog's names
  ...(
    [
      [MATRIX_DECK_GLAD, 1],
      [DECK, 5],
    ] as const
  ).map(([source, slides]): Row => ({
    source,
    to: 'handouts',
    browser: true,
    check: (out, detail) => {
      expect(detail).toMatchObject({ format: 'handouts (docx)', slides })
      const d = docx(out.replace(/\.handouts$/, '-handouts.docx'))
      expect([d.tables, d.media]).toEqual([1, slides])
      expect(d.text).toContain(`Slide ${slides}`)
    },
  })),
  {
    source: MATRIX_SITE_GLAD,
    to: 'astro',
    browser: true,
    check: (out) => {
      const files = zip(out.replace(/\.astro$/, '-astro.zip'))
      expect(strFromU8(files['package.json']!)).toContain('"astro"')
      expect(Object.keys(files).some((n) => /^src\/pages\/.+\.astro$/.test(n))).toBe(true)
    },
  },
  {
    source: MATRIX_SITE_GLAD,
    to: 'hugo',
    browser: true,
    check: (out) => {
      const files = zip(out.replace(/\.hugo$/, '-hugo.zip'))
      expect(Object.keys(files)).toEqual(expect.arrayContaining(['hugo.toml', 'content/_index.md']))
    },
  },
  {
    // a video's Remotion project (video.md, 13)
    source: MATRIX_VIDEO_GLAD,
    to: 'remotion',
    browser: true,
    check: (out, detail) => {
      expect(detail.format).toContain('Remotion project (zip)')
      const files = zip(out.replace(/\.remotion$/, '-remotion.zip'))
      expect(strFromU8(files['package.json']!)).toContain('"remotion"')
      expect(Object.keys(files)).toContain('README.md')
    },
  },
  // the PDF editor's Add files layout, in the local browser (conversions.md, Headless exports,
  // PDF editor): the pages are pictures of the laid-out text
  ...(['md', 'markdown', 'html', 'htm', 'txt'] as const).map((from): Row => ({
    source: fx(
      from === 'txt' ? 'matrix.txt' : from.startsWith('htm') ? 'matrix.html' : 'matrix.md',
    ),
    ...(from === 'markdown' || from === 'htm' ? { alias: from } : {}),
    to: 'pdf',
    browser: true,
    check: async (out, detail) => {
      const { pages } = await pdfText(out)
      // the HTML's second heading starts a page
      expect(pages).toBe(from.startsWith('htm') ? 2 : 1)
      expect(detail.pages).toBe(pages)
      // the first page has the text drawn on it: dark pixels, not a blank page
      const png = out.replace(/\.pdf$/, '-page.png')
      const r = await run(['convert', out, '--to', 'png', '--scale', '1', '--out', png])
      expect(r.code, r.stdout).toBe(0)
      const first = PNG.sync.read(readFileSync(pages > 1 ? png.replace(/\.png$/, '-01.png') : png))
      let dark = 0
      for (let i = 0; i < first.data.length; i += 4) if (first.data[i]! < 128) dark++
      expect(dark).toBeGreaterThan(500)
    },
  })),
  // Images → PDF: one page the size of the picture (16 × 12 px at 96 dpi = 12 × 9 pt)
  ...(
    [
      ['png', fx('viewers/photo.png')],
      ['jpg', fx('viewers/photo.jpg')],
      ['jpeg', fx('viewers/photo.jpg')],
      ['webp', fx('viewers/photo.webp')],
      ['bmp', fx('viewers/photo.bmp')],
      ['gif', fx('viewers/anim.gif')],
      ['tif', TIF],
      ['tiff', TIF],
      ['psd', repo('packages/image-editor/tests/fixtures/layers.psd')],
      ['tga', MATRIX_TGA],
    ] as const
  ).map(([from, source]): Row => ({
    source,
    ...(extname(source) === `.${from}` ? {} : { alias: from }),
    to: 'pdf',
    // the browser decodes JPEG (when PDFium does not embed it), WebP and BMP
    ...(['webp', 'bmp'].includes(from) ? { browser: true as const } : {}),
    check: async (out, detail) => {
      expect((await pdfText(out)).pages).toBe(1)
      if (source.includes('photo.')) expect([detail.width, detail.height]).toEqual([16, 12])
      else expect(detail.width).toBeGreaterThan(0)
    },
  })),
  // the Convert tab's page pictures and text, with PDFium in Node
  {
    source: fx('matrix.pdf'),
    to: 'png',
    check: (out, detail) => {
      // two pages: <stem>-NN.png beside the output, at 2 × 72 dpi
      expect(detail).toMatchObject({ pages: 2, dpi: 144 })
      for (const n of ['01', '02']) {
        const png = PNG.sync.read(readFileSync(out.replace(/\.png$/, `-${n}.png`)))
        expect(png.width).toBeGreaterThan(1000)
      }
    },
  },
  {
    source: fx('matrix.pdf'),
    to: 'jpg',
    browser: true,
    check: (out, detail) => {
      expect(detail).toMatchObject({ pages: 2, quality: 92 })
      isJpeg(out.replace(/\.jpg$/, '-02.jpg'))
    },
  },
  {
    source: fx('matrix.pdf'),
    to: 'zip',
    check: (out) => {
      expect(zipNames(out)).toEqual(['matrix-1.png', 'matrix-2.png'])
      expect([...zip(out)['matrix-1.png']!.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47])
    },
  },
  {
    source: fx('matrix.pdf'),
    to: 'txt',
    check: (out, detail) => {
      expect(detail.pages).toBe(2)
      const pages = text(out).split('\f')
      expect(pages).toHaveLength(2)
      expect(pages[0]).toContain('Conversion Matrix')
      expect(pages[1]).toContain('Second Page')
    },
  },
  // Code & Text's Save As (conversions.md, 5): the output parses, the records are there
  ...Object.entries(DATA_EXPORTS.routes).flatMap(([from, tos]) =>
    tos.map((to): Row => ({
      source: fx(DATA_SOURCES[from]!),
      ...(from === 'yml' ? { alias: 'yml' } : {}),
      to,
      check: (out) => dataParses(text(out), to),
    })),
  ),
]

const routeOf = (row: { source: string; alias?: string; to: string }) =>
  `${row.alias ?? /\.([^.]+)$/.exec(row.source)![1]!}→${row.to}`

const dir = tempDir()
beforeAll(async () => {
  copyFileSync(fx('matrix.pdf'), MATRIX_AI)
  const design = JSON.parse(text(fx('matrix.glad.json')))
  await writeGladFile(MATRIX_GLAD, design)
  await writeGladFile(MATRIX_DECK_GLAD, { ...design, kind: 'deck' })
  await writeGladFile(MATRIX_SITE_GLAD, { ...design, kind: 'site' })
  await writeGladFile(MATRIX_VIDEO_GLAD, { ...design, kind: 'video' })
  await writeGladFile(CAPTIONED_GLAD, {
    ...design,
    kind: 'video',
    captions: { cues: [{ id: 'c1', start: 200, end: 1500, text: 'A caption' }] },
  })
  const sfnt = new Uint8Array(readFileSync(CARLITO))
  writeFileSync(FONTS.woff!, storedWoff(sfnt))
  for (const to of [...SUBTITLES, 'dfxp'] as (SubtitleFormat | 'dfxp')[])
    writeFileSync(
      join(dir, `subtitles.${to}`),
      convertText(text(fx('matrix.srt')), 'srt', to === 'dfxp' ? 'ttml' : to).text,
    )
  writeFileSync(FONTS.woff2!, await sfntToWoff2(sfnt))
  writeFileSync(FONTS.ttc!, fontCollection(sfnt))
  writeFileSync(FONTS.otc!, fontCollection(sfnt))
  // the Markdown rows run on a copy in `dir` (an allowed root), its picture beside it
  copyFileSync(fx('pic.png'), join(dir, 'pic.png'))
  writeFileSync(
    MATRIX_TGA,
    encodeTga({ width: 4, height: 3, data: new Uint8ClampedArray(48).fill(200) }),
  )
  await ensureDom()
})

/** every subtitle format from every other: the SRT fixture's two cues, their times and italic */
const SUBTITLE_ROWS: Row[] = [...SUBTITLES, 'dfxp'].flatMap((from) =>
  SUBTITLES.filter((to) => to !== from && !`${from} ${to}`.match(/^(?:srt vtt|vtt srt)$/)).map(
    (to) => ({
      source: join(dir, `subtitles.${from}`),
      to,
      check: (out, detail) => {
        const doc = readDocument(text(out), to as SubtitleFormat)
        expect(detail.cues).toBe(2)
        expect(doc.cues.map((cue) => cue.start)).toEqual([1000, 4000])
        expect(plainText(doc.format, doc.cues[0]!.text)).toBe('Conversion Matrix & subtitles')
      },
    }),
  ),
)
ROWS.push(...SUBTITLE_ROWS)

describe('conversion matrix (gladoffice convert)', () => {
  it('every ROUTES pair has a row', () => {
    const all = [ROUTES, DESIGN_EXPORTS.routes, PDF_EXPORTS.routes, DATA_EXPORTS.routes].flatMap(
      (table) => Object.entries(table).flatMap(([from, tos]) => tos.map((to) => `${from}→${to}`)),
    )
    expect(new Set(ROWS.map(routeOf))).toEqual(new Set(all))
  })

  it.each(ROWS.map((row, i) => [routeOf(row), row, i] as const))(
    '%s',
    async (route, row, i) => {
      if (row.browser && !findBrowser()) return
      let source = row.source
      if (row.deckForm)
        source = deckAs(row.alias as Parameters<typeof deckAs>[0], dir, route.replace('→', '-to-'))
      else if (row.alias) {
        source = join(dir, `${route.replace('→', '-to-')}.${row.alias}`)
        copyFileSync(row.source, source)
      }
      // two rows may take one route
      const out = join(dir, `${route.replace('→', '-to-')}-${i}-out.${row.to}`)
      const r = await run(
        ['convert', source, '--to', row.to, '--out', out, ...(row.args ?? []), '--json'],
        { cwd: dir },
      )
      expect(r.code, r.stdout).toBe(0)
      const json = r.json()
      await row.check(out, json.detail ?? {}, json.warnings ?? [])
    },
    60_000,
  )

  it('xlsx→html leaves chart sheets out and keeps a first cell that reads sep=', async () => {
    const chartOut = join(dir, 'chartsheet-out.html')
    const charted = await run(
      [
        'convert',
        repo('fixtures/sheets/21-charts-combo-chartsheet.xlsx'),
        '--to',
        'html',
        '--out',
        chartOut,
        '--json',
      ],
      { cwd: dir },
    )
    expect(charted.code, charted.stdout).toBe(0)
    expect(text(chartOut)).not.toContain('<h2>Chart sheet</h2>')
    expect(text(chartOut).match(/<table>/g)).toHaveLength(charted.json().detail.sheets)

    const table = join(dir, 'sep.json')
    writeFileSync(table, JSON.stringify([['sep=;'], ['Widget']]))
    const book = join(dir, 'sep.xlsx')
    expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', book])).code).toBe(0)
    const out = join(dir, 'sep.html')
    expect((await run(['convert', book, '--to', 'html', '--out', out], { cwd: dir })).code).toBe(0)
    expect(text(out)).toContain('<tr><td>sep=;</td></tr><tr><td>Widget</td></tr>')
  }, 60_000)

  it('xlsx→html leaves hidden rows and columns out, and csv and json keep them', async () => {
    const table = join(dir, 'salary-table.json')
    writeFileSync(
      table,
      JSON.stringify([
        ['Name', 'Salary', 'Team'],
        ['Ann', 111, 'North'],
        ['Secret', 222, 'South'],
        ['Bob', 333, 'West'],
      ]),
    )
    const book = join(dir, 'salaries.xlsx')
    expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', book])).code).toBe(0)
    const ops = join(dir, 'hide.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'setRowsHidden', row: 3, hidden: true },
        { op: 'setColsHidden', column: 'B', hidden: true },
      ]),
    )
    const applied = await run(['sheet', 'apply', book, '--ops', ops, '--json'])
    expect(applied.code, applied.stdout).toBe(0)
    const converted = async (to: string) => {
      const out = join(dir, `salaries.${to}`)
      expect((await run(['convert', book, '--to', to, '--out', out], { cwd: dir })).code).toBe(0)
      return text(out)
    }
    expect(await converted('html')).toContain(
      '<table><tr><td>Name</td><td>Team</td></tr><tr><td>Ann</td><td>North</td></tr>' +
        '<tr><td>Bob</td><td>West</td></tr></table>',
    )
    expect(await converted('csv')).toContain('Secret,222,South')
    expect(await converted('json')).toContain('"Salary": 222')
  }, 60_000)

  it('a refused route names the command that makes it', async () => {
    const refused = async (source: string, to: string) => {
      const r = await run(['convert', source, '--to', to, '--json'], { cwd: dir })
      expect(r.code).toBe(1)
      expect(r.json().code).toBe('unsupported')
      return r.json().suggestion as string
    }
    expect(await refused(fx('matrix.html'), 'docx')).toContain(
      'gladoffice create --type docx --from matrix.html',
    )
    // a dedicated command that makes the target (exports/dedicated.ts)
    expect(await refused(fx('matrix.docx'), 'png')).toContain('gladoffice render matrix.docx')
    // docx and xlsx write PDF headless (exports/office.ts); other sources point to the app
    expect(await refused(fx('matrix.ods'), 'pdf')).toContain('GladOffice app')
    expect(await refused(fx('matrix.docx'), 'odt')).toContain('detail.supported')
    // a design without captions has no subtitle file
    const r = await run(['convert', MATRIX_GLAD, '--to', 'srt', '--json'], { cwd: dir })
    expect(r.json().code).toBe('target_not_found')
    expect(existsSync(MATRIX_GLAD.replace(/\.glad$/, '.srt'))).toBe(false)
  })

  it("data round trips through convert as through Code & Text's Save As", async () => {
    const json = JSON.parse(text(fx('matrix.json')))
    const convert = async (source: string, to: string) => {
      const out = join(dir, `round-${extname(source).slice(1)}-to.${to}`)
      const r = await run(['convert', source, '--to', to, '--out', out, '--force', '--json'])
      expect(r.code, r.stdout).toBe(0)
      return out
    }
    for (const via of ['yaml', 'toml'])
      expect(
        JSON.parse(text(await convert(await convert(fx('matrix.json'), via), 'json'))),
      ).toEqual(json)
    // CSV in gives typed records; XML gives its elements as text
    expect(JSON.parse(text(await convert(fx('matrix.tsv'), 'json')))).toEqual(json.items)
    expect(JSON.parse(text(await convert(fx('matrix-data.xml'), 'json')))).toEqual({
      items: {
        item: [
          { Item: 'Widget', Qty: '42', Price: '3.5' },
          { Item: 'Gadget, large', Qty: '7', Price: '12' },
        ],
      },
    })
    // data the target cannot hold writes nothing and says why, as Save As does
    const list = join(dir, 'list.json')
    writeFileSync(list, '[1, 2]')
    const r = await run(['convert', list, '--to', 'toml', '--json'])
    expect(r.code).not.toBe(0)
    expect(r.json().message).toContain('TOML needs an object at the top level')
    expect(existsSync(join(dir, 'list.toml'))).toBe(false)
  })

  it("the CLI's design PDF is the app's own export", () => {
    // editors/design.md, PDF and print page size: the app's export is the one page-size rule,
    // so a design's or deck's PDF is never an in-process route of the CLI's own
    expect(ROUTES.glad ?? []).not.toContain('pdf')
    expect(ROUTES.pptx ?? []).not.toContain('pdf')
    expect(DESIGN_EXPORTS.routes.glad).toContain('pdf')
    expect(DESIGN_EXPORTS.routes.pptx).toContain('pdf')
  })
})
