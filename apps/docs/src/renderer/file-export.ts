// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import type { Editor } from '@tiptap/core'
import { isPlatformCancellation } from '@gladoffice/platform'
import type { ExportedFile } from '../web/host'
import {
  exportSettingsFor,
  type ExportSettings,
  type PdfMarkup,
} from '@gladoffice/platform/export-settings'
import { waitForFullContent } from '@gladoffice/docs-core/phased-content'
import { t, getLang } from '@gladoffice/docs-core/i18n/locale'
import { documentFonts } from './gladoffice-fonts'
import { showToast } from '@gladoffice/ui/toast-bus'
import { pictureFonts } from '@gladoffice/fonts/picture'
import type { FontEmbedScope } from '@gladoffice/platform/font-embed'
import type {
  PdfTake,
  ExportTake,
  ExportProgress,
  FileActionContext,
  PendingPdfExport,
} from './file-actions'
import { fileLifecycle } from './file-load'

const SOURCE_SUFFIX = /\.(?:docx|docm|dotx|dotm|gladdoc|md|markdown|txt|html?|doc|odt|rtf)$/i
const fileStem = (name: string) => name.replace(SOURCE_SUFFIX, '')

/** One export's owner: false once the editor closed or another document replaced this one. */
function exportOwner(editor: Editor | null): () => boolean {
  const lifecycle = fileLifecycle(editor)
  const generation = lifecycle.docGeneration
  const openGeneration = lifecycle.openGeneration
  return () =>
    !editor?.isDestroyed &&
    lifecycle.docGeneration === generation &&
    lifecycle.openGeneration === openGeneration
}

/** What a preview render is for: its progress names that export (docs-pdf-export.md, Progress). */
export type PdfExportKind = 'pdf' | 'images'

const BUSY_KEY = { pdf: 'appExportingPdf', images: 'appExportingImages' } as const
const PAGE_KEY = { pdf: 'appExportingPdfPage', images: 'appExportingImagesPage' } as const

/** The preview's sheets rendered into one PDF, handed to `take` or to the shell's export. */
async function exportPreviewPdf(
  ctx: FileActionContext,
  fileName: string,
  sheets: HTMLElement[],
  take: PdfTake | undefined,
  onPage: ExportProgress | undefined,
  kind: PdfExportKind,
  bookmarks: boolean,
): Promise<boolean> {
  const owned = exportOwner(ctx.editor)
  // closing the preview removes its sheets, which cancels the export
  const isCurrent = () => owned() && sheets.every((sheet) => sheet.isConnected)
  const sizes = sheets.map((page) => `${page.style.width}x${page.style.height}`)
  const groups = sizes.filter((size, i) => i === 0 || size !== sizes[i - 1]).length
  const name = `${fileStem(fileName)}.pdf`
  try {
    const { renderSheets } = await import('../web/pdf-export/render')
    const fonts = ctx.editor ? documentFonts(ctx.editor) : []
    const { bytes, substituted } = await renderSheets(
      sheets,
      isCurrent,
      fonts,
      (n, total) => {
        if (owned()) ctx.setStatus(t(PAGE_KEY[kind], { n, total }))
        onPage?.(n, total)
      },
      // the headings as bookmarks, in a PDF of the user's (docs-pdf-export.md, Bookmarks)
      { bookmarks: kind === 'pdf' && bookmarks },
    )
    // the fonts drawn in a similar face for want of their bytes (docs/spec/fonts.md, Exports)
    const notice = substituted.length
      ? ` ${t('appExportPdfFontsSubstituted', { fonts: substituted.join(', ') })}`
      : ''
    // closed or replaced while rendering: nothing to report to another document
    if (!owned()) return false
    if (!isCurrent()) {
      ctx.setStatus(t('appExportPdfCanceled'))
      return false
    }
    if (take) {
      take(bytes)
      return true
    }
    const ok = await ctx.host.exportFile({ name, bytes, mimeType: 'application/pdf' })
    if (!owned()) return false
    ctx.setStatus(
      ok
        ? (groups > 1
            ? t('appExportedPdfMixed', { path: name, n: groups })
            : t('appExportedPdf', { path: name })) + notice
        : t('appExportPdfCanceled'),
    )
    return ok
  } catch (error) {
    if (!owned()) return false
    const cancelled =
      !isCurrent() ||
      isPlatformCancellation(error) ||
      (error instanceof Error && error.name === 'PdfExportCancelled')
    ctx.setStatus(
      cancelled
        ? t('appExportPdfCanceled')
        : t('appExportPdfFailed', {
            error: error instanceof Error ? error.message : String(error),
          }),
    )
    return false
  }
}

/**
 * Park the export until the preview mounts; the controller effect re-runs it and settles
 * the promise. A preview the export opened closes again when it settles, so the user is
 * back where they were (docs/spec/docs-pdf-export.md, Progress).
 */
function deferExportToPreview(
  ctx: FileActionContext,
  take: PdfTake | undefined,
  onPage: ExportProgress | undefined,
  kind: PdfExportKind,
  bookmarks: boolean,
): Promise<boolean> {
  return new Promise<boolean>((done) => {
    const prev = ctx.pendingMixedExportRef.current
    const entry: PendingPdfExport = {
      take,
      ...(onPage ? { onPage } : {}),
      kind,
      bookmarks,
      // a superseded export hands over the preview it opened
      openedPreview: prev ? !!prev.openedPreview : !document.querySelector('.pagination-preview'),
      resolve: (ok) => {
        if (entry.openedPreview) ctx.setShowPagePreview(false)
        done(ok)
      },
    }
    if (prev) {
      prev.openedPreview = false
      prev.resolve(false)
    }
    ctx.pendingMixedExportRef.current = entry
    ctx.setShowPagePreview(true)
    ctx.bumpPendingExportTick()
  })
}

// Concurrent exports would trample each other's pv-print-skip classes; while one
// is rendering, further calls report busy. A parked deferral must not hold the
// flag (its resume call has to get through), so the defer path returns without
// await: the finally runs at return time and the flag clears while it is parked.
let printJobActive = false

/**
 * Every sheet of the pagination preview at its own paper size, rendered in one pass
 * so each face is embedded once; a closed preview opens first. Resolves true only
 * when the PDF reached its destination (the shell's export, or `take`).
 */
export async function exportPdf(
  ctx: FileActionContext,
  take?: PdfTake,
  onPage?: ExportProgress,
  kind: PdfExportKind = 'pdf',
  /** the headings as the PDF's bookmarks (docs-pdf-export.md, Bookmarks) */
  bookmarks = true,
): Promise<boolean> {
  const { doc } = ctx
  if (!doc) return false
  const owned = exportOwner(ctx.editor)
  // feedback at once, painted before any heavy work (shell.md, Long actions)
  ctx.setStatus(t(BUSY_KEY[kind]))
  await nextPaint()
  await waitForFullContent(ctx.editor?.view)
  if (!owned()) return false
  if (printJobActive) return false
  printJobActive = true
  try {
    const pages = [...document.querySelectorAll<HTMLElement>('.pagination-preview .pv-page')]
    if (pages.length === 0) return deferExportToPreview(ctx, take, onPage, kind, bookmarks)
    const sheets = pages.filter((page) => !page.classList.contains('pv-print-skip'))
    // every sheet marked for a print job still in flight: busy, not a fresh preview
    if (sheets.length === 0) return false
    return await exportPreviewPdf(ctx, doc.fileName, sheets, take, onPage, kind, bookmarks)
  } finally {
    printJobActive = false
  }
}

// The user's PDF or page-image export in flight: another request joins it
// (docs/spec/docs-pdf-export.md, Progress). One per editor frame, as `printJobActive`.
let userExport: Promise<boolean> | null = null

/**
 * File › Export PDF, File › Export Pages as Images and the preview's Export PDF: shows
 * the export busy at once, and joins the export already running instead of starting
 * another one or returning silently.
 */
export function runUserExport(ctx: FileActionContext, kind: PdfExportKind): Promise<boolean> {
  if (userExport) return userExport
  ctx.setExportBusy?.(true)
  const promise = (kind === 'pdf' ? exportPdf(ctx) : exportImages(ctx)).finally(() => {
    if (userExport === promise) userExport = null
    ctx.setExportBusy?.(false)
  })
  userExport = promise
  return promise
}

/** PNG resolution of "Export as Images" (2x the 96 dpi screen page) */
const IMAGE_EXPORT_DPI = 192

/**
 * Export Pages as Images: the PDF export renders in memory, PDF.js draws each page
 * into a PNG, and one destination gets the PNG (one page) or a ZIP of all pages.
 * Resolves true only when that file was written (or `take` took it).
 */
export async function exportImages(
  ctx: FileActionContext,
  take?: ExportTake,
  onPage?: ExportProgress,
): Promise<boolean> {
  const { doc, editor } = ctx
  if (!doc) return false
  const isCurrent = exportOwner(editor)
  ctx.setStatus(t('appExportingImages'))
  // `thrown` decides the toast's Report on GitHub (none for a refused file name)
  const fail = (error: string, thrown?: unknown) => {
    if (isCurrent()) {
      const message = t('appExportImagesFailed', { error })
      ctx.setStatus(message)
      showToast(message, 'error', thrown)
    }
    return false
  }
  let pdf: Uint8Array | undefined
  const rendered = await exportPdf(
    ctx,
    (bytes) => {
      pdf = bytes
    },
    onPage,
    'images',
  )
  if (!rendered || !pdf) return false
  const stem = fileStem(doc.fileName)
  try {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const { default: workerUrl } = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
    const task = pdfjs.getDocument({ data: pdf, useWasm: false })
    const pdfDoc = await task.promise
    try {
      const count = pdfDoc.numPages
      ctx.setStatus(t('appExportImagesProgress', { count }))
      const pad = count >= 100 ? 3 : 2
      const canvas = document.createElement('canvas')
      const images: { name: string; bytes: Uint8Array }[] = []
      for (let i = 1; i <= count; i++) {
        const page = await pdfDoc.getPage(i)
        const viewport = page.getViewport({ scale: IMAGE_EXPORT_DPI / 72 })
        canvas.width = Math.round(viewport.width)
        canvas.height = Math.round(viewport.height)
        await page.render({ canvas, viewport }).promise
        page.cleanup()
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
        if (!blob) return fail('PNG encoding failed')
        images.push({
          name: `${stem}-${String(i).padStart(pad, '0')}.png`,
          bytes: new Uint8Array(await blob.arrayBuffer()),
        })
        if (!isCurrent()) return false
        onPage?.(i, count)
      }
      const file =
        images.length === 1
          ? { ...images[0]!, mimeType: 'image/png' }
          : {
              name: `${stem}-pages.zip`,
              bytes: await zipFiles(images),
              mimeType: 'application/zip',
            }
      const ok = await (take ?? ctx.host.exportFile)(file)
      if (!isCurrent()) return false
      ctx.setStatus(
        ok ? t('appExportImagesDone', { count, dir: file.name }) : t('appExportImagesCanceled'),
      )
      return ok
    } finally {
      await task.destroy()
    }
  } catch (err) {
    if (isPlatformCancellation(err)) {
      if (isCurrent()) ctx.setStatus(t('appExportImagesCanceled'))
      return false
    }
    return fail(String(err), err)
  }
}

/** What File › Export writes: a PDF, the pages as images, a standalone HTML page or an EPUB. */
export type DocsExportFormat = 'pdf' | 'images' | 'html' | 'epub'

/**
 * One Export menu file through its own export, handed back instead of written (the
 * workspace control's export, docs/spec/agent-rpc.md); null when it did not finish
 * (another export running, the preview closed, the document replaced).
 */
export async function exportFile(
  ctx: FileActionContext,
  format: DocsExportFormat,
  onPage?: ExportProgress,
  settings?: ExportSettings,
): Promise<ExportedFile | null> {
  let file = null as ExportedFile | null
  const take: ExportTake = async (taken) => {
    file = taken
    return true
  }
  if (format === 'pdf') {
    const name = `${fileStem(ctx.doc?.fileName ?? '')}.pdf`
    const restore = await showMarkup(ctx, settings?.markup)
    try {
      const taken = await exportPdf(
        ctx,
        (bytes) => {
          file = { name, bytes, mimeType: 'application/pdf' }
        },
        onPage,
        'pdf',
        exportSettingsFor('pdf', settings).bookmarks,
      )
      if (taken && file) ctx.setStatus(t('appExportedPdf', { path: name }))
    } finally {
      restore()
    }
  } else if (format === 'images') await exportImages(ctx, take, onPage)
  else if (format === 'epub')
    // no dialog: the option group's values, the first heading as the book's title
    await exportEpub(ctx, take, { ...exportSettingsFor('epub', settings), headingTitle: true })
  else await exportHtml(ctx, take)
  return file
}

/**
 * Review's markup view an export asks for, until `restore` puts the editor's own back
 * (docs/spec/docs-pdf-export.md, Markup).
 */
async function showMarkup(ctx: FileActionContext, markup?: PdfMarkup): Promise<() => void> {
  const { revisionDisplay: before, setRevisionDisplay: set } = ctx
  if (!markup || !before || !set || before === markup) return () => {}
  // a preview laid out in the other view would hand over its sheets: it opens again
  ctx.setShowPagePreview(false)
  set(markup)
  await nextPaint()
  return () => set(before)
}

async function zipFiles(
  files: { name: string; bytes: string | Uint8Array }[],
): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  for (const file of files) zip.file(file.name, file.bytes)
  return zip.generateAsync({ type: 'uint8array' })
}

/** How an EPUB is written: the menu's defaults unless given (conversions.md 10.7). */
interface EpubExportOptions {
  /** a table of contents from Heading 1 and 2 (default); off lists the chapters only */
  toc?: boolean
  /** the first heading's text as the title, else the file name (the menu uses the name) */
  headingTitle?: boolean
}

/**
 * File › Export › EPUB (docs/spec/viewers.md, Docs and Markdown export to EPUB): the
 * document's content through `@gladoffice/ebook/html-epub`, loaded on use, handed to
 * `take` (the workspace control's export) or to the shell's export. Resolves true only
 * when the file reached its destination.
 */
export async function exportEpub(
  ctx: Pick<FileActionContext, 'doc' | 'editor' | 'setStatus' | 'host'>,
  take?: ExportTake,
  options: EpubExportOptions = {},
): Promise<boolean> {
  const { doc, editor } = ctx
  if (!doc || !editor || editor.isDestroyed) return false
  const isCurrent = exportOwner(editor)
  // feedback at once, painted before the document is read (shell.md, Long actions)
  ctx.setStatus(t('appExportingEpub'))
  await nextPaint()
  await waitForFullContent(editor.view)
  if (!isCurrent()) return false
  // the content's markup now: later edits do not change this export
  const html = (editor.view.dom as HTMLElement).innerHTML
  const stem = fileStem(doc.fileName)
  const heading = options.headingTitle ? firstHeading(editor) : ''
  const title = heading || stem
  const name = `${stem}.epub`
  try {
    const [{ htmlToEpub }, { documentLanguage }] = await Promise.all([
      import('@gladoffice/ebook/html-epub'),
      import('@gladoffice/templates/detect-lang'),
    ])
    const { lang } = documentLanguage(
      editor.state.doc.textBetween(0, editor.state.doc.content.size, '\n'),
      getLang(),
    )
    const bytes = await htmlToEpub(html, { title, language: lang, toc: options.toc })
    if (!isCurrent()) return false
    const ok = await (take ?? ctx.host.exportFile)({
      name,
      bytes,
      mimeType: 'application/epub+zip',
    })
    if (!isCurrent()) return false
    ctx.setStatus(ok ? t('appExportedEpub', { path: name }) : t('appExportEpubCanceled'))
    return ok
  } catch (error) {
    if (!isCurrent()) return false
    ctx.setStatus(
      isPlatformCancellation(error)
        ? t('appExportEpubCanceled')
        : t('appExportEpubFailed', { error: String(error) }),
    )
    return false
  }
}

/** The text of the document's first heading, or '' when it has none. */
function firstHeading(editor: Editor): string {
  let text = ''
  editor.state.doc.descendants((node) => {
    if (text) return false
    if (node.type.name === 'docHeading') {
      text = node.textContent.trim()
      return false
    }
    return true
  })
  return text
}

/** Resolves true only when the HTML file reached its destination (or `take` took it). */
export async function exportHtml(
  ctx: Pick<FileActionContext, 'doc' | 'editor' | 'setStatus' | 'host'>,
  take?: ExportTake,
  format: 'single' | 'folder' = 'single',
  /** how much of each font goes in (docs/spec/font-embedding.md, 7) */
  fontScope: FontEmbedScope = 'slices',
): Promise<boolean> {
  const { doc, editor } = ctx
  if (!doc || !editor || editor.isDestroyed) return false
  const isCurrent = exportOwner(editor)
  // feedback at once, painted before the document is read (shell.md, Long actions)
  ctx.setStatus(t('appExportingHtml'))
  await nextPaint()
  // the HTML writer loads on use: no part of Docs' first open
  const [{ documentLanguage }, { buildStandaloneHtml, htmlExportFiles }] = await Promise.all([
    import('@gladoffice/templates/detect-lang'),
    import('./html-export'),
    waitForFullContent(editor.view),
  ])
  if (!isCurrent()) return false
  const root = editor.view.dom as HTMLElement
  const textWidthPx = Number.parseFloat(
    getComputedStyle(root).getPropertyValue('--section-content-w'),
  )
  const html = buildStandaloneHtml(root, {
    title: fileStem(doc.fileName),
    // the language of the document's text, else the interface's (docs/spec/editors.md)
    ...documentLanguage(
      editor.state.doc.textBetween(0, editor.state.doc.content.size, '\n'),
      getLang(),
    ),
    textWidthPx: Number.isFinite(textWidthPx) ? textWidthPx : root.clientWidth,
    styles: doc.parsed.styles,
  })
  const name =
    format === 'folder' ? `${fileStem(doc.fileName)}-html.zip` : `${fileStem(doc.fileName)}.html`
  try {
    const fonts = await pictureFonts({ scope: fontScope })(root)
    if (!isCurrent()) return false
    if (fonts && /url\(\s*["']?(?!data:)[^"')\s]/i.test(fonts.cssText))
      throw new Error(t('appExportHtmlFontUnavailable'))
    const files = await htmlExportFiles(html, fonts ? fonts.cssText : '', format)
    if (!isCurrent()) return false
    const bytes =
      format === 'single'
        ? new TextEncoder().encode(files.get('index.html') as string)
        : await zipFiles([...files].map(([name, bytes]) => ({ name, bytes })))
    if (!isCurrent()) return false
    const ok = await (take ?? ctx.host.exportFile)({
      name,
      bytes,
      mimeType: format === 'single' ? 'text/html' : 'application/zip',
    })
    if (!isCurrent()) return false
    ctx.setStatus(ok ? t('appExportedHtml', { path: name }) : t('appExportHtmlCanceled'))
    return ok
  } catch (error) {
    if (!isCurrent()) return false
    ctx.setStatus(
      isPlatformCancellation(error)
        ? t('appExportHtmlCanceled')
        : t('appExportHtmlFailed', { error: String(error) }),
    )
    return false
  }
}
