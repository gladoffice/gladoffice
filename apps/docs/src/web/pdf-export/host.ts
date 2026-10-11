// SPDX-License-Identifier: Apache-2.0
/**
 * The browser host's PDF and page-image export (docs/spec/docs-pdf-export.md, Browser
 * host methods): the Docs renderer's desktop contract (`exportPdf`, `printPdfBuffer`,
 * `saveMergedPdf`, `pickExportImagesTarget`, `takeExportPdf`, `writeExportImage`)
 * implemented over the pagination preview's sheets, plus `finishExportImages`, which
 * writes the collected page images as one PNG or one ZIP. Every file goes through the
 * shell's export (`EditorContext.exportFile`) or `platform.files.export`; nothing here
 * saves the document.
 */
import { isPlatformCancellation, type EditorContext, type OfficeFile } from '@gladoffice/platform'
import { t } from '@gladoffice/docs-core/i18n/locale'

type Result = { ok: boolean; path?: string; error?: string }

export interface PdfExportHostOptions {
  context: Pick<EditorContext, 'exportFile' | 'platform'>
  /** The editor's root: its pagination preview holds the sheets. */
  root(): ParentNode | null
  /**
   * The live document's guard, taken when an export starts: null when the document is
   * closed; afterwards false once it closed or another document replaced it.
   */
  owner(): (() => boolean) | null
  /** The renderer (lazy `render.ts` by default; tests inject one). */
  render?(sheets: HTMLElement[], isCurrent: () => boolean): Promise<Uint8Array>
}

const SOURCE_SUFFIX = /\.(?:docx|docm|dotx|dotm|md|markdown|txt|html?|doc|odt|rtf)$/i
const STAGED_PDF = /^gladoffice-pages:[\w-]+\.pdf$/

export function createPdfExportHost(options: PdfExportHostOptions) {
  const render =
    options.render ??
    (async (sheets: HTMLElement[], isCurrent: () => boolean) =>
      (await import('./render')).renderSheets(sheets, isCurrent))
  /** PDFs rendered for a page-image export, by staging name: never written. */
  const stagedPdfs = new Map<string, Uint8Array>()
  /** Page images collected for a page-image export, by staging name. */
  const stagedImages = new Map<string, { name: string; bytes: Uint8Array }[]>()

  /** The owning preview's printable sheets (Print's range marks the others). */
  const sheets = () =>
    Array.from(
      options
        .root()
        ?.querySelectorAll<HTMLElement>('.pagination-preview .pv-page:not(.pv-print-skip)') ?? [],
    )

  const exportFile = async (file: OfficeFile): Promise<boolean> => {
    if (options.context.exportFile) return options.context.exportFile(file)
    try {
      await options.context.platform.files.export(file)
      return true
    } catch (error) {
      if (isPlatformCancellation(error)) return false
      throw error
    }
  }

  /** Writes `bytes` unless the export no longer belongs to the live document. */
  const write = async (
    isCurrent: () => boolean,
    name: string,
    bytes: Uint8Array,
    mimeType: string,
  ): Promise<Result> => {
    if (!isCurrent()) return { ok: false }
    const file = { id: crypto.randomUUID(), name, bytes, mimeType, lastModified: Date.now() }
    try {
      if (!(await exportFile(file))) return { ok: false }
    } catch (error) {
      if (!isCurrent()) return { ok: false }
      throw error
    }
    return isCurrent() ? { ok: true, path: name } : { ok: false }
  }

  /** Renders the printable sheets; null when the export was cancelled on the way. */
  const renderOwned = async (): Promise<
    { bytes: Uint8Array; isCurrent: () => boolean } | Result
  > => {
    const owned = options.owner()
    if (!owned) return { ok: false }
    const pages = sheets()
    if (pages.length === 0) return { ok: false, error: t('appExportNoPages') }
    const isCurrent = () => owned() && pages.every((page) => page.isConnected)
    try {
      const bytes = await render(pages, isCurrent)
      return isCurrent() ? { bytes, isCurrent } : { ok: false }
    } catch (error) {
      if (!isCurrent() || (error instanceof Error && error.name === 'PdfExportCancelled'))
        return { ok: false }
      throw error
    }
  }

  const pdfName = (defaultName: string) => `${defaultName.replace(SOURCE_SUFFIX, '')}.pdf`

  return {
    /** Browser PDFs come only from the preview's sheets, rendered in one pass. */
    pdfFromPreview: true as const,

    /** The printable sheets as a PDF file, each at its own size (the twips are the desktop's). */
    async exportPdf(
      defaultName: string,
      _widthTwips?: number,
      _heightTwips?: number,
      outPath?: string,
    ): Promise<Result> {
      const rendered = await renderOwned()
      if (!('bytes' in rendered)) return rendered
      if (outPath && STAGED_PDF.test(outPath)) {
        stagedPdfs.set(outPath, rendered.bytes)
        return { ok: true, path: outPath }
      }
      return write(rendered.isCurrent, pdfName(defaultName), rendered.bytes, 'application/pdf')
    },

    /** The printable sheets as PDF bytes, each at its own size (the twips are the desktop's). */
    async printPdfBuffer(
      _widthTwips?: number,
      _heightTwips?: number,
    ): Promise<{ ok: boolean; base64?: string; error?: string }> {
      const rendered = await renderOwned()
      if (!('bytes' in rendered)) return rendered
      return { ok: true, base64: toBase64(rendered.bytes) }
    },

    async saveMergedPdf(defaultName: string, parts: string[], outPath?: string): Promise<Result> {
      const owned = options.owner()
      if (!owned) return { ok: false }
      const { PDFDocument } = await import('pdf-lib')
      const merged = await PDFDocument.create()
      for (const part of parts) {
        const source = await PDFDocument.load(fromBase64(part))
        const pages = await merged.copyPages(source, source.getPageIndices())
        for (const page of pages) merged.addPage(page)
      }
      const bytes = await merged.save()
      if (outPath && STAGED_PDF.test(outPath)) {
        if (!owned()) return { ok: false }
        stagedPdfs.set(outPath, bytes)
        return { ok: true, path: outPath }
      }
      return write(owned, pdfName(defaultName), bytes, 'application/pdf')
    },

    /** No folder picker in a browser: an in-memory staging name; the destination comes at the end. */
    async pickExportImagesTarget(): Promise<{ dir: string; pdfPath: string } | null> {
      stagedPdfs.clear()
      stagedImages.clear()
      const id = crypto.randomUUID()
      stagedImages.set(id, [])
      return { dir: id, pdfPath: `gladoffice-pages:${id}.pdf` }
    },

    async takeExportPdf(
      pdfPath: string,
    ): Promise<{ ok: boolean; base64?: string; error?: string }> {
      const bytes = stagedPdfs.get(pdfPath)
      stagedPdfs.delete(pdfPath)
      return bytes ? { ok: true, base64: toBase64(bytes) } : { ok: false }
    },

    async writeExportImage(dir: string, fileName: string, pngBase64: string): Promise<Result> {
      const images = stagedImages.get(dir)
      if (!images) return { ok: false, error: t('appExportImagesEnded') }
      images.push({ name: fileName, bytes: fromBase64(pngBase64) })
      return { ok: true, path: fileName }
    },

    /** One PNG for a one-page document, otherwise `<stem>-pages.zip`. */
    async finishExportImages(dir: string): Promise<Result> {
      const images = stagedImages.get(dir)
      stagedImages.delete(dir)
      const owned = options.owner()
      if (!images?.length || !owned) return { ok: false }
      if (images.length === 1) return write(owned, images[0]!.name, images[0]!.bytes, 'image/png')
      const { default: JSZip } = await import('jszip')
      const zip = new JSZip()
      for (const image of images) zip.file(image.name, image.bytes)
      const bytes = await zip.generateAsync({ type: 'uint8array' })
      const stem = images[0]!.name.replace(/-\d+\.png$/i, '')
      return write(owned, `${stem}-pages.zip`, bytes, 'application/zip')
    },
  }
}

export type PdfExportHost = ReturnType<typeof createPdfExportHost>

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  return btoa(binary)
}

function fromBase64(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
}
