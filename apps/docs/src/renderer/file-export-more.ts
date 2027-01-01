// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Docs' image, EPUB and HTML exports and the workspace control's export, split out of
// file-export.ts so they load on first use (quality.md, Budgets); file-export.ts begins each
// export in the click and hands over the document's owner.
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { isPlatformCancellation } from '@gladoffice/platform'
import type { ExportedFile } from '../web/host'
import {
  exportSettingsFor,
  type ExportSettings,
  type PdfMarkup,
} from '@gladoffice/platform/export-settings'
import { exportContent, type ExportNote } from '@gladoffice/docs-core/export-content'
import {
  coverPageEnd,
  documentBook,
  wordsOf,
  type BookLoss,
} from '@gladoffice/docs-core/book-export'
import { exportedText } from '@gladoffice/docs-core/editor/headings'
import { withStrips } from '@gladoffice/docs-core/editor/hf-sections'
import { sectionsInText } from '@gladoffice/docs-core/editor/sections-in-text'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import { openedGitFileInfo } from '../web/git-file-info'
import { infoToSave } from './doc-state'
import { noteMarkText } from '@gladoffice/docs-core/note-format'
import { waitForFullContent } from '@gladoffice/docs-core/phased-content'
import { t, getLang } from '@gladoffice/docs-core/i18n/locale'
import { showToast } from '@gladoffice/ui/toast-bus'
import { pictureFonts } from '@gladoffice/fonts/picture'
import type { FontEmbedScope } from '@gladoffice/platform/font-embed'
import type { ExportTake, ExportProgress, FileActionContext } from './file-actions'
import { leftOutOfPage } from './page-words'
import {
  exportHtml,
  exportEpub,
  exportImages,
  exportPdf,
  fileStem,
  type DocsExportFormat,
  type ExportCtx,
} from './file-export'

/**
 * What the page alone does not tell of the document: what of it is written, its notes, and the
 * bookmarks links lead to.
 */
function besidePage({ doc, editor, footnotes, endnotes }: ExportCtx) {
  const { blocks, noteNumbers = {} } = doc!.parsed
  const source = editor!.getJSON()
  const walk = exportContent(source, { footnote: footnotes, endnote: endnotes }, blocks)
  const { document, notes, hidden } = walk
  // once notes were added or removed, the marks in the text count on without those in captions
  // and text boxes
  const numberRead = ({ kind, id }: ExportNote) => noteNumbers[`${kind}:${id}`]
  const read = notes.every((note) => note.num === undefined || note.num === numberRead(note))
  const count = { footnote: 0, endnote: 0 }
  return {
    document,
    hidden,
    leftOut: leftOutOfPage(editor!, source, walk),
    notes: notes.map((note) => {
      const number = () => (read && numberRead(note)) || ++count[note.kind]
      return { ...note, label: note.mark || noteMarkText(note.kind, number()) }
    }),
    targets: new Map(
      document.content!.flatMap(({ attrs }): [string, string[]][] =>
        attrs?.targets ? [[String(attrs.docxIndex), attrs.targets]] : [],
      ),
    ),
  }
}

/** PNG resolution of "Export as Images" (2x the 96 dpi screen page) */
const IMAGE_EXPORT_DPI = 192

/**
 * Export Pages as Images: the PDF export renders in memory, PDF.js draws each page
 * into a PNG, and one destination gets the PNG (one page) or a ZIP of all pages.
 * Resolves true only when that file was written (or `take` took it).
 */
export async function exportImagesFrom(
  ctx: FileActionContext,
  isCurrent: () => boolean,
  take?: ExportTake,
  onPage?: ExportProgress,
): Promise<boolean> {
  const { doc } = ctx
  if (!doc) return false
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
        (bytes, pictureTexts) => {
          file = { name, bytes, mimeType: 'application/pdf', pictureTexts }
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
export interface EpubExportOptions {
  /** a table of contents from Heading 1 and 2 (default); off lists the chapters only */
  toc?: boolean
  /** the first heading's text as the title, else the file name (the menu uses the name) */
  headingTitle?: boolean
}

/** The Info an export writes: the session's or the file's, without what a save would scrub. */
function infoOf(ctx: ExportCtx): DocInfo {
  const { doc, docInfo, removePersonalInfo = false, removePersonalInfoDirty = false } = ctx
  const info =
    docInfo ??
    openedGitFileInfo() ??
    readDocInfo(doc!.parsed.internal.originalBytes ?? new Uint8Array())
  return infoToSave({ doc, docInfo: info, removePersonalInfo, removePersonalInfoDirty })!
}

const LOSS_TEXTS = {
  headers: 'appEpubNoHeaders',
  comments: 'appEpubNoComments',
  hidden: 'appEpubNoHidden',
  vertical: 'appEpubNoVertical',
} as const satisfies Record<BookLoss, string>

/**
 * File › Export › EPUB (docs/spec/viewers.md, Docs and Markdown export to EPUB): the
 * document's content through `@gladoffice/ebook/html-epub`, loaded on use, handed to
 * `take` (the workspace control's export) or to the shell's export. Resolves true only
 * when the file reached its destination.
 */
export async function exportEpubFrom(
  ctx: ExportCtx,
  isCurrent: () => boolean,
  take?: ExportTake,
  options: EpubExportOptions = {},
): Promise<boolean> {
  const { doc, editor } = ctx
  if (!doc || !editor) return false
  await nextPaint()
  const [{ buildBookHtml }] = await Promise.all([
    import('./html-export'),
    waitForFullContent(editor.view),
  ])
  if (!isCurrent()) return false
  // the content's markup now: later edits do not change this export
  const { document, hidden, ...page } = besidePage(ctx)
  const sections = sectionsInText(editor.state.doc, ctx.sections ?? [], doc.parsed)
  const book = documentBook({
    text: editor.state.doc,
    sections,
    info: infoOf(ctx),
    strips: withStrips({
      sections: sections.map(({ info }) => info),
      edits: ctx.sectionHfEdits ?? {},
      links: ctx.hfLinks ?? {},
      docStrips: ctx.hfVariants && {
        header: ctx.header ?? null,
        footer: ctx.footer ?? null,
        variants: ctx.hfVariants,
      },
      parsed: doc.parsed,
    }),
    comments: ctx.comments ?? [],
    hidden,
  })
  const coverEnd = coverPageEnd(editor.getJSON().content, doc.parsed.blocks)
  const html = buildBookHtml(editor.view.dom as HTMLElement, {
    styles: doc.parsed.styles,
    ...page,
    coverEnd:
      coverEnd < 0 ? null : editor.view.nodeDOM(editor.state.doc.resolve(0).posAtIndex(coverEnd)),
  })
  const stem = fileStem(doc.fileName)
  const name = `${stem}.epub`
  try {
    const [{ htmlToEpub }, { documentLanguage }] = await Promise.all([
      import('@gladoffice/ebook/html-epub'),
      import('@gladoffice/templates/detect-lang'),
    ])
    // not of the hidden text, which the book leaves out
    const { lang, dir } = documentLanguage(wordsOf(document), getLang())
    let lostPictures = false
    const bytes = await htmlToEpub(html, {
      title: book.title ?? stem,
      authors: book.authors,
      language: book.language ?? lang,
      vertical: book.vertical,
      rtl: dir === 'rtl',
      toc: options.toc,
      headingTitle: !book.title && options.headingTitle,
      onLostPicture: () => (lostPictures = true),
    })
    if (!isCurrent()) return false
    const ok = await (take ?? ctx.host.exportFile)({
      name,
      bytes,
      mimeType: 'application/epub+zip',
    })
    if (!isCurrent()) return false
    ctx.setStatus(ok ? t('appExportedEpub', { path: name }) : t('appExportEpubCanceled'))
    const lost = book.losses.map((loss) => t(LOSS_TEXTS[loss]))
    if (lostPictures) lost.push(t('appEpubNoPictures'))
    if (ok && lost.length) showToast(lost.join(' '), 'info')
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

/** The page as an HTML document, its fonts not in it. */
export async function pageHtml(
  { doc, editor, ...ctx }: ExportCtx,
  mergeFields = false,
): Promise<string> {
  // the HTML writer loads on use: no part of Docs' first open
  const [{ documentLanguage }, { buildStandaloneHtml }] = await Promise.all([
    import('@gladoffice/templates/detect-lang'),
    import('./html-export'),
    waitForFullContent(editor!.view),
  ])
  const root = editor!.view.dom as HTMLElement
  const textWidthPx = Number.parseFloat(
    getComputedStyle(root).getPropertyValue('--section-content-w'),
  )
  return buildStandaloneHtml(root, {
    title: fileStem(doc!.fileName),
    // the language of the document's text, else the interface's (docs/spec/editors.md)
    ...documentLanguage(exportedText(editor!.state.doc), getLang()),
    textWidthPx: Number.isFinite(textWidthPx) ? textWidthPx : root.clientWidth,
    styles: doc!.parsed.styles,
    mergeFields,
    ...besidePage({ ...ctx, doc, editor }),
  })
}

/** Resolves true only when the HTML file reached its destination (or `take` took it). */
export async function exportHtmlFrom(
  ctx: ExportCtx,
  isCurrent: () => boolean,
  take?: ExportTake,
  format: 'single' | 'folder' = 'single',
  /** how much of each font goes in (docs/spec/font-embedding.md, 7) */
  fontScope: FontEmbedScope = 'slices',
): Promise<boolean> {
  const { doc, editor } = ctx
  if (!doc || !editor) return false
  await nextPaint()
  // what pageHtml waits for, first: a document replaced meanwhile is not read
  const [{ htmlExportFiles }] = await Promise.all([
    import('./html-export'),
    import('@gladoffice/templates/detect-lang'),
    waitForFullContent(editor.view),
  ])
  if (!isCurrent()) return false
  const html = await pageHtml(ctx)
  const root = editor.view.dom as HTMLElement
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
