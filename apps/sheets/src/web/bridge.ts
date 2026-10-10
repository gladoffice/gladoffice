// SPDX-License-Identifier: Apache-2.0
import { isPlatformCancellation, type EditorContext, type OfficeFile } from '@gladoffice/platform'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import {
  blankXlsxBuffer,
  csvToXlsxBufferForOpen,
  decodeCsvBuffer,
} from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { sha256 } from '@gladoffice/xlsx-gateway/gateway/xlsx-core'
import { parsePivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import { Buffer } from 'buffer'
import { loadValueFonts } from './lazy-fonts'
import { createBrowserServices } from './browser-services'
import { applyBrowserPlan, browserEntrySource } from './archive-source'
import { selectWorkbookSnapshot } from './snapshot-bytes'
import { planWorkbookChanges } from './save-plan'
import { pagesToPdf, printPages, removePrintFrame } from './print-pages'
import { captureDisplayFrame } from './screen-capture'
import {
  workbookFileSchema,
  workbookSaveRequestSchema,
  type DesktopApi,
  type WorkbookExportCsvRequest,
  type WorkbookExportPdfRequest,
  type WorkbookFile,
  type WorkbookSaveRequest,
  type WorkbookCellEdit,
  workbookSaveEditsChunkSchema,
  workbookCellEditSchema,
} from '../shared/desktop-api'

const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/**
 * A file the engine cannot open as it is, as a new xlsx (docs/spec/architecture.md, File
 * formats): xls, xlsb and ods through the engine's converter (values, formulas, date
 * formats), csv and tsv through the text import. The copy is a new file, so its first
 * save asks where and the original stays as it was. Anything else opens as it is.
 */
async function importable(file: OfficeFile, client: XlsxWorkerClient): Promise<OfficeFile> {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const stem = file.name.replace(/\.[^.]+$/, '')
  let bytes: Uint8Array | undefined
  if (['xls', 'xlsb', 'ods'].includes(extension)) bytes = await client.convertWorkbook(file.bytes)
  else if (extension === 'csv' || extension === 'tsv') {
    // Excel names the sheet after the file; a sheet name has at most 31 characters
    const sheet =
      stem
        .replace(/[\\/?*[\]:]/g, ' ')
        .slice(0, 31)
        .trim() || 'Sheet1'
    const { buffer } = await csvToXlsxBufferForOpen(
      decodeCsvBuffer(file.bytes),
      sheet,
      extension === 'tsv' ? '\t' : undefined,
    )
    bytes = new Uint8Array(buffer)
  }
  if (!bytes) return file
  return {
    id: crypto.randomUUID(),
    name: `${stem}.xlsx`,
    bytes,
    mimeType: MIME,
    lastModified: Date.now(),
  }
}

type Session = { file: OfficeFile; metadata: WorkbookFile; sheetNames: Map<string, string> }
export async function createSheetsBridge(context: EditorContext) {
  const services = createBrowserServices(context)
  /** An export through the shell: its save dialog or a download; false when cancelled. */
  const saveExport = async (name: string, bytes: Uint8Array, mimeType: string) => {
    const file = { id: crypto.randomUUID(), name, bytes, mimeType, lastModified: Date.now() }
    if (context.exportFile) return context.exportFile(file)
    try {
      await context.platform.files.export(file)
      return true
    } catch (error) {
      if (isPlatformCancellation(error)) return false
      throw error
    }
  }
  const sessions = new Map<string, Session>()
  const snapshotSessions = new Set<string>()
  const client = new XlsxWorkerClient({
    onFatalError: () => {
      for (const id of snapshotSessions) sessions.delete(id)
      snapshotSessions.clear()
      services.emit('onSidecarCrashed')
    },
  })
  let saveTail: Promise<unknown> = Promise.resolve()
  let useOriginal = false
  const transfers = new Map<
    string,
    { sessionId: string; total: number; seq: number; edits: WorkbookCellEdit[] }
  >()
  let queued = true
  let exporting = false
  let closed = false
  // A new workbook starts clean, like every other editor's new document: closing it
  // untouched asks nothing.
  let dirty = false
  let savePromise: Promise<OfficeFile> | undefined
  let saveResolve: ((file: OfficeFile) => void) | undefined
  let saveReject: ((error: Error) => void) | undefined
  const open = async (file: OfficeFile, isNew = false): Promise<Session> => {
    const raw = await client.open<Record<string, unknown>>(file.bytes, file.name, 'en')
    const metadata = workbookFileSchema.parse({
      ...raw,
      name: file.name,
      path: file.id,
      sha256: sha256(Buffer.from(file.bytes)),
      fileBytes: file.bytes.byteLength,
      readOnly: false,
      needsSaveAs: false,
      unsavedNew: isNew,
    })
    const session = {
      file,
      metadata,
      sheetNames: new Map(metadata.sheets.map((sheet) => [sheet.id, sheet.name])),
    }
    sessions.set(metadata.sessionId, session)
    return session
  }
  let current: Session
  try {
    current = await open(
      (context.file && context.file.bytes.byteLength === 0
        ? { ...context.file, bytes: new Uint8Array(await blankXlsxBuffer()) }
        : context.file && (await importable(context.file, client))) ?? {
        id: crypto.randomUUID(),
        name: 'Untitled spreadsheet.xlsx',
        bytes: new Uint8Array(await blankXlsxBuffer()),
        mimeType: MIME,
        lastModified: Date.now(),
      },
      !context.file || context.file.bytes.byteLength === 0,
    )
  } catch (error) {
    client.dispose()
    services.dispose()
    throw error
  }

  // The live viewport and cumulative journal continue to address this original
  // session. Snapshot sessions exist only for a multi-phase save and must never
  // replace the live model while asynchronous worker calls are in flight.
  let serializedFile = current.file
  const sessionFor = (id: string) => {
    const session = sessions.get(id)
    if (!session || closed) throw new Error('This workbook session is no longer open.')
    return session
  }
  const expandRequest = (raw: WorkbookSaveRequest): WorkbookSaveRequest => {
    const parsed = workbookSaveRequestSchema.parse(raw)
    if (!parsed.editsTransferId) return parsed
    const staged = transfers.get(parsed.editsTransferId)
    if (!staged || staged.sessionId !== parsed.sessionId || staged.edits.length !== staged.total)
      throw new Error('Incomplete spreadsheet edit transfer; nothing was saved.')
    transfers.delete(parsed.editsTransferId)
    return { ...parsed, edits: [...staged.edits, ...parsed.edits] }
  }
  const write = async (raw: WorkbookSaveRequest, recovery: boolean) => {
    const request = expandRequest(raw)
    const sourceSession = sessionFor(request.sessionId)
    const source = await browserEntrySource(client, sourceSession.file.bytes)
    const plan = await planWorkbookChanges(source, sourceSession, request)
    const bytes = await applyBrowserPlan(client, sourceSession.file.bytes, plan)
    const nextFile = { ...sourceSession.file, bytes, lastModified: Date.now() }
    if (recovery) {
      await context.platform.autosave.put(nextFile)
      return { ok: true }
    }
    const next = await open(nextFile)
    if (!exporting) {
      try {
        await context.platform.autosave.put(nextFile)
      } catch (error) {
        sessions.delete(next.metadata.sessionId)
        await client.close(next.metadata.sessionId)
        throw error
      }
    }
    snapshotSessions.add(next.metadata.sessionId)
    serializedFile = nextFile
    dirty = true
    if (!exporting) context.onDirty(true)
    return { canceled: false, file: next.metadata, touchedEntries: [...plan.touchedEntries] }
  }
  const api = {
    ...services.api,
    selectWorkbook: async () => {
      if (queued) {
        queued = false
        return current.metadata
      }
      window.dispatchEvent(new CustomEvent('gladoffice-open-request'))
      return null
    },
    hasQueuedWorkbook: async () => queued,
    consumeNewBlankWorkbook: async () => false,
    consumeHeadlessExport: async () => null,
    headlessExportDone: services.unsupported('Desktop headless export'),
    selectWorkbooksForMerge: async () =>
      Promise.all(
        (await context.platform.files.open({ accept: ['.xlsx'], multiple: true })).map(
          async (file) => (await open(file)).metadata,
        ),
      ),
    // Dock attachments arrive as bytes; csv/tsv/xls convert like a normal open.
    openWorkbookFilesForMerge: async (files: { name: string; bytes: Uint8Array }[]) =>
      Promise.all(
        files.map(
          async (file) =>
            (
              await open(
                await importable(
                  {
                    id: crypto.randomUUID(),
                    name: file.name,
                    bytes: file.bytes,
                    mimeType: MIME,
                    lastModified: Date.now(),
                  },
                  client,
                ),
              )
            ).metadata,
        ),
      ),
    reopenWorkbook: async (id: string) => {
      // Recover from the same immutable input the cumulative journal targets,
      // not a newer saved snapshot that would replay structural edits twice.
      const original = [...sessions.values()].find(
        (session) => session.file.id === id && !snapshotSessions.has(session.metadata.sessionId),
      )
      const file = original?.file ?? (await context.platform.files.get(id))
      if (!file) return null
      const reopened = await open(file, original?.metadata.unsavedNew === true)
      if (original === current) {
        sessions.delete(current.metadata.sessionId)
        current = reopened
      }
      return reopened.metadata
    },
    readWorkbookRange: async (request: any) => {
      sessionFor(request.sessionId)
      const result = await client.readRange(request)
      await loadValueFonts(result)
      return result
    },
    readWorkbookFormulas: (request: any) => {
      sessionFor(request.sessionId)
      return client.readFormulaCells(request)
    },
    recalcWorkbook: (request: any) => {
      sessionFor(request.sessionId)
      return client.recalcCells(request)
    },
    readWorkbookMedia: (request: any) => {
      sessionFor(request.sessionId)
      return client.readMedia(request)
    },
    readPivotDefinition: async (request: any) => {
      const s = sessionFor(request.sessionId)
      const source = await browserEntrySource(client, s.file.bytes)
      return parsePivotDefinition(
        await source.readText(request.path),
        await source.readText(request.cachePath),
      )
    },
    saveWorkbookEdits: (request: WorkbookSaveRequest) => write(request, false),
    writeWorkbookRecovery: (request: WorkbookSaveRequest) => write(request, true),
    beginSaveEditsTransfer: async (request: {
      sessionId: string
      transferId: string
      total: number
    }) => {
      sessionFor(request.sessionId)
      if (!Number.isSafeInteger(request.total) || request.total < 0 || request.total > 5000000)
        throw new Error('Invalid edit transfer size.')
      transfers.set(request.transferId, { ...request, seq: 0, edits: [] })
    },
    sendSaveEditsChunk: async (raw: {
      sessionId: string
      transferId: string
      seq: number
      editsJson: string
    }) => {
      const request = workbookSaveEditsChunkSchema.parse(raw)
      const transfer = transfers.get(request.transferId)
      const edits = workbookCellEditSchema.array().parse(JSON.parse(request.editsJson))
      if (
        !transfer ||
        transfer.sessionId !== request.sessionId ||
        transfer.seq !== request.seq ||
        transfer.edits.length + edits.length > transfer.total
      )
        throw new Error('Spreadsheet edit transfer is out of order.')
      transfer.edits.push(...edits)
      transfer.seq += 1
    },
    abortSaveEditsTransfer: async (request: { transferId: string }) => {
      transfers.delete(request.transferId)
    },
    closeWorkbook: async (id: string) => {
      if (id === current.metadata.sessionId) return
      sessions.delete(id)
      await client.close(id)
    },
    autoRenameWorkbook: async (_id: string, name: string) => {
      // a macro-enabled workbook keeps its extension
      const extension = /\.xlsm$/i.test(current.file.name) ? '.xlsm' : '.xlsx'
      current.file = {
        ...current.file,
        name: /\.xls[xm]$/i.test(name) ? name : `${name}${extension}`,
      }
      context.onTitle(current.file.name)
      return { renamed: true, name: current.file.name }
    },
    notifyPendingEdits: (count: number) => {
      if (count > 0) {
        dirty = true
        context.onDirty(true)
      }
    },
    reportCloseSaveResult: (ok: boolean) => {
      if (!exporting) return
      if (ok) {
        saveResolve?.(selectWorkbookSnapshot(current.file, serializedFile, useOriginal))
      } else
        saveReject?.(new Error('The spreadsheet could not be serialized. Your edits remain open.'))
    },
    confirmCsvSave: async () => 'xlsx',
    createDocument: services.unsupported(
      'Creating another document inside this editor; use the suite Home action',
    ),
    readLocalImage: async ({ path }: { path: string }) => services.api.readAttachmentImage(path),
    fetchImage: services.unsupported('Remote image downloads; open a local image instead'),
    // The browser draws its own picker, so there is no source list to offer.
    captureScreenSources: services.unsupported('A list of capturable windows'),
    captureScreenSource: captureDisplayFrame,
    exportPdf: async (request: WorkbookExportPdfRequest) => {
      const bytes = await pagesToPdf(request)
      return (await saveExport(request.fileName, bytes, 'application/pdf'))
        ? { canceled: false as const, path: request.fileName }
        : { canceled: true as const }
    },
    printWorkbook: async (request: WorkbookExportPdfRequest) => {
      // The browser does not say whether the dialog printed or was closed.
      await printPages(request)
      return { ok: true as const }
    },
    exportCsv: async (request: WorkbookExportCsvRequest) => {
      // UTF-8 with a byte-order mark, so Excel reads the reopened file as UTF-8
      const text = new TextEncoder().encode(request.content)
      const bytes = new Uint8Array(text.length + 3)
      bytes.set([0xef, 0xbb, 0xbf])
      bytes.set(text, 3)
      return (await saveExport(request.fileName, bytes, 'text/csv'))
        ? { canceled: false as const, path: request.fileName }
        : { canceled: true as const }
    },
    replyRecoveryPrompt: () => {},
    reportMcpResult: services.unsupported('Desktop command integration'),
    signalMcpReady: () => {},
  }
  for (const name of [
    'onMenuAction',
    'onWorkbookRenamed',
    'onSidecarCrashed',
    'onCloseSaveRequest',
    'onRecoveryPrompt',
    'onMcpCommand',
  ])
    Object.assign(api, {
      [name]: (handler: (value: unknown) => void) => services.subscribe(name, handler),
    })
  Object.assign(window, {
    desktopApi: api as unknown as DesktopApi,
    gladofficeWeb: {
      snapshots: true,
      useOriginalBytes: () => {
        useOriginal = true
      },
      runSave: <T>(run: () => Promise<T>): Promise<T> => {
        const result = saveTail
          .catch(() => undefined)
          .then(run)
          .finally(async () => {
            const released = [...snapshotSessions]
            snapshotSessions.clear()
            for (const id of released) {
              sessions.delete(id)
              await client.close(id).catch(() => undefined)
            }
          })
        saveTail = result
        return result
      },
      get serializing() {
        return exporting
      },
    },
  })
  context.onTitle(current.file.name)
  context.onDirty(dirty)
  const saved = (event: Event) => {
    const detail = (event as CustomEvent<{ file: OfficeFile; clean: boolean }>).detail
    current.file = { ...current.file, id: detail.file.id, name: detail.file.name }
    serializedFile = { ...serializedFile, id: detail.file.id, name: detail.file.name }
    if (detail.clean) dirty = false
  }
  window.addEventListener('gladoffice-save-complete', saved)
  return {
    save: async (): Promise<OfficeFile> => {
      if (savePromise) return savePromise
      if (queued) return { ...current.file, bytes: current.file.bytes.slice() }
      exporting = true
      useOriginal = false
      savePromise = new Promise<OfficeFile>((resolve, reject) => {
        saveResolve = resolve
        saveReject = reject
      })
      const timer = setTimeout(
        () => saveReject?.(new Error('The editor did not finish saving. Your work remains open.')),
        60000,
      )
      services.emit('onCloseSaveRequest')
      try {
        return await savePromise
      } finally {
        clearTimeout(timer)
        exporting = false
        savePromise = undefined
        saveResolve = undefined
        saveReject = undefined
      }
    },
    dispose: () => {
      closed = true
      saveReject?.(new Error('Workbook closed.'))
      client.dispose()
      services.dispose()
      sessions.clear()
      snapshotSessions.clear()
      transfers.clear()
      removePrintFrame()
      window.removeEventListener('gladoffice-save-complete', saved)
    },
  }
}
