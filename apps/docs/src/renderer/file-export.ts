// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import type { Editor } from '@tiptap/core'
import { isPlatformCancellation } from '@gladoffice/platform'
import type { ExportedFile } from '../web/host'
import { exportedText } from '@gladoffice/docs-core/editor/headings'
import { waitForFullContent } from '@gladoffice/docs-core/phased-content'
import { getLang, t } from '@gladoffice/docs-core/i18n/locale'
import { documentFonts } from './gladoffice-fonts'
import type {
  PdfTake,
  ExportTake,
  ExportProgress,
  FileActionContext,
  PendingPdfExport,
} from './file-actions'
import { fileLifecycle } from './file-load'
import { infoAccess } from './info-access'

const SOURCE_SUFFIX = /\.(?:docx|docm|dotx|dotm|gladdoc|md|markdown|txt|html?|doc|odt|rtf)$/i
export const fileStem = (name: string) => name.replace(SOURCE_SUFFIX, '')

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

/**
 * The language and title a PDF names: Info's, else the styles' language or the text's own; and
 * whether Check Accessibility finds nothing that PDF/UA forbids.
 */
async function named(ctx: FileActionContext) {
  const [{ documentLanguage }, { checkEditor, meetsPdfUa }] = await Promise.all([
    import('@gladoffice/templates/detect-lang'),
    import('@gladoffice/docs-core/accessibility'),
  ])
  const { title, language } = await infoAccess(ctx).read()
  const own = language?.[0] ?? ctx.doc?.parsed.docDefaults?.lang
  const text = ctx.editor ? exportedText(ctx.editor.state.doc) : ''
  return {
    title,
    lang: own ?? (documentLanguage(text, '').lang || undefined),
    accessible: !!ctx.editor && meetsPdfUa(checkEditor(ctx.editor, { title, languages: language })),
  }
}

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
    const { bytes, substituted, pictureTexts } = await renderSheets(
      sheets,
      isCurrent,
      fonts,
      (n, total) => {
        if (owned()) ctx.setStatus(t(PAGE_KEY[kind], { n, total }))
        onPage?.(n, total)
      },
      // the headings as bookmarks, in a PDF of the user's (docs-pdf-export.md, Bookmarks)
      {
        bookmarks: kind === 'pdf' && bookmarks,
        tagged: kind === 'pdf' ? await named(ctx) : undefined,
      },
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
      take(bytes, pictureTexts)
      return true
    }
    if (!(await ctx.host.exportFile({ name, bytes, mimeType: 'application/pdf' }))) {
      if (owned()) ctx.setStatus(t('appExportPdfCanceled'))
      return false
    }
    // the file is written: a notice that fails to load changes nothing
    const unfound = await import('@gladoffice/pdf-text/picture-notice')
      .then((m) => m.pictureNotice(getLang(), pictureTexts))
      .catch(() => '')
    if (!owned()) return false
    ctx.setStatus(
      (groups > 1
        ? t('appExportedPdfMixed', { path: name, n: groups })
        : t('appExportedPdf', { path: name })) +
        notice +
        (unfound && ` ${unfound}`),
    )
    return true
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
  ctx.host.onBusy?.(t(BUSY_KEY[kind]))
  const promise = (kind === 'pdf' ? exportPdf(ctx) : exportImages(ctx)).finally(() => {
    if (userExport === promise) userExport = null
    ctx.setExportBusy?.(false)
    ctx.host.onBusy?.(null)
  })
  userExport = promise
  return promise
}

// Images, EPUB, HTML and the workspace control's export load on first use, out of Docs' first
// open (quality.md, Budgets). The click's feedback and the document it exports are taken here,
// at once, so a document replaced while that code loads is not exported (shell.md, Long actions).
const more = () => import('./file-export-more')
export type ExportCtx = Pick<FileActionContext, 'doc' | 'editor' | 'setStatus' | 'host'> &
  Partial<
    Pick<
      FileActionContext,
      | 'footnotes'
      | 'endnotes'
      | 'comments'
      | 'sections'
      | 'header'
      | 'footer'
      | 'hfVariants'
      | 'sectionHfEdits'
      | 'hfLinks'
      | 'docInfo'
      | 'removePersonalInfo'
      | 'removePersonalInfoDirty'
    >
  >

/** `run` once that code is here; a load that fails (offline) replaces "Exporting…" with why
 * (quality.md, Nothing spins forever) */
function withMore(
  ctx: ExportCtx,
  isCurrent: () => boolean,
  failed: 'appExportImagesFailed' | 'appExportEpubFailed' | 'appExportHtmlFailed',
  run: (m: typeof import('./file-export-more')) => Promise<boolean>,
): Promise<boolean> {
  return more().then(run, (error: unknown) => {
    if (isCurrent()) ctx.setStatus(t(failed, { error: String(error) }))
    return false
  })
}

/**
 * Export Pages as Images: the PDF export renders in memory, PDF.js draws each page
 * into a PNG, and one destination gets the PNG (one page) or a ZIP of all pages.
 * Resolves true only when that file was written (or `take` took it).
 */
export function exportImages(
  ctx: FileActionContext,
  take?: ExportTake,
  onPage?: ExportProgress,
): Promise<boolean> {
  if (!ctx.doc) return Promise.resolve(false)
  const isCurrent = exportOwner(ctx.editor)
  ctx.setStatus(t('appExportingImages'))
  return withMore(ctx, isCurrent, 'appExportImagesFailed', (m) =>
    m.exportImagesFrom(ctx, isCurrent, take, onPage),
  )
}

/** What File › Export writes: a PDF, the pages as images, a standalone HTML page or an EPUB. */
export type DocsExportFormat = 'pdf' | 'images' | 'html' | 'epub'

/**
 * One Export menu file through its own export, handed back instead of written (the
 * workspace control's export, docs/spec/agent-rpc.md); null when it did not finish
 * (another export running, the preview closed, the document replaced).
 */
export function exportFile(
  ...args: Parameters<typeof import('./file-export-more').exportFile>
): Promise<ExportedFile | null> {
  return more().then((m) => m.exportFile(...args))
}

/**
 * File › Export › EPUB (docs/spec/viewers.md, Docs and Markdown export to EPUB); resolves
 * true only when the file reached its destination.
 */
export function exportEpub(
  ctx: ExportCtx,
  ...rest: Parameters<typeof import('./file-export-more').exportEpubFrom> extends [
    unknown,
    unknown,
    ...infer R,
  ]
    ? R
    : never
): Promise<boolean> {
  const { doc, editor } = ctx
  if (!doc || !editor || editor.isDestroyed) return Promise.resolve(false)
  const isCurrent = exportOwner(editor)
  ctx.setStatus(t('appExportingEpub'))
  return withMore(ctx, isCurrent, 'appExportEpubFailed', (m) =>
    m.exportEpubFrom(ctx, isCurrent, ...rest),
  )
}

/** Resolves true only when the HTML file reached its destination (or `take` took it). */
export function exportHtml(
  ctx: ExportCtx,
  ...rest: Parameters<typeof import('./file-export-more').exportHtmlFrom> extends [
    unknown,
    unknown,
    ...infer R,
  ]
    ? R
    : never
): Promise<boolean> {
  const { doc, editor } = ctx
  if (!doc || !editor || editor.isDestroyed) return Promise.resolve(false)
  const isCurrent = exportOwner(editor)
  ctx.setStatus(t('appExportingHtml'))
  return withMore(ctx, isCurrent, 'appExportHtmlFailed', (m) =>
    m.exportHtmlFrom(ctx, isCurrent, ...rest),
  )
}
