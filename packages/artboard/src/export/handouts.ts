// SPDX-License-Identifier: Apache-2.0
/**
 * Handouts (Word) from the Slides Export dialog (docs/spec/conversions.md, 7. Slides and
 * Design): a two-column table with one row per slide, the slide's number and thumbnail on
 * the left and its speaker notes on the right. Written with docx-engine's own save path
 * (a blank document, then a heading and a table whose pictures it embeds); loaded only
 * on this export.
 */
import type {
  CellBorder,
  EditorSaveBlock as SaveBlock,
  TableCell,
  TableParagraph,
} from '@gladoffice/docx-engine'
import type { ArtboardDocument, Page } from '../types'
import { toBase64 } from '@gladoffice/platform/base64'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { pageHeight } from '../utils/pages'
import { shownPages } from './print'

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
/** the thumbnail's width in pixels */
const THUMBNAIL_PX = 960
/** the thumbnail's longer side on paper (px at 96 to the inch): three inches, half a Letter or A4 column */
const SHOWN_PX = 288
const RULE: CellBorder = { style: 'single', szEighths: 4, color: 'BFBFBF' }

/** One page's picture: `scale` device px per page px. */
type RenderPage = (page: Page, width: number, height: number, scale: number) => Promise<Blob>

interface HandoutsOptions {
  /** the slide number's label, in the UI language ("Slide 3") */
  label: (n: number) => string
  onProgress?: (done: number, total: number) => void
  /** page indexes to include, default `shownPages` */
  pages?: number[]
  /** draws a page; default: the editor's own renderer (`rasterizePage`) */
  render?: RenderPage
}

/** The deck's handouts as a Word file. */
export async function exportHandouts(doc: ArtboardDocument, opts: HandoutsOptions): Promise<Blob> {
  const render = opts.render ?? (await defaultRender())
  const scale = THUMBNAIL_PX / doc.width
  const rows: TableCell[][] = []
  const pages = opts.pages ?? shownPages(doc)
  for (const i of pages) {
    const page = doc.pages[i]!
    const height = pageHeight(doc, page)
    const png = await render(page, doc.width, height, scale)
    const k = SHOWN_PX / Math.max(doc.width, height)
    const shown = { widthPx: Math.round(doc.width * k), heightPx: Math.round(height * k) }
    rows.push([
      slideCell(opts.label(i + 1), new Uint8Array(await png.arrayBuffer()), shown),
      notesCell(page.notes),
    ])
    // each slide's progress paints before the next slide is drawn
    if (opts.onProgress) {
      opts.onProgress(rows.length, pages.length)
      await nextPaint()
    }
  }
  const docx = await import('./handouts-docx')
  const table = {
    rows,
    colWidthsPct: [50, 50],
    widthPct: 100,
    borders: { top: RULE, left: RULE, bottom: RULE, right: RULE, insideH: RULE, insideV: RULE },
  }
  const retarget = docx.standInPictures(table)
  const blocks: SaveBlock[] = [
    { kind: 'generated', block: { type: 'heading', level: 1, runs: [{ text: doc.name }] } },
    { kind: 'xml', xml: docx.generateTableModelXml(table), retarget },
  ]
  const bytes = await docx.saveDocx(await docx.parseDocx(await docx.buildBlankDocx()), blocks, {})
  return new Blob([bytes as BlobPart], { type: DOCX_MIME })
}

async function defaultRender(): Promise<RenderPage> {
  const { pictureFonts, rasterizePage } = await import('./rasterize')
  // one set of picture fonts for every page: each font file is fetched once
  const fonts = pictureFonts()
  return (page, width, height, scale) =>
    rasterizePage(page, width, height, { scale, format: 'png', fonts })
}

function cell(paragraphs: TableParagraph[]): TableCell {
  return {
    paras: paragraphs.map((p) => p.runs.map((r) => r.text).join('')),
    richParas: paragraphs,
    vAlign: 'top',
  }
}

/** the slide's number above its picture */
function slideCell(
  label: string,
  png: Uint8Array,
  size: { widthPx: number; heightPx: number },
): TableCell {
  return cell([
    { runs: [{ text: label, bold: true }] },
    {
      runs: [
        {
          text: '',
          image: {
            dataUrl: '',
            xml: '',
            newImage: { base64: toBase64(png), mime: 'image/png', altText: label, ...size },
          },
        },
      ],
    },
  ])
}

/** the notes, a paragraph a line */
function notesCell(notes: string | undefined): TableCell {
  const lines = (notes ?? '').split(/\r?\n/)
  return cell(lines.map((text) => ({ runs: text ? [{ text }] : [] })))
}
