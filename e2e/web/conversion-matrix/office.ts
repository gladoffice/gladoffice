// SPDX-License-Identifier: Apache-2.0
// The conversion matrix, office section (docs/spec/conversions.md): Docs, Sheets, Slides,
// Design, PDF and Code & Text, each pair from a real file through the menu a user takes,
// its output checked independently (checks.ts). A representative subset: every family
// and every route (the app's own writers, the office converter, Open with) at least
// once, a heading, a table cell, a picture and the page/slide/sheet count each where the
// format holds them. The full phase-1 run is recorded in the conversion-matrix report.
import { expect, type Page } from '@playwright/test'
import {
  createDocument,
  createImage,
  createPage,
  createShape,
  createText,
} from '../../../packages/artboard/src/utils/factory'
import {
  combine,
  downloads,
  editorOf,
  exportDialog,
  fileMenu,
  fixture,
  open,
  openWith,
  pdfCommand,
  repo,
  saveAs,
  type Kind,
} from './actions'
import type { MatrixCase } from './case'
import { readFileSync } from 'node:fs'
import { GLAD_MIME, gladBytes } from '../glad-file'
import { confirmHtmlExport, dropFile } from '../helpers'

/**
 * Playwright's Linux WebKit has no MediaRecorder, and its VideoEncoder says no codec is
 * supported until a media element has loaded; Export then says it cannot export video
 */
const NO_VIDEO_ENCODER = 'WebKit in Playwright cannot export video (no encoder it reports)'

const DOCX_HEADINGS = repo('fixtures/docs/01-styles-headings.docx')
const DOCX_TABLES = repo('fixtures/docs/03-tables-basic.docx')
const DOCX_PICTURES = repo('fixtures/docs/06-images-inline.docx')
const WORKBOOK = repo('fixtures/sheets/07-multi-sheets-hidden-tabs.xlsx')
const DECK = repo('fixtures/slides/04-tables.pptx')
const CHART_DECK = repo('fixtures/generated/chart-deck.pptx')
const PDF_TEXT = repo('apps/pdf/tests/fixtures/libreoffice-paragraphs.pdf')
const PDF_PAGES = repo('apps/pdf/tests/fixtures/stirling/rotated-pages.pdf')

/** A poster with a heading, a picture and a shape, and a second page. */
function poster(): Buffer {
  const doc = createDocument({ width: 1080, height: 1350, name: 'Poster' })
  doc.kind = 'design'
  doc.pages = [createPage(), createPage()]
  const png = readFileSync(fixture('picture.png')).toString('base64')
  doc.pages[0]!.elements.push(
    createText({ text: 'Design Heading', x: 80, y: 80, width: 900, fontSize: 72 }),
    createImage({ src: `data:image/png;base64,${png}`, x: 80, y: 300, width: 640, height: 400 }),
    createShape({ x: 80, y: 800, width: 400, height: 200 }),
  )
  doc.pages[1]!.elements.push(createText({ text: 'Second page text', x: 80, y: 80, width: 900 }))
  return gladBytes(doc)
}

async function design(page: Page) {
  await dropFile(page, 'Poster.glad', poster(), GLAD_MIME)
  return editorOf(page, 'design')
}

/** Whether this browser decodes HEVC, which HEIC needs (image-editor.md, Formats). */
const decodesHevc = (page: Page) =>
  page.evaluate(async () =>
    typeof VideoDecoder === 'undefined'
      ? false
      : Boolean((await VideoDecoder.isConfigSupported({ codec: 'hvc1.3.E.L30' })).supported),
  )

/** The workbook open, its formulas calculated (Q1 Summary's B2 reads another sheet). */
async function workbook(page: Page) {
  const sheets = await open(page, WORKBOOK, 'sheets')
  await expect
    .poll(
      () =>
        sheets.locator('body').evaluate(() => {
          const api = (
            window as Window & {
              __gladofficeDebug?: {
                univerAPI?: {
                  getActiveWorkbook(): {
                    getActiveSheet(): { getRange(a1: string): { getDisplayValue(): string } }
                  }
                }
              }
            }
          ).__gladofficeDebug?.univerAPI
          return api?.getActiveWorkbook().getActiveSheet().getRange('B2').getDisplayValue() ?? ''
        }),
      { timeout: 60_000 },
    )
    .not.toBe('')
  return sheets
}

const saveAsCase = (
  name: string,
  source: string,
  kind: Kind,
  format: string,
  rest: Omit<MatrixCase, 'name' | 'run'>,
): MatrixCase => ({
  name,
  ...rest,
  run: async (page, info) => saveAs(page, info, await open(page, source, kind), format),
})

export const office: MatrixCase[] = [
  // ---------------------------------------------------------------- Docs
  saveAsCase('Docs: docx → odt', DOCX_PICTURES, 'docs', 'odt', {
    converter: true,
    expect: { format: 'odt', text: ['Inline Pictures'], pictures: 6, table: true },
    reopen: { kind: 'docs', text: 'Inline Pictures' },
  }),
  saveAsCase('Docs: docx → rtf', DOCX_TABLES, 'docs', 'rtf', {
    converter: true,
    expect: { format: 'rtf', text: ['Table Layouts', 'Region'], table: true },
  }),
  saveAsCase('Docs: docx → doc', DOCX_HEADINGS, 'docs', 'doc', {
    converter: true,
    expect: { format: 'cfb' },
    reopen: { kind: 'docs', text: 'Executive summary' },
  }),
  saveAsCase('Docs: docx → md (headings and a table)', DOCX_TABLES, 'docs', 'md', {
    expect: {
      format: 'text',
      text: ['Table Layouts', '# Fixed layout, custom borders, banded rows', 'Region'],
      table: true,
    },
  }),
  saveAsCase('Docs: docx → md (pictures)', DOCX_PICTURES, 'docs', 'md', {
    expect: { format: 'text', text: ['Inline Pictures'], pictures: 8 },
  }),
  saveAsCase('Docs: docx → html (Save As Web Page)', DOCX_PICTURES, 'docs', 'html', {
    expect: { format: 'html', text: ['Inline Pictures'], pictures: 8, table: true },
  }),
  saveAsCase('Docs: docx → txt', DOCX_HEADINGS, 'docs', 'txt', {
    expect: { format: 'text', text: ['Northwind Operations Review 2026', 'Executive summary'] },
  }),
  {
    name: 'Docs: docx → PDF (Export PDF)',
    run: async (page, info) => {
      const docs = await open(page, DOCX_HEADINGS, 'docs')
      return downloads(page, info, docs, () => fileMenu(docs, 'Export PDF'))
    },
    expect: {
      format: 'pdf',
      text: ['Northwind Operations Review 2026', 'Executive summary'],
      count: 2,
    },
    reopen: { kind: 'pdf' },
  },
  {
    name: 'Docs: docx → HTML (Export, single file)',
    run: async (page, info) => {
      const docs = await open(page, DOCX_PICTURES, 'docs')
      return downloads(page, info, docs, async () => {
        await fileMenu(docs, 'Export', 'HTML (single file)')
        await confirmHtmlExport(docs)
      })
    },
    expect: { format: 'html', text: ['Inline Pictures'], pictures: 8, table: true },
  },
  {
    name: 'Docs: docx → EPUB (Export)',
    run: async (page, info) => {
      const docs = await open(page, DOCX_PICTURES, 'docs')
      return downloads(page, info, docs, () => fileMenu(docs, 'Export', 'EPUB (.epub)'))
    },
    expect: { format: 'epub', text: ['Inline Pictures'], pictures: 6, table: true },
    reopen: { kind: 'ebook' },
  },
  {
    name: 'Docs: docx → page pictures (Export Pages as Images)',
    run: async (page, info) => {
      const docs = await open(page, DOCX_HEADINGS, 'docs')
      return downloads(page, info, docs, () => fileMenu(docs, 'Export Pages as Images…'))
    },
    expect: { format: 'zip', count: 2 },
  },
  saveAsCase('Docs: odt → docx', fixture('images.odt'), 'docs', 'docx', {
    converter: true,
    expect: { format: 'docx', text: ['Inline Pictures'], pictures: 6, table: true },
  }),
  {
    name: 'Docs: md → docx (Open with Document)',
    run: async (page, info) =>
      saveAs(
        page,
        info,
        await openWith(page, fixture('matrix.md'), 'code', 'Document', 'docs'),
        'docx',
      ),
    expect: { format: 'docx', text: ['Matrix Heading', 'Apples'], pictures: 1, table: true },
    reopen: { kind: 'docs', text: 'Matrix Heading' },
  },

  // ---------------------------------------------------------------- Sheets
  ...(['csv', 'tsv'] as const).map(
    (format) =>
      ({
        name: `Sheets: xlsx → ${format} (Save As)`,
        run: async (page, info) => saveAs(page, info, await workbook(page), format),
        expect: { format: 'text', text: ['Category', 'Rent', '8,500'] },
        reopen: { kind: 'sheets' },
      }) satisfies MatrixCase,
  ),
  {
    name: 'Sheets: xlsx → json (typed numbers)',
    run: async (page, info) => saveAs(page, info, await workbook(page), 'json'),
    expect: {
      format: 'json',
      json: (value) => {
        const [first] = value as Record<string, unknown>[]
        // Q1 Summary, the active sheet: formula results shown as "8,500"
        if (first?.Category !== 'Rent' || first.January !== 8500)
          throw new Error(`not typed: ${JSON.stringify(first)}`)
      },
    },
  },
  saveAsCase('Sheets: xlsx → ods', WORKBOOK, 'sheets', 'ods', {
    converter: true,
    expect: { format: 'ods', text: ['Category', 'Rent'], count: 8 },
  }),
  saveAsCase('Sheets: xlsx → xls', WORKBOOK, 'sheets', 'xls', {
    converter: true,
    expect: { format: 'cfb' },
    reopen: { kind: 'sheets' },
  }),
  {
    name: 'Sheets: xlsx → PDF and HTML (Export)',
    run: async (page, info) => {
      const sheets = await open(page, WORKBOOK, 'sheets')
      return [
        ...(await downloads(page, info, sheets, () => fileMenu(sheets, /^Export PDF/))),
        ...(await downloads(page, info, sheets, () => fileMenu(sheets, /^Export HTML/))),
      ]
    },
    expect: [
      { format: 'pdf', text: ['Category', 'Rent'] },
      { format: 'html', text: ['January', 'Rent'], table: true },
    ],
  },
  {
    name: 'Sheets: a rich-text cell → CSV (Export) without a line feed',
    run: async (page, info) => {
      const sheets = await open(page, fixture('rich-text.xlsx'), 'sheets')
      return downloads(page, info, sheets, () => fileMenu(sheets, /^Export CSV/))
    },
    expect: { format: 'text', text: ['Bold italic,42'], noText: /italic\n"/ },
  },
  saveAsCase(
    'Sheets: xls → xlsx',
    repo('fixtures/generated/legacy-workbook.xls'),
    'sheets',
    'xlsx',
    {
      converter: true,
      expect: { format: 'xlsx', text: ['Old'] },
    },
  ),
  saveAsCase('Sheets: csv → xlsx', fixture('matrix.csv'), 'sheets', 'xlsx', {
    expect: { format: 'xlsx', text: ['Item', 'Apples', 'red, green'] },
    reopen: { kind: 'sheets' },
  }),
  {
    name: 'Sheets: json → xlsx (Open with Spreadsheet)',
    run: async (page, info) =>
      saveAs(
        page,
        info,
        await openWith(page, fixture('matrix.json'), 'code', 'Spreadsheet', 'sheets'),
        'xlsx',
      ),
    expect: { format: 'xlsx', text: ['Item', 'Apples'] },
  },

  // ---------------------------------------------------------------- Slides
  {
    name: 'Slides: pptx → PDF (titles are text)',
    run: async (page, info) => exportDialog(page, info, await open(page, DECK, 'slides'), 'PDF'),
    expect: { format: 'pdf', text: ['Built-in table styles', 'Region'], count: 4 },
    reopen: { kind: 'pdf' },
  },
  {
    name: 'Slides: pptx → PNG of every slide (ZIP)',
    run: async (page, info) =>
      exportDialog(page, info, await open(page, DECK, 'slides'), 'PNG', true),
    expect: { format: 'zip', count: 4 },
  },
  {
    name: 'Slides: pptx → handouts (Word)',
    run: async (page, info) =>
      exportDialog(page, info, await open(page, DECK, 'slides'), 'Handouts (Word)'),
    expect: { format: 'docx', text: ['Slide 1', 'Slide 4'], pictures: 1, table: true },
    reopen: { kind: 'docs', text: 'Slide 4' },
  },
  saveAsCase('Slides: pptx → odp', DECK, 'slides', 'odp', {
    converter: true,
    expect: { format: 'odp', text: ['Built-in table styles', 'Region'], count: 4 },
    reopen: { kind: 'slides', text: 'Built-in table styles' },
  }),
  {
    name: 'Slides: pptx → PowerPoint (Export) keeps a native chart',
    run: async (page, info) =>
      exportDialog(page, info, await open(page, CHART_DECK, 'slides'), 'PowerPoint'),
    expect: { format: 'pptx', text: ['Quarterly numbers'], count: 1, chart: true },
  },
  {
    name: 'Slides: pptx → MP4 video',
    slow: true,
    // its Export dialog says "This browser cannot export video" there (editors.md, Video
    // export › Browsers), as e2e/web/video-export.spec.ts skips it
    skipIn: { webkit: NO_VIDEO_ENCODER },
    run: async (page, info) => exportDialog(page, info, await open(page, DECK, 'slides'), 'Video'),
    expect: { format: 'mp4' },
  },
  saveAsCase(
    'Slides: ppt → pptx',
    repo('packages/file-parse/tests/fixtures/legacy-sample.ppt'),
    'slides',
    'pptx',
    {
      converter: true,
      expect: { format: 'pptx', text: ['Legacy PPT title'], count: 2 },
    },
  ),

  // ---------------------------------------------------------------- Design
  {
    name: 'Design: design → PowerPoint',
    slow: true,
    run: async (page, info) => exportDialog(page, info, await design(page), 'PowerPoint'),
    expect: { format: 'pptx', text: ['Design Heading', 'Second page text'], count: 2, pictures: 1 },
    reopen: { kind: 'slides', text: 'Design Heading' },
  },
  {
    name: 'Design: design → PDF',
    slow: true,
    run: async (page, info) => exportDialog(page, info, await design(page), 'PDF'),
    expect: { format: 'pdf', text: ['Design Heading', 'Second page text'], count: 2 },
  },

  // ---------------------------------------------------------------- PDF
  ...(
    [
      ['Word', 'convert-to-word', 'docx'],
      ['Excel', 'convert-to-excel', 'xlsx'],
      ['PowerPoint', 'convert-to-powerpoint', 'pptx'],
      ['text', 'convert-to-text', 'text'],
    ] as const
  ).map(([label, command, format]): MatrixCase => ({
    name: `PDF: pdf → ${label}`,
    run: async (page, info) =>
      pdfCommand(page, info, await open(page, PDF_TEXT, 'pdf'), 'convert', command),
    expect: { format, text: ['Annual Meeting Minutes', 'research and development'] },
  })),
  {
    name: 'PDF: pdf → PNG of every page (ZIP)',
    run: async (page, info) =>
      pdfCommand(
        page,
        info,
        await open(page, PDF_PAGES, 'pdf'),
        'convert',
        'convert-to-images',
        'to-images-submit',
      ),
    expect: { format: 'zip', count: 4 },
  },
  {
    name: 'PDF: split every page',
    run: async (page, info) =>
      pdfCommand(page, info, await open(page, PDF_PAGES, 'pdf'), 'pages', 'Split', 'Split…'),
    expect: { format: 'zip', count: 4, text: ['1 page'] },
  },
  {
    name: 'PDF: merge two PDFs (Combine)',
    run: async (page, info) => combine(page, info, [PDF_PAGES], true),
    expect: { format: 'pdf', text: ['Sample page 1', 'PAGE 4'], count: 6 },
    reopen: { kind: 'pdf' },
  },
  {
    name: 'PDF: a JPEG turned by its EXIF orientation → PDF',
    run: async (page, info) => combine(page, info, [fixture('oriented.jpg')]),
    expect: { format: 'pdf', count: 1, pictures: 1, orientation: 'portrait' },
  },
  ...['picture.avif', 'tiny-lzw.tif', 'layers.psd'].map((name): MatrixCase => ({
    name: `PDF: ${name.split('.').pop()} → PDF`,
    run: async (page, info) =>
      combine(page, info, [
        name.startsWith('picture')
          ? fixture(name)
          : repo(`packages/image-editor/tests/fixtures/${name}`),
      ]),
    expect: { format: 'pdf', count: 1, pictures: 1 },
  })),
  {
    name: 'PDF: HEIC → PDF, or the reason where the browser has no HEVC',
    run: async (page, info) => {
      const heic = repo('packages/image-editor/tests/fixtures/tiny.heic')
      if (await decodesHevc(page)) return combine(page, info, [heic])
      await combine(page, info, [heic]).then(
        () => {
          throw new Error('a HEIC was added without an HEVC decoder')
        },
        (error: Error) => {
          if (!/This browser cannot open HEIC images/.test(error.message)) throw error
        },
      )
      return []
    },
    expect: [],
  },
  {
    name: 'PDF: docx → PDF (Combine, through Docs)',
    run: async (page, info) => combine(page, info, [DOCX_HEADINGS]),
    expect: { format: 'pdf', text: ['Northwind Operations Review 2026'] },
  },

  // ---------------------------------------------------------------- Code & Text
  ...(
    [
      ['matrix.json', 'yaml', ['- Item: Apples', 'Amount: 42']],
      ['matrix.yaml', 'toml', ['title = "Matrix"', '[[items]]']],
      ['matrix.toml', 'json', ['"title": "Matrix"', '"name": "Ada"']],
      ['matrix.xml', 'json', ['"@version": "2"', '"title": "Apples"']],
    ] as const
  ).map(([source, format, text]) =>
    saveAsCase(
      `Code & Text: ${source.split('.').pop()} → ${format}`,
      fixture(source),
      'code',
      format,
      {
        expect: { format: format === 'json' ? 'json' : 'text', text: [...text] },
      },
    ),
  ),
  // ---------------------------------------------------------------- Subtitles
  saveAsCase('Subtitles: srt → vtt', fixture('matrix.srt'), 'subtitles', 'vtt', {
    expect: { format: 'text', text: ['WEBVTT', '00:00:01.000 --> 00:00:03.500'] },
  }),
  saveAsCase('Subtitles: vtt → srt', fixture('matrix.vtt'), 'subtitles', 'srt', {
    expect: { format: 'text', text: ['00:00:04,000 --> 00:00:06,000', 'Second cue & more'] },
  }),

  {
    name: 'Code & Text: csv → json (Open with Code & Text)',
    run: async (page, info) =>
      saveAs(
        page,
        info,
        await openWith(page, fixture('matrix.csv'), 'sheets', 'Code & Text', 'code'),
        'json',
      ),
    expect: {
      format: 'json',
      json: (value) => {
        const [first] = value as Record<string, unknown>[]
        if (first?.Amount !== 42 || first.Note !== 'red, green')
          throw new Error(JSON.stringify(first))
      },
    },
  },
  {
    name: 'Code & Text: md → docx (Export as Word)',
    run: async (page, info) => {
      const code = await open(page, fixture('matrix.md'), 'code')
      return downloads(page, info, code, () => fileMenu(code, /^Export as Word/))
    },
    expect: { format: 'docx', text: ['Matrix Heading', 'Apples'], pictures: 1, table: true },
  },
  {
    name: 'Code & Text: md → EPUB (Export)',
    run: async (page, info) => {
      const code = await open(page, fixture('matrix.md'), 'code')
      return downloads(page, info, code, () => fileMenu(code, /^Export as EPUB/))
    },
    expect: { format: 'epub', text: ['Matrix Heading', 'Apples'], pictures: 1, table: true },
  },
]
