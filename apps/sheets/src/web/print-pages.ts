// SPDX-License-Identifier: Apache-2.0
import { trustedHtml } from '@gladoffice/platform/trusted-types'
/**
 * Print and Export PDF in the browser (docs/spec/editors.md, Sheets, Formats and output).
 * `print-html.ts` lays the active sheet out as one long HTML page plus the paper,
 * margins, scale and header/footer templates the desktop app handed to Chromium's
 * printToPDF. A browser has no such call, so this module cuts the layout into
 * paper-size pages itself: rows never split, the heading strip and title rows repeat,
 * each print area starts a new page (`pageStarts`, the rule the fit-to-page scale
 * counts with), and every page gets its header and footer with its number filled in.
 * Print hands the pages to `window.print()` from a hidden frame; Export PDF writes
 * them with pdf-lib, real text over a picture of the rest (`@gladoffice/pdf-text`). The
 * frame carries `@font-face` rules for the GladOffice fonts the layout names
 * (docs/spec/fonts.md, Sheets).
 */
import carlitoBoldItalic from '@gladoffice/ui/fonts/Carlito-BoldItalic.woff2?url'
import carlitoBold from '@gladoffice/ui/fonts/Carlito-Bold.woff2?url'
import carlitoItalic from '@gladoffice/ui/fonts/Carlito-Italic.woff2?url'
import carlito from '@gladoffice/ui/fonts/Carlito-Regular.woff2?url'
import type { WorkbookExportPdfRequest } from '../shared/desktop-api'
import { paperInches } from '../renderer/print-paper'
import {
  headHeight,
  keepVisualsWhole,
  pageStarts,
  type PrintAreaHeights,
  type Span,
} from '../renderer/print-scale'

type PrintRequest = WorkbookExportPdfRequest

interface Box {
  readonly top: number
  readonly height: number
}

/** Where one print area's parts sit, in CSS px from the area's top. */
export interface AreaMetrics {
  /** The heading strip and title rows: where the first body row starts. */
  readonly headPx: number
  /** The heading strip alone, where title rows stand among the body rows. */
  readonly stripPx: number
  /** The body rows, in order. */
  readonly rows: readonly Box[]
  /** The floating pictures and charts (`.pv`), in document order. */
  readonly visuals: readonly Box[]
}

const FRAME_CLASS = 'sheets-print'
/** The AI render's own frames, never the print's (docs/spec/sheets-agent.md, Render). */
const PICTURE_FRAME_CLASS = 'sheets-print-picture'
/** Marks the row or column a manual page break starts a page with (print-html.ts). */
const PAGE_BREAK = 'data-page-break'
/** Marks a title row that stands among the body rows, there and in the head (print-html.ts). */
const TITLE_ROW = 'data-title-row'
/** Marks a title column that stands among the body columns (print-html.ts). */
const TITLE_COLUMN = 'data-title-column'
const PX_PER_INCH = 96
const POINTS_PER_INCH = 72

/** Measures a laid-out print area. */
export function measureArea(area: HTMLElement): AreaMetrics {
  const origin = area.getBoundingClientRect().top
  const box = (element: Element): Box => {
    const rect = element.getBoundingClientRect()
    return { top: rect.top - origin, height: rect.height }
  }
  const table = area.querySelector('table')
  const rows = Array.from(table?.tBodies[0]?.rows ?? [], box)
  const headPx = rows[0]?.top ?? (table ? box(table).height : 0)
  const title = table?.tHead?.querySelector(`[${TITLE_ROW}]`)
  return {
    headPx,
    stripPx: title ? box(title).top : headPx,
    rows,
    visuals: Array.from(area.querySelectorAll(':scope > .pv'), box),
  }
}

function geometry(request: PrintRequest) {
  const paper = paperInches(request.pageSize, request.landscape)
  const margins = request.margins
  const bodyWidthIn = Math.max(paper.width - margins.left - margins.right, 0.1)
  const bodyHeightIn = Math.max(paper.height - margins.top - margins.bottom, 0.1)
  return {
    paper,
    bodyWidthIn,
    bodyHeightIn,
    /** The page body in unscaled layout px: the sheet is laid out this wide, then scaled. */
    contentWidthPx: (bodyWidthIn * PX_PER_INCH) / request.scale,
    capacityPx: (bodyHeightIn * PX_PER_INCH) / request.scale,
  }
}

/** The header and footer templates of a page (`page` counts from 1), with the number it prints:
 *  the file may start at another one, which also says whether the page is an even one. */
export function headerFooterFor(
  request: PrintRequest,
  page: number,
  total: number,
): { header?: string; footer?: string } {
  const number = page - 1 + (request.firstPageNumber ?? 1)
  const variant =
    page === 1 && request.firstPage
      ? request.firstPage
      : number % 2 === 0 && request.evenPages
        ? request.evenPages
        : request
  const fill = (template: string) =>
    template
      .replaceAll('<span class="pageNumber"></span>', String(number))
      .replaceAll('<span class="totalPages"></span>', String(total))
  return {
    ...(variant.headerTemplate ? { header: fill(variant.headerTemplate) } : {}),
    ...(variant.footerTemplate ? { footer: fill(variant.footerTemplate) } : {}),
  }
}

/** For each body row, the first row of the merges that cover it (itself when none). */
function mergeStarts(rows: readonly HTMLTableRowElement[]): number[] {
  const starts = rows.map((_, index) => index)
  rows.forEach((row, index) => {
    for (const cell of Array.from(row.cells)) {
      const last = Math.min(index + cell.rowSpan, rows.length)
      for (let covered = index + 1; covered < last; covered += 1)
        starts[covered] = Math.min(starts[covered]!, index)
    }
  })
  return starts
}

/** A run of columns printed on one page across: where it starts and how wide it is, in px. */
interface ColumnBand {
  readonly left: number
  readonly width: number
  /** the title columns that stand among the body's, repeated on a page after them */
  readonly titles?: { readonly left: number; readonly width: number } | undefined
}

/**
 * The area's columns cut into pages across (whole columns; a column wider than the page
 * gets a page of its own), and the width of the row headings and title columns that repeat on each.
 */
function columnBands(
  table: HTMLTableElement,
  widthPx: number,
  spans: readonly Span[] = [],
): { headPx: number; bands: ColumnBand[] } {
  const cols = Array.from(table.querySelectorAll(':scope > colgroup > col'))
  const headPx = cols
    .filter((col) => col.classList.contains('hd'))
    .reduce((sum, col) => sum + stylePx(col, 'width'), 0)
  const columns = cols.filter((col) => !col.classList.contains('hd'))
  const widths = columns.map((col) => stylePx(col, 'width'))
  const edges: number[] = []
  let edge = headPx
  for (const w of widths) {
    edges.push(edge)
    edge += w
  }
  const isTitle = columns.map((col) => col.hasAttribute(TITLE_COLUMN))
  const titlesEnd = isTitle.lastIndexOf(true) + 1
  const titlesPx = widths.reduce((sum, w, index) => (isTitle[index] ? sum + w : sum), 0)
  const titlesOn = (first: number) =>
    titlesEnd > 0 && first >= titlesEnd
      ? { left: edges[isTitle.indexOf(true)]!, width: titlesPx }
      : undefined
  const bands: ColumnBand[] = []
  let first = 0
  let width = 0
  widths.forEach((w, index) => {
    const manual = columns[index]!.hasAttribute(PAGE_BREAK)
    const available = widthPx - headPx - (titlesOn(first)?.width ?? 0)
    if (manual || (width > 0 && width + w > available + 0.5)) {
      const at = manual ? index : keepVisualsWhole(edges, index, first, spans, available)
      bands.push({
        left: edges[first]!,
        width: edges[at]! - edges[first]!,
        titles: titlesOn(first),
      })
      first = at
      width = edges[index]! - edges[at]!
    }
    width += w
  })
  bands.push({ left: edges[first] ?? headPx, width, titles: titlesOn(first) })
  return { headPx, bands }
}

/** A length of an element's inline style in pt (print-html.ts writes pt), as px. */
function stylePx(element: Element, property: string): number {
  const match = new RegExp(`(?:^|;)\\s*${property}:\\s*([\\d.]+)pt`).exec(
    element.getAttribute('style') ?? '',
  )
  return Number(match?.[1] ?? 0) * (PX_PER_INCH / POINTS_PER_INCH)
}

/** Where a floating visual sits across the area. */
function acrossSpan(visual: HTMLElement): Span {
  const start = stylePx(visual, 'left') || stylePx(visual, 'right')
  return { start, end: start + stylePx(visual, 'width') }
}

/** One print area cut into the contents of its pages. */
function areaPages(
  area: HTMLElement,
  metrics: AreaMetrics,
  capacityPx: number,
  widthPx: number,
  request: PrintRequest,
): string[] {
  const table = area.querySelector('table')
  if (!table) return []
  const rows = Array.from(table.tBodies[0]?.rows ?? [])
  const merges = mergeStarts(rows)
  const visuals = Array.from(area.querySelectorAll<HTMLElement>(':scope > .pv'))
  const colgroup = table.querySelector('colgroup')?.outerHTML ?? ''
  const thead = table.tHead?.outerHTML ?? ''
  const strip = table.tHead?.cloneNode(true) as HTMLElement | undefined
  for (const row of strip?.querySelectorAll(`[${TITLE_ROW}]`) ?? []) row.remove()
  const tableStyle = table.getAttribute('style')
  // a right-to-left sheet is measured and cut from the right, where its column A stands
  const rtl = area.dir === 'rtl'
  const near = rtl ? 'right' : 'left'
  const dir = rtl ? ' dir="rtl"' : ''
  const tableOpen = `<table${dir}${tableStyle ? ` style="${tableStyle}"` : ''}`
  const { headPx: fullHead, stripPx } = metrics
  const rowTop = (index: number) => metrics.rows[index]?.top ?? fullHead
  const rowEdges = metrics.rows.map((row) => row.top)
  const downSpans = metrics.visuals.map((box) => ({ start: box.top, end: box.top + box.height }))
  const heights: PrintAreaHeights = {
    repeatedHeightPt: fullHead,
    rowHeightsPt: metrics.rows.map((row) => row.height),
    breaks: new Set(rows.flatMap((row, index) => (row.hasAttribute(PAGE_BREAK) ? [index] : []))),
    titlesInBody: {
      from: rows.map((row) => row.hasAttribute(TITLE_ROW)).lastIndexOf(true) + 1,
      headPt: stripPx,
    },
  }
  const starts = pageStarts(heights, capacityPx, (index, pageStart) =>
    keepVisualsWhole(rowEdges, index, pageStart, downSpans, capacityPx - fullHead),
  )
  const down = starts.map((start, page) => {
    const head = headHeight(heights, start)
    const headHtml = start < heights.titlesInBody!.from ? (strip?.outerHTML ?? '') : thead
    const end = starts[page + 1] ?? rows.length
    // A merged cell that starts on an earlier page still owns its cells here: copy
    // the rows from where it starts and slide them up out of view.
    let from = start
    while (from < rows.length && merges[from]! < from) from = merges[from]!
    const sliceTop = rowTop(start)
    const sliceBottom = end > start ? rowTop(end - 1) + metrics.rows[end - 1]!.height : sliceTop
    const hidden = sliceTop - rowTop(from)
    // the copy has no rows between the title rows and `from`
    const shift = rowTop(from) - head
    const placed = visuals.flatMap((visual, index) => {
      const box = metrics.visuals[index]
      if (!box) return []
      const overlaps = box.top < sliceBottom && box.top + box.height > sliceTop
      if (!overlaps && !(page === 0 && box.top < fullHead)) return []
      const copy = visual.cloneNode(true) as HTMLElement
      copy.style.top = `${round(box.top - shift)}px`
      return [copy.outerHTML]
    })
    const body = rows
      .slice(from, end)
      .map((row) => row.outerHTML)
      .join('')
    const height = round(head + sliceBottom - sliceTop)
    const content =
      `<div class="sheet-page-clip" style="height:${height}px">` +
      `<div class="area"${dir} style="${near}:0;top:${round(-hidden)}px">${tableOpen}>${colgroup}${headHtml}` +
      `<tbody>${body}</tbody></table>${placed.join('')}</div>` +
      // the title rows cover the rows slid up behind them
      (hidden > 0 && headHtml
        ? `${tableOpen} class="sheet-page-head">${colgroup}${headHtml}</table>`
        : '') +
      `</div>`
    return { content, height }
  })
  const { headPx, bands } = columnBands(table, widthPx, visuals.map(acrossSpan))
  const pageAt = (band: ColumnBand, { content, height }: (typeof down)[number]) => {
    const bodyLeft = headPx + (band.titles?.width ?? 0)
    const left = request.horizontalCentered ? Math.max(0, (widthPx - bodyLeft - band.width) / 2) : 0
    const top = request.verticalCentered ? Math.max(0, (capacityPx - height) / 2) : 0
    const offset = `${near}:${round(left)}px;top:${round(top)}px`
    if (bands.length === 1)
      return left || top
        ? `<div class="sheet-page-band" style="${offset}">${content}</div>`
        : content
    // Two windows onto the same layout keep the repeated strip clear of the body.
    const window = (left: number, width: number, from: number) =>
      `<div class="sheet-page-window" style="${near}:${round(left)}px;width:${round(width)}px">` +
      (from > 0
        ? `<div class="sheet-page-shift" style="margin-${near}:${round(-from)}px">${content}</div>`
        : content) +
      `</div>`
    return (
      `<div class="sheet-page-band" style="height:${height}px;${offset}">` +
      (headPx > 0 ? window(0, headPx, 0) : '') +
      (band.titles ? window(headPx, band.titles.width, band.titles.left) : '') +
      window(bodyLeft, band.width, band.left) +
      `</div>`
    )
  }
  return request.overThenDown
    ? down.flatMap((row) => bands.map((band) => pageAt(band, row)))
    : bands.flatMap((band) => down.map((row) => pageAt(band, row)))
}

/**
 * The print document: one `.sheet-page` per printed page, each the size of the paper,
 * from a source document that holds `request.html` laid out `contentWidthPx` wide.
 */
export function buildPrintPages(
  source: Document,
  request: PrintRequest,
  measure: (area: HTMLElement) => AreaMetrics = measureArea,
): string {
  const { paper, bodyWidthIn, bodyHeightIn, contentWidthPx, capacityPx } = geometry(request)
  const contents = Array.from(source.querySelectorAll<HTMLElement>('body > .area')).flatMap(
    (area) => areaPages(area, measure(area), capacityPx, contentWidthPx, request),
  )
  if (contents.length === 0) contents.push('')
  const margins = request.margins
  const pages = contents.map((content, index) => {
    const { header, footer } = headerFooterFor(request, index + 1, contents.length)
    return (
      `<div class="sheet-page" style="width:${paper.width}in;height:${paper.height}in">` +
      (header ? `<div class="sheet-page-header">${header}</div>` : '') +
      `<div class="sheet-page-body" style="left:${margins.left}in;top:${margins.top}in;` +
      `width:${round(bodyWidthIn)}in;height:${round(bodyHeightIn)}in">` +
      `<div class="sheet-page-content" style="width:${round(contentWidthPx)}px;` +
      `transform:scale(${request.scale})">${content}</div></div>` +
      (footer ? `<div class="sheet-page-footer">${footer}</div>` : '') +
      `</div>`
    )
  })
  // Document content, not chrome: white paper in either theme, like the desktop export.
  const css = `@page { size:${paper.width}in ${paper.height}in; margin:0; }
html, body { margin:0; padding:0; background:#fff; }
* { -webkit-print-color-adjust:exact; print-color-adjust:exact; }
.sheet-page { position:relative; overflow:hidden; background:#fff; break-after:page; }
.sheet-page:last-child { break-after:auto; }
.sheet-page-header { position:absolute; left:0; top:0; width:100%; }
.sheet-page-footer { position:absolute; left:0; bottom:0; width:100%; }
.sheet-page-body { position:absolute; overflow:hidden; }
.sheet-page-content { transform-origin:0 0; }
.sheet-page-clip { position:relative; overflow:hidden; }
.sheet-page-clip > .area { position:absolute; }
.sheet-page-head { position:absolute; inset-inline:0 auto; top:0; background:#fff; }
.sheet-page-band { position:relative; }
.sheet-page-window { position:absolute; top:0; height:100%; overflow:hidden; }`
  const lang = source.documentElement.getAttribute('lang')?.replace(/[^\w-]/g, '') ?? ''
  return (
    `<!doctype html><html lang="${lang}"><head>${source.head.innerHTML}<style>${css}</style>` +
    `</head><body>${pages.join('')}</body></html>`
  )
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}

/** The GladOffice families a print layout names (each cell's family comes first and quoted). */
export function gladofficeFamilies(
  html: string,
  hosted: Readonly<Record<string, unknown>>,
): string[] {
  const named = new Set(Array.from(html.matchAll(/font-family:\s*'([^']+)'/g), (m) => m[1]!))
  return [...named].filter((family) => hosted[family])
}

/** `@font-face` rules for `families`, with absolute URLs of our own files. */
async function fontFaceRules(families: readonly string[]): Promise<string> {
  if (!families.length) return ''
  const [{ HOSTED, familyFaces, fontFaceRule }, { fontFileUrl }] = await Promise.all([
    import('@gladoffice/fonts'),
    import('@gladoffice/fonts/urls'),
  ])
  const rules: string[] = []
  for (const family of families) {
    const faces = await familyFaces(family)
    for (const face of faces?.faces ?? []) {
      const url = fontFileUrl(HOSTED[family]!.slug, face.file)
      if (url)
        rules.push(fontFaceRule(family, face, faces!.ranges, new URL(url, document.baseURI).href))
    }
  }
  return rules.join('\n')
}

/** The families the grid draws in Carlito when not installed (styles.css, cell-font-fallback.ts). */
const OFFICE_ALIASES = ['Calibri', 'Calibri Light', 'Aptos'] as const

/**
 * The grid's aliases for Calibri, Calibri Light and Aptos, for the print frame: the installed
 * face, else the bundled Carlito (docs/spec/fonts.md, Sheets). Without them a machine
 * lacking Calibri lays the pages out in Arial's wider metrics, so the printed text no
 * longer has the widths the grid and the run-on measure (print-html.ts) use.
 */
export function officeAliasRules(baseUri: string): string {
  const faces = [
    { weight: 400, style: 'normal', local: '', url: carlito },
    { weight: 700, style: 'normal', local: ' Bold', url: carlitoBold },
    { weight: 400, style: 'italic', local: ' Italic', url: carlitoItalic },
    { weight: 700, style: 'italic', local: ' Bold Italic', url: carlitoBoldItalic },
  ]
  return OFFICE_ALIASES.flatMap((family) =>
    faces.map((face) => {
      const locals = [...new Set([family, 'Calibri', 'Carlito'])]
        .map((name) => `local('${name}${face.local}')`)
        .join(', ')
      return (
        `@font-face { font-family:'${family}'; font-weight:${face.weight}; ` +
        `font-style:${face.style}; font-display:block; ` +
        `src:${locals}, url('${new URL(face.url, baseUri).href}') format('woff2'); }`
      )
    }),
  ).join('\n')
}

/** The subsets the grid appends to its canvas fonts (lazy-fonts.ts), last in the print stack. */
const SCRIPT_FALLBACKS = ['Noto Sans CJK GO', 'Noto Sans Arabic'] as const
const SCRIPT_FALLBACK_RULE = new RegExp(
  `^@font-face\\s*\\{\\s*font-family:\\s*["']?(?:${SCRIPT_FALLBACKS.join('|')})["']?;`,
)

/**
 * The editor page's rules for the script fallbacks, URLs made absolute: the frame is a
 * document of its own, and the CLI's office page has replaced the bundled rules with
 * GladOffice slices (packages/cli/src/office-script-faces.ts).
 */
export function scriptFallbackRules(sheets: Iterable<CSSStyleSheet>, baseUri: string): string[] {
  const rules: string[] = []
  for (const sheet of sheets) {
    let list: CSSRuleList
    try {
      list = sheet.cssRules
    } catch {
      continue // a cross-origin sheet hides its rules
    }
    const base = sheet.href ?? baseUri
    for (const { cssText } of list)
      if (SCRIPT_FALLBACK_RULE.test(cssText))
        rules.push(
          cssText.replace(
            /url\(\s*["']?([^"')]+)["']?\s*\)/g,
            (_, url: string) => `url("${new URL(url, base).href}")`,
          ),
        )
  }
  return rules
}

/** Waits for the GladOffice faces the frame's text needs, at regular and bold weight. */
async function loadFrameFonts(doc: Document, families: readonly string[]): Promise<void> {
  const text = doc.body?.textContent ?? ''
  await Promise.all(
    families.flatMap((family) =>
      [400, 700].map((weight) =>
        doc.fonts?.load(`${weight} 16px ${JSON.stringify(family)}`, text).catch(() => []),
      ),
    ),
  )
}

async function load(frame: HTMLIFrameElement, html: string): Promise<Document> {
  const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }))
  frame.srcdoc = trustedHtml(html)
  await loaded
  const doc = frame.contentDocument
  if (!doc) throw new Error('The print layout could not be prepared.')
  await doc.fonts?.ready
  await Promise.all(Array.from(doc.images, (image) => image.decode().catch(() => undefined)))
  return doc
}

/**
 * Lays the sheet out in a hidden frame, then replaces it with the pages. Same origin
 * so the editor can measure and print it; no scripts run inside. The frame stays
 * until the next print or export: the browser may still be printing from it.
 */
export async function preparePrintFrame(request: PrintRequest): Promise<HTMLIFrameElement> {
  removePrintFrame()
  return layOut(request, FRAME_CLASS)
}

/**
 * The pages in a frame of their own, for pictures of them (the AI's render tool): a
 * print's frame is neither used nor removed. The caller removes the frame when done;
 * a layout that fails removes it itself.
 */
export function preparePictureFrame(request: PrintRequest): Promise<HTMLIFrameElement> {
  return layOut(request, PICTURE_FRAME_CLASS)
}

async function layOut(request: PrintRequest, className: string): Promise<HTMLIFrameElement> {
  const frame = document.createElement('iframe')
  frame.className = className
  frame.setAttribute('sandbox', 'allow-modals allow-same-origin')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  // laid out as wide as the page body, so cells wrap the way they print
  const width = Math.ceil(geometry(request).contentWidthPx)
  frame.style.cssText =
    `position:fixed;left:0;top:0;width:${width}px;height:100px;border:0;` +
    'visibility:hidden;pointer-events:none'
  document.body.append(frame)
  try {
    const { HOSTED } = await import('@gladoffice/fonts')
    const templates = [request, request.firstPage, request.evenPages].flatMap((pages) => [
      pages?.headerTemplate ?? '',
      pages?.footerTemplate ?? '',
    ])
    const families = gladofficeFamilies([request.html, ...templates].join('\n'), HOSTED)
    const rules = [
      officeAliasRules(document.baseURI),
      ...scriptFallbackRules(document.styleSheets, document.baseURI),
      await fontFaceRules(families),
    ].join('\n')
    // the rules travel to the pages document with the source's head
    const html = request.html.replace(
      /<\/head>/i,
      `<style data-gladoffice-fonts>${rules}</style></head>`,
    )
    const loaded = [...OFFICE_ALIASES, ...SCRIPT_FALLBACKS, ...families]
    const source = await load(frame, html)
    await loadFrameFonts(source, loaded)
    const pages = await load(frame, buildPrintPages(source, request))
    await loadFrameFonts(pages, loaded)
    return frame
  } catch (error) {
    if (className !== FRAME_CLASS) frame.remove()
    throw error
  }
}

export function removePrintFrame(): void {
  document.querySelector(`iframe.${FRAME_CLASS}`)?.remove()
}

/** Print: the pages to the browser's print dialog. */
export async function printPages(request: PrintRequest): Promise<void> {
  const frame = await preparePrintFrame(request)
  frame.contentWindow?.print()
}

/**
 * Export PDF: one PDF page per print page. Its text is drawn as real PDF text over a
 * picture of everything else (`@gladoffice/pdf-text`), captured at twice the CSS pixel density.
 */
export async function pagesToPdf(
  request: PrintRequest,
  /** each page drawn: a long export reports per page, which keeps the workspace control's call alive */
  onPage?: (done: number, total: number) => void,
): Promise<{ bytes: Uint8Array; substituted: string[]; pictureTexts: string[]; layer: string }> {
  const frame = await preparePrintFrame(request)
  try {
    // loaded only when someone exports
    const [
      { PDFDocument },
      text,
      { ownOriginDataUrl, pagePictures },
      { pdfFaces },
      { pictureFonts },
    ] = await Promise.all([
      import('pdf-lib'),
      import('@gladoffice/pdf-text'),
      import('@gladoffice/pdf-text/page-svg'),
      import('./pdf-fonts'),
      import('@gladoffice/fonts/picture'),
    ])
    const { paper } = geometry(request)
    const size: [number, number] = [paper.width * POINTS_PER_INCH, paper.height * POINTS_PER_INCH]
    const pdf = await PDFDocument.create({ updateMetadata: false })
    pdf.registerFontkit(await text.loadFontkit())
    const doc = frame.contentDocument
    if (!doc) throw new Error('The print layout could not be prepared.')
    const pages = Array.from(doc.querySelectorAll<HTMLElement>('.sheet-page'))
    // the fonts' bytes first: a face must be known before the words are read
    const { choose, load, substituted } = await pdfFaces(pages, doc.documentElement.lang)
    // the font slices the pictures draw, for all pages at once (docs/spec/fonts.md, Exports)
    const font = await pictureFonts()(doc.body)
    const pictures = pagePictures(doc.body, font ? font.cssText : '', ownOriginDataUrl)
    const drawn = []
    const pictureTexts: string[] = []
    for (const page of pages) {
      let hidden: Text[] = []
      const words = await text.readWords(page, choose, load, (nodes) => (hidden = nodes))
      pictureTexts.push(...text.pictureTexts(page, new Set(hidden)))
      const svg = await pictures.svg(page, hidden)
      const jpeg = await pdf.embedJpg(await text.pagePicture(page, svg))
      const out = pdf.addPage(size)
      out.drawImage(jpeg, { x: 0, y: 0, width: size[0], height: size[1] })
      drawn.push({ out, words, pxToPt: size[0] / page.getBoundingClientRect().width })
      onPage?.(drawn.length, pages.length)
    }
    // each face embedded once, cut to the characters of the whole document
    const all = drawn.flatMap((page) => page.words)
    const faces = await text.embedFaces(pdf, all, load, text.subsetter(text.fetchSubsetWasm))
    for (const { out, words, pxToPt } of drawn) await text.drawWords(out, words, pxToPt, faces)
    return { bytes: await pdf.save(), substituted, pictureTexts, layer: text.textLayer(all) }
  } finally {
    frame.remove()
  }
}
