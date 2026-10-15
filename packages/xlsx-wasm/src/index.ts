// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type {
  ArchiveChanges,
  ArchiveEntry,
  BytesEntry,
  CellRange,
  Command,
  CsvOpenResult,
  RecalcEdit,
  RecalcRead,
  WorkerResponse,
} from './protocol'
export { MAX_ENTRY_BYTES } from './protocol'
export type {
  SheetRows,
  PartPatch,
  ArchiveChanges,
  ArchiveEntry,
  BytesEntry,
  CellRange,
  CsvOpenResult,
  RecalcEdit,
  RecalcRead,
} from './protocol'

interface Pending {
  resolve(value: unknown): void
  reject(error: Error): void
  timer: ReturnType<typeof setTimeout>
}
export interface XlsxWorkerOptions {
  workerFactory?: () => Worker
  timeoutMs?: number
  onFatalError?: (error: Error) => void
}

/** Merely importing/constructing this client does not fetch or compile WASM.
 * Call prewarm after first paint/idle, or the first operation will load it. */
export class XlsxWorkerClient {
  private worker: Worker | undefined
  private nextId = 0
  private readonly pending = new Map<number, Pending>()
  private disposed = false
  private readonly options: XlsxWorkerOptions
  constructor(options: XlsxWorkerOptions = {}) {
    this.options = options
  }

  prewarm(): Promise<void> {
    return this.request('prewarm', [])
  }
  open<T = unknown>(
    bytes: Uint8Array,
    name = 'workbook.xlsx',
    locale = 'en',
    shortDateFormat?: string,
  ): Promise<T> {
    return this.request('open', [bytes, name, locale, shortDateFormat])
  }
  /**
   * CSV text (UTF-8) opened as a one-sheet workbook on `skeleton`, the blank package
   * (`blankXlsxBuffer`). `delimiter` pins the split (a .tsv); without it the engine
   * resolves it as the text import does.
   */
  openCsv<T = unknown>(
    csv: Uint8Array,
    skeleton: Uint8Array,
    name: string,
    options: {
      delimiter?: string | undefined
      locale?: string | undefined
      shortDateFormat?: string | undefined
    } = {},
  ): Promise<CsvOpenResult<T>> {
    return this.request('openCsv', [
      csv,
      skeleton,
      name,
      options.locale ?? 'en',
      options.delimiter,
      options.shortDateFormat,
    ])
  }
  readRange<T = unknown>(input: {
    sessionId: string
    sheetId: string
    range: CellRange
  }): Promise<T> {
    return this.request('readRange', [input.sessionId, input.sheetId, input.range])
  }
  readFormulaCells<T = unknown>(input: { sessionId: string; sheetId: string }): Promise<T> {
    return this.request('readFormulaCells', [input.sessionId, input.sheetId])
  }
  readMedia<T = unknown>(input: { sessionId: string; visualId: string }): Promise<T> {
    return this.request('readMedia', [input.sessionId, input.visualId])
  }
  recalcCells<T = unknown>(input: {
    sessionId: string
    edits: readonly RecalcEdit[]
    reads: readonly RecalcRead[]
  }): Promise<T> {
    return this.request('recalcCells', [input.sessionId, input.edits, input.reads])
  }
  close(sessionId: string): Promise<void> {
    return this.request('close', [sessionId])
  }
  archiveManifest(bytes: Uint8Array): Promise<ArchiveEntry[]> {
    return this.request('archiveManifest', [bytes])
  }
  readSheetRows(
    bytes: Uint8Array,
    name: string,
    rows: readonly number[],
  ): Promise<import('./protocol').SheetRows> {
    return this.request('readSheetRows', [bytes, name, rows])
  }
  readEntries(bytes: Uint8Array, names: readonly string[]): Promise<BytesEntry[]> {
    return this.request('readEntries', [bytes, names])
  }
  scanEntries(bytes: Uint8Array, names: readonly string[], needle: string): Promise<string[]> {
    return this.request('scanEntries', [bytes, names, needle])
  }
  saveArchive(bytes: Uint8Array, changes: ArchiveChanges): Promise<Uint8Array> {
    return this.request('saveArchive', [bytes, changes])
  }
  convertWorkbook(bytes: Uint8Array): Promise<Uint8Array> {
    return this.request('convertWorkbook', [bytes])
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.fail(new Error('Spreadsheet worker disposed'), false)
  }
  private ensureWorker(): Worker {
    if (this.disposed) throw new Error('Spreadsheet worker is disposed')
    if (this.worker) return this.worker
    const worker =
      this.options.workerFactory?.() ??
      new Worker(new URL('./worker.ts', import.meta.url), {
        type: 'module',
        name: 'gladoffice-xlsx',
      })
    worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
      if (worker !== this.worker) return
      const response = event.data
      if (!response || typeof response.id !== 'number' || typeof response.ok !== 'boolean') return
      const pending = this.pending.get(response.id)
      if (!response.ok && response.fatal) {
        this.fail(new Error(response.message), true)
        return
      }
      if (!pending) return
      this.pending.delete(response.id)
      clearTimeout(pending.timer)
      if (response.ok) pending.resolve(response.result)
      else pending.reject(new Error(response.message))
    })
    worker.addEventListener('error', (event) => {
      if (worker === this.worker)
        this.fail(new Error(event.message || 'Spreadsheet worker crashed'), true)
    })
    worker.addEventListener('messageerror', () => {
      if (worker === this.worker)
        this.fail(new Error('Spreadsheet worker returned an unreadable result'), true)
    })
    this.worker = worker
    return worker
  }
  private request<T>(command: Command, args: unknown[]): Promise<T> {
    let worker: Worker
    try {
      worker = this.ensureWorker()
    } catch (error) {
      return Promise.reject(error)
    }
    const id = ++this.nextId
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        // WASM cannot cooperate with a cancel while running; kill the worker
        // and invalidate every session rather than leave an abandoned mutation.
        this.fail(new Error('Spreadsheet worker timed out; reopen the workbook to recover'), true)
      }, this.options.timeoutMs ?? 180_000)
      this.pending.set(id, { resolve: (value) => resolve(value as T), reject, timer })
      try {
        // Structured clone preserves callers' originals for exact clean export.
        worker.postMessage({ id, command, args })
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error)
      }
    })
  }
  private fail(error: Error, fatal: boolean): void {
    this.worker?.terminate()
    this.worker = undefined
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.pending.clear()
    if (fatal) this.options.onFatalError?.(error)
  }
}
