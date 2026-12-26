// SPDX-License-Identifier: Apache-2.0
// What the overflow walk opens (docs/testing/overflow.md, Surfaces and Long content): the UI
// sweep's samples, the selections that bring further controls, and files whose names (sheets,
// layers, tracks, bookmarks, authors, form fields …) are long.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import JSZip from 'jszip'
import { PDFDocument } from 'pdf-lib'
import type { Root } from '../sweep/clicker'
import { openSample, sweptKinds } from '../sweep/samples'
import { gladBytes } from './glad-file'
import { dropFile, editor, featureVideo, repoRoot, type Kind } from './helpers'
import type { State } from './overflow-walk'

const read = (path: string) => readFileSync(join(repoRoot, path))
const matrix = (name: string) => read(`e2e/fixtures/conversion-matrix/${name}`)

const click = (name: string, selector: string): State => ({
  name,
  go: async (_page: Page, root: Root) => {
    await root.frame.locator(selector).first().click({ timeout: 8000, force: true })
  },
})
const element = (type: string) =>
  click(
    `${type} selected`,
    `[data-artboard-page]:not([data-page-thumb] *) [data-el-type="${type}"]`,
  )
const states: Partial<Record<string, State[]>> = {
  docs: [
    click('in a table', '.editor-scroll .tiptap table td'),
    click('picture selected', '.editor-scroll .tiptap .doc-img-wrap img'),
  ],
  slides: [element('text'), element('chart')],
  design: [element('text'), element('shape'), element('image')],
}

export interface Target {
  id: string
  kind: Kind
  states: State[]
  open: (page: Page) => Promise<void>
}

const link = (page: Page, type: string, kind: Kind) =>
  page.goto(`/#/new/${type}`).then(() => editor(page, kind).then(() => undefined))

const picture = `data:image/png;base64,${matrix('pic.png').toString('base64')}`
/** the conversion-matrix design with a picture beside its text and shape */
const design = (name?: string) => {
  const doc = JSON.parse(matrix('matrix.glad.json').toString('utf8')) as {
    name: string
    pages: { name?: string; elements: Record<string, unknown>[] }[]
  }
  doc.pages[0]!.elements.push({
    id: 'photo',
    type: 'image',
    x: 420,
    y: 300,
    width: 240,
    height: 200,
    src: picture,
  })
  if (name) {
    doc.name = name
    for (const page of doc.pages) {
      page.name = name
      for (const el of page.elements) el.name = name
    }
  }
  return gladBytes(doc)
}

/** every editor and viewer, and the design editor's website and video */
export function targets(): Target[] {
  const all: Target[] = sweptKinds('').map((kind) => ({
    id: kind,
    kind,
    states: states[kind] ?? [],
    open: async (page) => {
      if (kind === 'docs') {
        await page.goto('/')
        await dropFile(page, 'sample.docx', read('fixtures/generated/kitchen-sink.docx'), '')
        await editor(page, kind)
      } else if (kind === 'design') {
        await page.goto('/')
        await dropFile(page, 'sample.glad', design(), '')
        await editor(page, kind)
      } else await openSample(page, kind)
    },
  }))
  const site = { id: 'website', kind: 'design' as const, states: [element('text')] }
  all.push({ ...site, open: (page) => link(page, 'site', 'design') })
  if (featureVideo)
    all.push({ ...site, id: 'movie', open: (page) => link(page, 'video', 'design') })
  return all
}

/** `text` cut to a format's own limit, without a space at its end */
const upTo = (text: string, most: number) => text.slice(0, most).trim()

async function edited(bytes: Buffer, edit: (zip: JSZip) => Promise<void>): Promise<Buffer> {
  const zip = await JSZip.loadAsync(bytes)
  await edit(zip)
  return zip.generateAsync({ type: 'nodebuffer' })
}
async function change(zip: JSZip, path: string, edit: (text: string) => string): Promise<void> {
  const before = await zip.file(path)!.async('string')
  const after = edit(before)
  if (after === before) throw new Error(`${path}: nothing changed`)
  zip.file(path, after)
}
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

const longDocx = (text: string) =>
  edited(read('fixtures/generated/kitchen-sink.docx'), async (zip) => {
    await change(zip, 'word/document.xml', (xml) =>
      xml.replace(
        /<w:body>/,
        // Word's bookmark names hold 40 characters and no space
        `<w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:bookmarkStart w:id="90" w:name="${upTo(text.replaceAll(' ', '_'), 40)}"/>` +
          `<w:commentRangeStart w:id="7"/><w:r><w:t>${text}</w:t></w:r><w:commentRangeEnd w:id="7"/><w:bookmarkEnd w:id="90"/><w:r><w:commentReference w:id="7"/></w:r></w:p>` +
          `<w:p><w:pPr><w:pStyle w:val="LongStyle"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${upTo(text, 60)}" w:hAnsi="${upTo(text, 60)}"/></w:rPr><w:t>In a style and a font with a long name</w:t></w:r></w:p>`,
      ),
    )
    await change(zip, 'word/styles.xml', (xml) =>
      xml.replace(
        '</w:styles>',
        `<w:style w:type="paragraph" w:customStyle="1" w:styleId="LongStyle"><w:name w:val="${text}"/><w:qFormat/></w:style></w:styles>`,
      ),
    )
    zip.file(
      'word/comments.xml',
      `<?xml version="1.0" encoding="UTF-8"?><w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:comment w:id="7" w:author="${text}" w:date="2026-12-01T10:00:00Z" w:initials="LN"><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:comment></w:comments>`,
    )
    await change(zip, 'word/_rels/document.xml.rels', (xml) =>
      xml.replace(
        '</Relationships>',
        `<Relationship Id="rIdLong" Type="${OFFICE}/comments" Target="comments.xml"/></Relationships>`,
      ),
    )
    await change(zip, '[Content_Types].xml', (xml) =>
      xml.replace(
        '</Types>',
        '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/></Types>',
      ),
    )
  })

const longXlsx = (text: string) =>
  edited(matrix('matrix.xlsx'), async (zip) => {
    // Excel's sheet names hold 31 characters, its defined names no space
    const sheet = upTo(text, 31)
    await change(zip, 'xl/workbook.xml', (xml) =>
      xml
        .replace('<sheet name="matrix"', `<sheet name="${sheet}"`)
        .replace(
          '</sheets>',
          `</sheets><definedNames><definedName name="${text.replaceAll(' ', '_')}">'${sheet}'!$A$1:$B$2</definedName></definedNames>`,
        ),
    )
  })

const longPptx = (text: string) =>
  edited(read('fixtures/generated/chart-deck.pptx'), async (zip) => {
    await change(zip, 'ppt/slides/slide1.xml', (xml) =>
      xml.replace(/name="(TextBox 2|Chart 3)"/g, `name="${text}"`),
    )
    await change(zip, 'ppt/presentation.xml', (xml) =>
      xml.replace(
        '</p:presentation>',
        `<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"><p14:section name="${text}" id="{6F1B0A53-0E5C-4E0D-9A8E-1C2D3E4F5A6B}"><p14:sldIdLst><p14:sldId id="256"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst></p:presentation>`,
      ),
    )
  })

async function longPdf(text: string): Promise<Buffer> {
  const pdf = await PDFDocument.create()
  const page = pdf.addPage([595, 842])
  const form = pdf.getForm()
  form.createTextField(text).addToPage(page, { x: 60, y: 700, width: 200, height: 24 })
  form.createCheckBox(`${text} 2`).addToPage(page, { x: 60, y: 640, width: 18, height: 18 })
  pdf.setTitle(text)
  pdf.setAuthor(text)
  return Buffer.from(await pdf.save())
}

const longMusic = (text: string) => {
  // a score's own limit for the names of its tracks and sections
  const name = upTo(text, 80)
  const song = JSON.parse(read('fixtures/music/morning-light.gladmusic').toString('utf8')) as {
    meta: { title: string }
    tracks: { name: string }[]
    sections: { name: string }[]
  }
  song.meta.title = name
  for (const named of [...song.tracks, ...song.sections]) named.name = name
  return Buffer.from(JSON.stringify(song))
}

const swap = (name: string, pairs: [string, string][]) => {
  let text = matrix(name).toString('utf8')
  for (const [from, to] of pairs) {
    if (!text.includes(from)) throw new Error(`${name}: no ${from}`)
    text = text.replaceAll(from, to)
  }
  return Buffer.from(text)
}

/** per kind, the file whose names are long; the file name itself is long in every kind */
export const longFiles: {
  id: string
  kind: Kind
  extension: string
  bytes: (text: string) => Buffer | Promise<Buffer>
}[] = [
  { id: 'docs', kind: 'docs', extension: 'docx', bytes: longDocx },
  { id: 'sheets', kind: 'sheets', extension: 'xlsx', bytes: longXlsx },
  { id: 'slides', kind: 'slides', extension: 'pptx', bytes: longPptx },
  { id: 'design', kind: 'design', extension: 'glad', bytes: design },
  { id: 'pdf', kind: 'pdf', extension: 'pdf', bytes: longPdf },
  { id: 'music', kind: 'music', extension: 'gladmusic', bytes: longMusic },
  { id: 'image', kind: 'image', extension: 'png', bytes: () => matrix('viewers/photo.png') },
  { id: 'audio', kind: 'audio', extension: 'wav', bytes: () => matrix('viewers/tone.wav') },
  {
    id: 'code',
    kind: 'code',
    extension: 'md',
    bytes: (text) => Buffer.from(`# ${text}\n\n## ${text}\n\nText.\n`),
  },
  {
    id: 'email',
    kind: 'email',
    extension: 'eml',
    bytes: (text) =>
      swap('viewers/mail.eml', [
        ['Ada Sender', text],
        ['Bo Receiver', text],
        ['=?UTF-8?B?UXVhcnRlcmx5IGNhZsOpIHJlcG9ydA==?=', text],
        ['notes.txt', `${text}.txt`],
      ]),
  },
  {
    id: 'calendar',
    kind: 'calendar',
    extension: 'ics',
    bytes: (text) =>
      swap('matrix.ics', [
        ['Matrix Review', text],
        ['Room 4', text],
      ]),
  },
  {
    id: 'ebook',
    kind: 'ebook',
    extension: 'epub',
    bytes: (text) =>
      edited(matrix('matrix.epub'), async (zip) => {
        await change(zip, 'OEBPS/nav.xhtml', (xml) => xml.replace('Chapter One', text))
        await change(zip, 'OEBPS/content.opf', (xml) =>
          xml.replace(/(<dc:title[^>]*>)[^<]*/, `$1${text}`),
        )
      }),
  },
  {
    id: 'archive',
    kind: 'archive',
    extension: 'zip',
    bytes: (text) => {
      const zip = new JSZip()
      zip.file(`${text}/${text}.txt`, 'a')
      zip.file(`${text}.txt`, 'b')
      return zip.generateAsync({ type: 'nodebuffer' })
    },
  },
]
