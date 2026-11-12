// SPDX-License-Identifier: Apache-2.0
// Independent checks of a conversion's output (docs/spec/conversions.md; e2e/web/
// conversion-matrix.spec.ts): the file is read here, in Node, without the app's own code,
// and what a reader would see (pages, headings, a table cell, pictures) is compared with
// what the case expects. OOXML schema validation runs where xmllint is installed.
import { readFile } from 'node:fs/promises'
import { expect } from '@playwright/test'
import JSZip from 'jszip'

/** What an output must hold; every field is optional. */
export interface Expect {
  /** the file's format: decides how it is read */
  format: Format
  /** text that must appear (case-insensitive) */
  text?: string[]
  /** text that must not appear (a regular expression on the extracted text) */
  noText?: RegExp
  /** pages of a PDF, slides of a deck, entries of a ZIP, sheets of a workbook */
  count?: number
  /** at least this many pictures */
  pictures?: number
  /** at least one table */
  table?: boolean
  /** a PDF's first page or a PNG: portrait (taller than wide) or landscape */
  orientation?: 'portrait' | 'landscape'
  /** a native chart part survives (pptx) */
  chart?: boolean
  /** a check of the parsed value of JSON output */
  json?: (value: unknown) => void
}

export type Format =
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'odt'
  | 'ods'
  | 'odp'
  | 'cfb' // doc, xls, ppt: the OLE2 compound file
  | 'rtf'
  | 'pdf'
  | 'epub'
  | 'zip'
  | 'png'
  | 'mp4'
  | 'html'
  | 'text' // md, txt, csv, tsv, yaml, toml, xml, srt, vtt
  | 'json'

/** What was read from a file: compared with `Expect`, and logged when a check fails. */
interface Facts {
  text: string
  count?: number
  pictures?: number
  tables?: number
  width?: number
  height?: number
  charts?: number
  json?: unknown
  schemaProblems?: string[]
}

const xmlText = (xml: string) =>
  xml
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()

const PICTURE = /\.(png|jpe?g|gif|bmp|tiff?|webp|emf|wmf|svg)$/i
const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length

/** Every XML part parses (well-formed); the names of those that do not. */
async function unparsedParts(zip: JSZip): Promise<string[]> {
  const { DOMParser } = await import('@xmldom/xmldom')
  const bad: string[] = []
  for (const name of Object.keys(zip.files)) {
    if (zip.files[name]!.dir || !/\.(xml|rels|opf|ncx|xhtml)$/.test(name)) continue
    const xml = await zip.file(name)!.async('string')
    let ok = true
    new DOMParser({
      onError: (level) => {
        if (level !== 'warning') ok = false
      },
    }).parseFromString(xml, 'text/xml')
    if (!ok) bad.push(name)
  }
  return bad
}

/** Schema problems of an OOXML package, where xmllint is installed (else none checked). */
async function schemaProblems(bytes: Uint8Array): Promise<string[] | undefined> {
  const tool = (await import('../../../tools/ooxml-validate/validate-pptx.mjs')) as {
    xmllintAvailable(): boolean
    validateOoxml(input: Uint8Array): Promise<{ part: string; message: string }[]>
  }
  if (!tool.xmllintAvailable()) return undefined
  return (await tool.validateOoxml(bytes)).map((p) => `${p.part}: ${p.message}`)
}

async function ooxmlFacts(bytes: Uint8Array, format: 'docx' | 'xlsx' | 'pptx'): Promise<Facts> {
  const zip = await JSZip.loadAsync(bytes)
  const bad = await unparsedParts(zip)
  expect(bad, 'every XML part parses').toEqual([])
  const names = Object.keys(zip.files)
  const read = async (name: string) => (await zip.file(name)?.async('string')) ?? ''
  const facts: Facts = { text: '', schemaProblems: await schemaProblems(bytes) }
  if (format === 'docx') {
    const doc = await read('word/document.xml')
    facts.text = xmlText(doc)
    facts.tables = count(doc, /<w:tbl>/g)
    facts.pictures = names.filter((n) => n.startsWith('word/media/') && PICTURE.test(n)).length
  } else if (format === 'xlsx') {
    const sheets = [...(await read('xl/workbook.xml')).matchAll(/<sheet [^>]*\/>/g)]
    facts.count = sheets.length
    const parts = names.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    facts.text = (
      await Promise.all(
        [read('xl/sharedStrings.xml'), ...parts.map(read)].map(async (x) => xmlText(await x)),
      )
    ).join(' ')
  } else {
    const slides = names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    const xml = (await Promise.all(slides.map(read))).join('')
    facts.count = slides.length
    facts.text = xmlText(xml)
    facts.pictures = names.filter((n) => n.startsWith('ppt/media/') && PICTURE.test(n)).length
    facts.tables = count(xml, /<a:tbl>/g)
    facts.charts = names.filter((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n)).length
  }
  return facts
}

async function odfFacts(bytes: Uint8Array, format: 'odt' | 'ods' | 'odp'): Promise<Facts> {
  const zip = await JSZip.loadAsync(bytes)
  expect(Object.keys(zip.files)[0], 'mimetype comes first').toBe('mimetype')
  expect(await zip.file('mimetype')!.async('string')).toBe(
    `application/vnd.oasis.opendocument.${{ odt: 'text', ods: 'spreadsheet', odp: 'presentation' }[format]}`,
  )
  expect(await unparsedParts(zip), 'every XML part parses').toEqual([])
  const content = (await zip.file('content.xml')?.async('string')) ?? ''
  return {
    text: xmlText(content),
    tables: count(content, /<table:table /g),
    pictures: count(content, /<draw:image /g),
    count:
      format === 'odp'
        ? count(content, /<draw:page /g)
        : format === 'ods'
          ? count(content, /<table:table /g)
          : undefined,
  }
}

async function pdfFacts(bytes: Uint8Array): Promise<Facts> {
  expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe('%PDF-')
  const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, verbosity: 0 })
  try {
    const doc = await task.promise
    const pages: string[] = []
    let pictures = 0
    let size: [number, number] = [0, 0]
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      if (i === 1) {
        const view = page.getViewport({ scale: 1 })
        size = [view.width, view.height]
      }
      const content = await page.getTextContent()
      pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '))
      const ops = await page.getOperatorList()
      pictures += ops.fnArray.filter(
        (f) => f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject,
      ).length
      page.cleanup()
    }
    return { text: pages.join(' '), count: doc.numPages, pictures, width: size[0], height: size[1] }
  } finally {
    await task.destroy()
  }
}

async function epubFacts(bytes: Uint8Array): Promise<Facts> {
  // the mimetype entry first and stored (OCF): its name at 30, its data at 38
  expect(Buffer.from(bytes.subarray(30, 58)).toString('latin1')).toBe(
    'mimetypeapplication/epub+zip',
  )
  expect(new DataView(bytes.buffer, bytes.byteOffset).getUint16(8, true), 'stored').toBe(0)
  const zip = await JSZip.loadAsync(bytes)
  const container = (await zip.file('META-INF/container.xml')?.async('string')) ?? ''
  const opfPath = /full-path="([^"]+)"/.exec(container)?.[1]
  expect(opfPath, 'container.xml names the OPF').toBeTruthy()
  const opf = (await zip.file(opfPath!)?.async('string')) ?? ''
  expect(await unparsedParts(zip), 'every XML part parses').toEqual([])
  const base = opfPath!.replace(/[^/]*$/, '')
  const manifest = new Map(
    [...opf.matchAll(/<item [^>]*\/>/g)].map((m) => [
      /id="([^"]+)"/.exec(m[0])![1]!,
      /href="([^"]+)"/.exec(m[0])![1]!,
    ]),
  )
  const spine = [...opf.matchAll(/<itemref [^>]*idref="([^"]+)"/g)].map((m) => m[1]!)
  expect(spine.length, 'the spine has chapters').toBeGreaterThan(0)
  let html = ''
  for (const id of spine) {
    const file = zip.file(base + decodeURIComponent(manifest.get(id) ?? ''))
    expect(file, `spine item ${id} exists`).toBeTruthy()
    html += await file!.async('string')
  }
  return {
    text: xmlText(html),
    count: spine.length,
    tables: count(html, /<table/g),
    pictures: [...manifest.values()].filter((href) => PICTURE.test(href)).length,
  }
}

function pngSize(bytes: Uint8Array): { width: number; height: number } {
  expect(Buffer.from(bytes.subarray(1, 4)).toString('latin1'), 'a PNG').toBe('PNG')
  const view = new DataView(bytes.buffer, bytes.byteOffset)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

async function zipFacts(bytes: Uint8Array): Promise<Facts> {
  const zip = await JSZip.loadAsync(bytes)
  const entries = Object.keys(zip.files).filter((n) => !zip.files[n]!.dir)
  let text = entries.join(' ')
  let pictures = 0
  for (const name of entries) {
    const data = await zip.file(name)!.async('uint8array')
    if (/\.png$/i.test(name)) pngSize(data)
    if (/\.pdf$/i.test(name)) text += ` [${name}: ${(await pdfFacts(data)).count} page]`
    if (/\.html$/i.test(name)) text += ' ' + xmlText(new TextDecoder().decode(data))
    if (/^assets\//.test(name) && PICTURE.test(name)) pictures++
  }
  return {
    text,
    count: entries.filter((n) => !/^(assets|fonts|css|js)\//.test(n)).length,
    pictures,
  }
}

function htmlFacts(html: string): Facts {
  return {
    text: xmlText(html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '')),
    tables: count(html, /<table/g),
    pictures: count(html, /<img /g),
  }
}

/** Read `path` as `format`, independently of the app. */
export async function readFacts(path: string, format: Format): Promise<Facts> {
  const bytes = new Uint8Array(await readFile(path))
  expect(bytes.length, 'the file is not empty').toBeGreaterThan(0)
  const text = () => new TextDecoder().decode(bytes)
  switch (format) {
    case 'docx':
    case 'xlsx':
    case 'pptx':
      return ooxmlFacts(bytes, format)
    case 'odt':
    case 'ods':
    case 'odp':
      return odfFacts(bytes, format)
    case 'cfb':
      expect([...bytes.subarray(0, 8)]).toEqual([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
      return { text: '' }
    case 'rtf': {
      const raw = Buffer.from(bytes).toString('latin1')
      expect(raw.startsWith('{\\rtf')).toBe(true)
      return {
        text: raw.replace(/[0-9a-f\s]{64,}/g, ' ').replace(/\\[a-z]+-?\d* ?|[{}]/g, ' '),
        pictures: count(raw, /\\pict/g),
        tables: count(raw, /\\trowd/g),
      }
    }
    case 'pdf':
      return pdfFacts(bytes)
    case 'epub':
      return epubFacts(bytes)
    case 'zip':
      return zipFacts(bytes)
    case 'png':
      return { text: '', ...pngSize(bytes) }
    case 'mp4':
      // an ISO media file: the ftyp box first
      expect(Buffer.from(bytes.subarray(4, 8)).toString('latin1')).toBe('ftyp')
      return { text: '' }
    case 'html':
      return htmlFacts(text())
    case 'json':
      return { text: text(), json: JSON.parse(text()) }
    case 'text':
      return {
        text: text(),
        tables: count(text(), /^\|.*\|$/gm) ? 1 : 0,
        pictures: count(text(), /!\[[^\]]*\]\(/g),
      }
  }
}

/** Check `path` against what the case expects; returns the facts read. */
export async function checkOutput(path: string, want: Expect): Promise<Facts> {
  const facts = await readFacts(path, want.format)
  const summary = JSON.stringify({ ...facts, text: facts.text.slice(0, 300) })
  if (facts.schemaProblems) expect(facts.schemaProblems, `OOXML schema: ${summary}`).toEqual([])
  for (const text of want.text ?? [])
    expect(facts.text.toLowerCase(), `holds "${text}"`).toContain(text.toLowerCase())
  if (want.noText) expect(facts.text).not.toMatch(want.noText)
  if (want.count !== undefined) expect(facts.count, `count: ${summary}`).toBe(want.count)
  if (want.pictures !== undefined)
    expect(facts.pictures ?? 0, `pictures: ${summary}`).toBeGreaterThanOrEqual(want.pictures)
  if (want.table) expect(facts.tables ?? 0, `a table: ${summary}`).toBeGreaterThan(0)
  if (want.chart) expect(facts.charts ?? 0, `a native chart: ${summary}`).toBeGreaterThan(0)
  if (want.orientation) {
    const [w, h] = [facts.width ?? 0, facts.height ?? 0]
    expect(want.orientation === 'portrait' ? h > w : w > h, `${w} × ${h}`).toBe(true)
  }
  if (want.json) want.json(facts.json)
  return facts
}
