// SPDX-License-Identifier: Apache-2.0
// Docs browser PDF and page-image export (docs/spec/docs-pdf-export.md).
import { afterEach, describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import { PDFDocument } from 'pdf-lib'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { setModuleLang, t } from '@gladoffice/docs-core/i18n/locale'
import { strings } from '@gladoffice/docs-core/i18n/strings'
import {
  exportPdf,
  type FileActionContext,
  type PendingPdfExport,
} from '../src/renderer/file-actions'
import { chooseFaces } from '../src/web/pdf-export/faces'
import { sheetPoints } from '../src/web/pdf-export/sheets'
import { createPdfExportHost, type PdfExportHostOptions } from '../src/web/pdf-export/host'

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

const style = (fontFamily: string, fontWeight = '400', fontStyle = 'normal') =>
  ({ fontFamily, fontWeight, fontStyle }) as CSSStyleDeclaration

const files = (family: string, weight?: string, fontStyle?: string) =>
  chooseFaces(style(family, weight, fontStyle)).map((face) => face.url.replace(/^.*\//, ''))

describe('Docs PDF faces', () => {
  it('Docs PDF faces map Office families to metric-compatible self-hosted faces', () => {
    expect(files(`'Calibri','Carlito GO','Noto Sans CJK SC',sans-serif`)[0]).toMatch(
      /^Carlito-Regular\.ttf/,
    )
    expect(files(`'Aptos','Aptos GO','GladOffice PUA Blank'`, '700')[0]).toMatch(/^Carlito-Bold\.ttf/)
    expect(files(`'Cambria','Caladea','Noto Serif CJK SC',serif`, '400', 'italic')[0]).toMatch(
      /^Caladea-Italic\.ttf/,
    )
    expect(files(`'Times New Roman','Liberation Serif',serif`, '700', 'italic')[0]).toMatch(
      /^LiberationSerif-BoldItalic\.ttf/,
    )
    expect(files(`'Arial','Liberation Sans',sans-serif`)[0]).toMatch(/^LiberationSans-Regular\.ttf/)
    expect(files(`'Courier New',monospace`)[0]).toMatch(/^LiberationMono-Regular\.ttf/)
    expect(files(`'Consolas','Consolas GO',monospace`)[0]).toMatch(/^LiberationMono-Regular\.ttf/)
    expect(files(`'Segoe UI','Segoe UI GO'`)[0]).toMatch(/^LiberationSans-Regular\.ttf/)
    expect(files(`'DengXian','Noto Sans CJK SC'`)[0]).toMatch(/^NotoSansSC-Regular\.ttf/)
    // a bold face exists: no synthetic bold
    const bold = chooseFaces(style('Calibri', '700'))[0]!
    expect(bold).toMatchObject({ bold: true, italic: false })
  })

  it('Docs PDF faces fall back through Carlito, Liberation Sans and Noto CJK', () => {
    const faces = files(`'Wingdings','Comic Sans MS'`)
    expect(faces.map((name) => name.replace(/\.ttf.*$/, ''))).toEqual([
      'Carlito-Regular',
      'LiberationSans-Regular',
      'NotoSansSC-Regular',
    ])
    // the CJK face has no bold or italic style: the PDF draws those synthetically
    const cjk = chooseFaces(style('SimSun', '700', 'italic'))
    expect(cjk[0]!.url).toMatch(/NotoSansSC-Regular\.ttf/)
    expect(cjk[0]).toMatchObject({ bold: false, italic: false })
    // each family appears once
    const serif = files(`'Times New Roman','Liberation Serif','Georgia',serif`)
    expect(new Set(serif).size).toBe(serif.length)
  })
})

describe('Docs PDF pages', () => {
  it("Docs PDF pages keep each sheet's paper size and orientation", () => {
    const sheet = (width: string, height: string) => {
      const element = document.createElement('div')
      element.className = 'pv-page'
      element.style.width = width
      element.style.height = height
      return element
    }
    // Letter landscape (15840 × 12240 twips) and A4 portrait (11906 × 16838 twips)
    expect(sheetPoints(sheet('1056px', '816px'))).toEqual({ width: 792, height: 612 })
    const a4 = sheetPoints(sheet(`${11906 / 15}px`, `${16838 / 15}px`))
    expect(a4.width).toBeCloseTo(595.3, 2)
    expect(a4.height).toBeCloseTo(841.9, 2)
  })
})

type ExportFile = NonNullable<EditorContext['exportFile']>

function setup(overrides: Partial<PdfExportHostOptions> = {}) {
  // each editor's own root: another editor's preview is not this export's
  const root = document.body.appendChild(document.createElement('div'))
  const preview = root.appendChild(document.createElement('div'))
  preview.className = 'pagination-preview'
  const sheets = [0, 1, 2].map((index) => {
    const sheet = preview.appendChild(document.createElement('div'))
    sheet.className = 'pv-page'
    sheet.dataset.pvPage = String(index)
    return sheet
  })
  const exported: OfficeFile[] = []
  const exportFile = vi.fn<ExportFile>(async (file) => {
    exported.push(file)
    return true
  })
  const save = vi.fn()
  const platformExport = vi.fn()
  const context = {
    exportFile,
    platform: { files: { export: platformExport, save } },
  } as unknown as EditorContext
  let current = true
  const render = vi.fn(async (pages: HTMLElement[], isCurrent: () => boolean) => {
    expect(isCurrent()).toBe(true)
    const pdf = await PDFDocument.create()
    for (const _ of pages) pdf.addPage([612, 792])
    return pdf.save()
  })
  const host = createPdfExportHost({
    context,
    root: () => root,
    owner: () => (current ? () => current : null),
    render,
    ...overrides,
  })
  return {
    host,
    sheets,
    preview,
    exported,
    exportFile,
    platformExport,
    save,
    render,
    context,
    close: () => {
      current = false
    },
  }
}

describe('Docs PDF export host', () => {
  it('Docs PDF export host writes rendered bytes through the platform export without save receipts', async () => {
    const ui = setup()
    ui.sheets[1]!.classList.add('pv-print-skip')
    const saved = vi.fn()
    window.addEventListener('gladoffice-save-complete', saved)
    const result = await ui.host.exportPdf('Quarterly Report.docx', 12240, 15840)
    window.removeEventListener('gladoffice-save-complete', saved)
    expect(result).toEqual({ ok: true, path: 'Quarterly Report.pdf' })
    expect(ui.render).toHaveBeenCalledOnce()
    expect(ui.render.mock.calls[0]![0]).toEqual([ui.sheets[0], ui.sheets[2]])
    expect(ui.exported).toHaveLength(1)
    const file = ui.exported[0]!
    expect(file).toMatchObject({ name: 'Quarterly Report.pdf', mimeType: 'application/pdf' })
    expect((await PDFDocument.load(file.bytes)).getPageCount()).toBe(2)
    expect(ui.save).not.toHaveBeenCalled()
    expect(ui.platformExport).not.toHaveBeenCalled()
    expect(saved).not.toHaveBeenCalled()
  })

  it('Docs PDF export host returns cancellation without fallback', async () => {
    const declined = setup()
    declined.exportFile.mockResolvedValueOnce(false)
    expect(await declined.host.exportPdf('A.docx', 1, 1)).toEqual({ ok: false })
    expect(declined.save).not.toHaveBeenCalled()

    // without the shell's export hook: the platform's own picker, cancelled
    const direct = setup()
    ;(direct.context as { exportFile?: unknown }).exportFile = undefined
    direct.platformExport.mockRejectedValueOnce(
      Object.assign(new DOMException('The user aborted a request.', 'AbortError')),
    )
    expect(await direct.host.exportPdf('A.docx', 1, 1)).toEqual({ ok: false })
    expect(direct.platformExport).toHaveBeenCalledOnce()
    expect(direct.save).not.toHaveBeenCalled()

    // other failures stay errors
    const failing = setup()
    failing.exportFile.mockRejectedValueOnce(new Error('disk full'))
    await expect(failing.host.exportPdf('A.docx', 1, 1)).rejects.toThrow('disk full')
  })

  it('Docs PDF export host drops renders whose document closed or changed', async () => {
    // closed before the export starts: nothing renders
    const closed = setup()
    closed.close()
    expect(await closed.host.exportPdf('A.docx', 1, 1)).toEqual({ ok: false })
    expect(closed.render).not.toHaveBeenCalled()

    // closed while rendering: no destination is requested
    const late = setup()
    late.render.mockImplementationOnce(async () => {
      late.close()
      return new Uint8Array([1, 2, 3])
    })
    expect(await late.host.exportPdf('A.docx', 1, 1)).toEqual({ ok: false })
    expect(late.exportFile).not.toHaveBeenCalled()

    // the preview closed while rendering: its sheets are gone
    const preview = setup()
    preview.render.mockImplementationOnce(async (_pages, isCurrent) => {
      preview.preview.remove()
      expect(isCurrent()).toBe(false)
      return new Uint8Array([1, 2, 3])
    })
    expect(await preview.host.exportPdf('A.docx', 1, 1)).toEqual({ ok: false })
    expect(preview.exportFile).not.toHaveBeenCalled()

    // a result that settles after the document closed is a cancellation
    const settled = setup()
    settled.exportFile.mockImplementationOnce(async () => {
      settled.close()
      return true
    })
    expect(await settled.host.exportPdf('A.docx', 1, 1)).toEqual({ ok: false })

    // no preview sheets: nothing to render
    const empty = setup()
    empty.preview.remove()
    expect(await empty.host.exportPdf('A.docx', 1, 1)).toEqual({
      ok: false,
      error: expect.any(String),
    })
    expect(empty.render).not.toHaveBeenCalled()
  })

  it('Docs PDF export host renders parts and merges them in page order', async () => {
    const ui = setup()
    const sizes: [number, number][] = [
      [792, 612],
      [595, 842],
    ]
    let call = 0
    ui.render.mockImplementation(async (pages) => {
      const pdf = await PDFDocument.create()
      for (const _ of pages) pdf.addPage(sizes[call]!)
      call += 1
      return pdf.save()
    })
    ui.sheets[2]!.classList.add('pv-print-skip')
    const first = await ui.host.printPdfBuffer(15840, 12240)
    ui.sheets[2]!.classList.remove('pv-print-skip')
    ui.sheets[0]!.classList.add('pv-print-skip')
    ui.sheets[1]!.classList.add('pv-print-skip')
    const second = await ui.host.printPdfBuffer(11906, 16838)
    expect(first.ok && second.ok).toBe(true)
    const result = await ui.host.saveMergedPdf('Mixed.docx', [first.base64!, second.base64!])
    expect(result).toEqual({ ok: true, path: 'Mixed.pdf' })
    const merged = await PDFDocument.load(ui.exported[0]!.bytes)
    expect(merged.getPages().map((page) => Object.values(page.getSize()))).toEqual([
      [792, 612],
      [792, 612],
      [595, 842],
    ])
  })

  it('Docs page-image export stages the PDF in memory and writes one PNG or one ZIP', async () => {
    const ui = setup()
    const target = (await ui.host.pickExportImagesTarget())!
    expect(target).not.toBeNull()
    expect(await ui.host.exportPdf('Report.docx', 1, 1, target.pdfPath)).toEqual({
      ok: true,
      path: target.pdfPath,
    })
    // staged in memory, never written
    expect(ui.exportFile).not.toHaveBeenCalled()
    const staged = await ui.host.takeExportPdf(target.pdfPath)
    expect(staged.ok).toBe(true)
    const bytes = Uint8Array.from(atob(staged.base64!), (c) => c.charCodeAt(0))
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(3)
    // handed over once
    expect((await ui.host.takeExportPdf(target.pdfPath)).ok).toBe(false)

    const png = (n: number) => btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, n))
    for (const n of [1, 2, 3])
      expect(await ui.host.writeExportImage(target.dir, `Report-0${n}.png`, png(n))).toMatchObject({
        ok: true,
      })
    expect(ui.exportFile).not.toHaveBeenCalled()
    expect(await ui.host.finishExportImages(target.dir)).toEqual({
      ok: true,
      path: 'Report-pages.zip',
    })
    const zipFile = ui.exported[0]!
    expect(zipFile).toMatchObject({ name: 'Report-pages.zip', mimeType: 'application/zip' })
    const zip = await JSZip.loadAsync(zipFile.bytes)
    expect(Object.keys(zip.files)).toEqual(['Report-01.png', 'Report-02.png', 'Report-03.png'])
    expect([...(await zip.file('Report-02.png')!.async('uint8array'))]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 2,
    ])

    // one page: the PNG itself
    const single = await ui.host.pickExportImagesTarget()
    await ui.host.writeExportImage(single!.dir, 'Memo-01.png', png(7))
    expect(await ui.host.finishExportImages(single!.dir)).toEqual({
      ok: true,
      path: 'Memo-01.png',
    })
    expect(ui.exported[1]).toMatchObject({ name: 'Memo-01.png', mimeType: 'image/png' })
    expect([...ui.exported[1]!.bytes]).toEqual([0x89, 0x50, 0x4e, 0x47, 7])

    // a cancelled destination
    const cancelled = await ui.host.pickExportImagesTarget()
    await ui.host.writeExportImage(cancelled!.dir, 'Memo-01.png', png(8))
    ui.exportFile.mockResolvedValueOnce(false)
    expect(await ui.host.finishExportImages(cancelled!.dir)).toEqual({ ok: false })
    // a finished or unknown target writes nothing
    expect(await ui.host.finishExportImages(cancelled!.dir)).toMatchObject({ ok: false })
    expect(ui.exported).toHaveLength(2)
  })

  it("Docs PDF export host reports its own failures in the user's language", async () => {
    const ui = setup()
    ui.preview.replaceChildren()
    const dictionary = strings.fr as Record<string, string>
    const original = { ...dictionary }
    dictionary.appExportNoPages = 'Aucune page à exporter.'
    dictionary.appExportImagesEnded = "L'export des images est terminé."
    setModuleLang('fr')
    try {
      expect(await ui.host.exportPdf('Report.docx')).toEqual({
        ok: false,
        error: 'Aucune page à exporter.',
      })
      expect(await ui.host.writeExportImage('ended', 'Report-01.png', '')).toEqual({
        ok: false,
        error: "L'export des images est terminé.",
      })
    } finally {
      setModuleLang('en')
      Object.assign(dictionary, original)
    }
  })
})

describe('Docs browser PDF export actions', () => {
  it('Docs browser PDF export renders preview pages in one pass and opens the preview first', async () => {
    setModuleLang('en')
    const host = {
      pdfFromPreview: true,
      exportPdf: vi.fn(async () => ({ ok: true, path: 'Mixed.pdf' })),
      printPdfBuffer: vi.fn(),
      saveMergedPdf: vi.fn(),
    }
    const pending: { current: PendingPdfExport | false } = { current: false }
    const ctx = {
      host,
      doc: { fileName: 'Mixed.docx', filePath: null, hash: '' },
      editor: null,
      setStatus: vi.fn(),
      pendingMixedExportRef: pending,
      setShowPagePreview: vi.fn(),
      bumpPendingExportTick: vi.fn(),
      sections: [],
      section: null,
    } as unknown as FileActionContext
    // the preview is closed: the export opens it and waits for its sheets
    const deferred = exportPdf(ctx)
    await vi.waitFor(() => expect(pending.current).not.toBe(false))
    expect(ctx.setShowPagePreview).toHaveBeenCalledWith(true)
    expect(host.exportPdf).not.toHaveBeenCalled()

    // 12 sheets: three Letter landscape, then nine A4 portrait
    const preview = document.body.appendChild(document.createElement('div'))
    preview.className = 'pagination-preview'
    for (let i = 0; i < 12; i++) {
      const sheet = preview.appendChild(document.createElement('div'))
      sheet.className = 'pv-page'
      sheet.style.width = i < 3 ? '1056px' : `${11906 / 15}px`
      sheet.style.height = i < 3 ? '816px' : `${16838 / 15}px`
    }
    const parked = pending.current as PendingPdfExport
    pending.current = false
    parked.resolve(await exportPdf(ctx, parked.outPath))
    expect(await deferred).toBe(true)
    // one pass over every sheet (no desktop chunking, so each face is embedded once)
    expect(host.exportPdf).toHaveBeenCalledExactlyOnceWith('Mixed.docx', 15840, 12240, undefined)
    expect(host.printPdfBuffer).not.toHaveBeenCalled()
    expect(host.saveMergedPdf).not.toHaveBeenCalled()
    expect(ctx.setStatus).toHaveBeenLastCalledWith(
      t('appExportedPdfMixed', { path: 'Mixed.pdf', n: 2 }),
    )

    // a print job holds every sheet: busy, without reopening or re-deferring
    for (const sheet of preview.children) sheet.classList.add('pv-print-skip')
    expect(await exportPdf(ctx)).toBe(false)
    expect(pending.current).toBe(false)
    expect(host.exportPdf).toHaveBeenCalledOnce()
    expect(ctx.setStatus).toHaveBeenLastCalledWith(t('appExportingPdf'))
  })
})
