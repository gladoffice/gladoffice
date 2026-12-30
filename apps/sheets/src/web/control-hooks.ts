// SPDX-License-Identifier: Apache-2.0
// The workspace control's history and exports of a workbook (docs/spec/agent-rpc.md,
// Workspace control): the QAT's Undo and Redo and File › Export PDF, Export CSV and
// Export TSV of the active sheet and Export HTML of the visible sheets, the file handed
// back instead of written.
import type { EditorHandle, OfficeFile, SaveFormat } from '@gladoffice/platform'
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface'
import type { ChromeActions } from '../chrome/types'
import { t } from '../renderer/i18n/locale'
import type { WorkbookExportPdfRequest } from '../shared/desktop-api'

/** What writes the Export menu's files (the bridge), here without writing them. */
export interface SheetsExportWriter {
  renderPdf(
    request: WorkbookExportPdfRequest,
    onPage?: (done: number, total: number) => void,
  ): Promise<{ bytes: Uint8Array; pictureTexts: string[]; layer: string }>
  csvBytes(content: string): Uint8Array
}

/** File › Export's formats (the conversion table reads them too; conversions.md, 10.1) */
export const SHEETS_EXPORT_FORMATS: readonly SaveFormat[] = [
  { id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' },
  { id: 'csv', extensions: ['csv'], mimeType: 'text/csv' },
  { id: 'tsv', extensions: ['tsv'], mimeType: 'text/tab-separated-values' },
  { id: 'html', extensions: ['html'], mimeType: 'text/html' },
]

const FORMULAS_PENDING =
  'The formulas were still calculating after 30 seconds; the PDF shows the results the grid had then.'

const VISUALS_MISSING =
  'Some charts or pictures were not ready and are missing from the PDF; export again.'

const opening = () => new AgentSurfaceError('stale', 'The workbook is still opening.')

export function sheetsControlHooks(
  /** the controller's latest actions (they close over its current render) */
  actions: () => ChromeActions,
  writer: SheetsExportWriter,
  closed: () => boolean,
): Required<Pick<EditorHandle, 'undo' | 'redo' | 'exportFormats' | 'exportAs'>> {
  const file = (name: string, bytes: Uint8Array, mimeType: string): OfficeFile => ({
    id: crypto.randomUUID(),
    name,
    bytes,
    mimeType,
    lastModified: Date.now(),
  })
  const checkExport = () => {
    if (closed()) throw new AgentSurfaceError('disposed', 'The workbook was closed.')
    if (actions().hasOpenEntry())
      throw new AgentSurfaceError(
        'busy',
        'The workbook is busy. Try again after the cell entry is finished.',
      )
  }
  return {
    // before the controller connects its actions answer null: nothing was undone
    undo: async () => !closed() && (await actions().undo()) === true,
    redo: async () => !closed() && (await actions().redo()) === true,
    exportFormats: () =>
      SHEETS_EXPORT_FORMATS.map((format) => ({ ...format, extensions: [...format.extensions] })),
    async exportAs(format, options) {
      checkExport()
      // asked by an AI or a batch: a partly loaded workbook loads in full first, as the
      // File menu's exports wait for a running full load (spreadsheet.md, Formats and output)
      await actions().fullLoad()
      checkExport()
      if (format === 'pdf') {
        const book = options?.settings?.workbook ? await actions().pdfSheets() : undefined
        if (book === null) throw opening()
        // an empty workbook prints its active sheet's blank page
        const sheets = book?.shown.length ? book.shown : [options?.settings?.sheet]
        const parts: Uint8Array[] = []
        const notices = new Set<string>()
        let name = ''
        const inPicture: string[] = []
        let text = ''
        for (const sheet of sheets) {
          const request = await actions().pdfExportRequest(sheet)
          if (!request) throw opening()
          if (typeof request === 'string') {
            // one of several sheets with every row hidden prints no page; other reasons fail
            const more = parts.length > 0 || sheet !== sheets.at(-1)
            if (more && request === t('appPrintNothing')) continue
            throw new AgentSurfaceError('invalid', request)
          }
          // still loading: the caller may ask again (docs/spec/agent-rpc.md)
          if ('loading' in request) throw new AgentSurfaceError('stale', request.loading)
          name ||= request.fileName
          // a long sheet reports each page, which keeps the control's request alive
          const { bytes, pictureTexts, layer } = await writer.renderPdf(request, (done, total) =>
            options?.onProgress?.({ done, total }),
          )
          parts.push(bytes)
          inPicture.push(...pictureTexts)
          text += ' ' + layer
          if (request.formulasPending) notices.add(FORMULAS_PENDING)
          if (request.visualsMissing) notices.add(VISUALS_MISSING)
        }
        if (book?.hidden.length)
          notices.add(`Hidden sheets are not in the PDF: ${book.hidden.join(', ')}`)
        const { joinPdfs } = await import('@gladoffice/pdf-text')
        const { absentFrom } = await import('@gladoffice/pdf-text/picture-sample')
        const pictureTexts = absentFrom(inPicture, text)
        const pdf = {
          ...file(name, await joinPdfs(parts), 'application/pdf'),
          ...(pictureTexts.length ? { pictureTexts } : {}),
        }
        return notices.size ? { ...pdf, notices: [...notices] } : pdf
      }
      if (format === 'csv' || format === 'tsv') {
        const request = await actions().csvExportRequest(format)
        if (!request) throw opening()
        if (typeof request === 'string') throw new AgentSurfaceError('invalid', request)
        const { mimeType } = SHEETS_EXPORT_FORMATS.find((entry) => entry.id === format)!
        return file(request.fileName, writer.csvBytes(request.content), mimeType)
      }
      if (format === 'html') {
        const request = await actions().htmlExportRequest()
        if (!request) throw opening()
        if (typeof request === 'string') throw new AgentSurfaceError('invalid', request)
        return file(request.fileName, new TextEncoder().encode(request.content), 'text/html')
      }
      throw new AgentSurfaceError('unsupported', `A workbook does not export as ${format}.`)
    },
  }
}
