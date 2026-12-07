// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type {
  ArchiveChanges,
  ArchiveEntry,
  ArchiveRef,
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
export type { EngineTaskContext } from './host'
/** Bytes from any realm (a cloned array is not an `instanceof` of this one in every host). */
const isBytes = (value: unknown): value is Uint8Array => ArrayBuffer.isView(value)

interface Pending {
  resolve(value: unknown): void
  reject(error: Error): void
  timer: ReturnType<typeof setTimeout>
  onProgress?: (() => void) | undefined
}
export interface XlsxWorkerOptions {
  /**
   * Starts the worker: `defaultXlsxWorker` (`@gladoffice/xlsx-wasm/default-worker`), or a
   * host's own with its tasks. Not built in, so a host with its own worker does not ship
   * the default one too.
   */
  workerFactory: () => Worker
  timeoutMs?: number
  onFatalError?: (error: Error) => void
}
/** How a request runs: the archive it writes stays held, a finished step is reported. */
export interface RunOptions {
  /** the worker keeps the archive the request returns (itself or its `bytes`) */
  keep?: boolean
  onProgress?: () => void
  /** buffers the caller hands over */
  transfer?: Transferable[]
}

/** Bytes a request names as a held archive (`XlsxWorkerClient.hold`). */
class Held {
  constructor(readonly bytes: Uint8Array) {}
}
export type HeldArchive = Held

/** Merely importing/constructing this client does not fetch or compile WASM.
 * Call prewarm after first paint/idle, or the first operation will load it. */
export class XlsxWorkerClient {
  private worker: Worker | undefined
  private nextId = 0
  private readonly pending = new Map<number, Pending>()
  private disposed = false
  private readonly options: XlsxWorkerOptions
  /**
   * The archives the worker holds, by the caller's byte arrays (treated as immutable).
   * A new worker starts with none; an array the caller lets go of is released there.
   */
  private held = new WeakMap<Uint8Array, number>()
  private generation = 0
  private nextArchive = 0
  private readonly releases =
    typeof FinalizationRegistry === 'function'
      ? new FinalizationRegistry<{ generation: number; handle: number }>(
          ({ generation, handle }) => {
            if (generation === this.generation && this.worker)
              this.worker.postMessage({ id: 0, command: 'release', args: [handle] })
          },
        )
      : undefined
  constructor(options: XlsxWorkerOptions) {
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
    generated = false,
  ): Promise<T> {
    return this.request('open', [this.hold(bytes), name, locale, shortDateFormat, generated])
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
    return this.request(
      'openCsv',
      [csv, skeleton, name, options.locale ?? 'en', options.delimiter, options.shortDateFormat],
      { keep: true },
    )
  }
  readRange<T = unknown>(input: {
    sessionId: string
    sheetId: string
    range: CellRange
  }): Promise<T> {
    return this.request<T>('readRange', [input.sessionId, input.sheetId, input.range]).then(
      (range) => {
        // the worker boxes a long text its cells share, so it crosses once (host.ts boxTexts)
        const cells = (range as { cells?: Array<{ value?: unknown }> } | null)?.cells
        for (const cell of Array.isArray(cells) ? cells : []) {
          const box = cell.value
          if (typeof box === 'object' && box !== null && 'boxed' in box) cell.value = box.boxed
        }
        return range
      },
    )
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
  /** `generated`: bytes GladOffice wrote, read without the checks for original Office input */
  archiveManifest(bytes: Uint8Array, generated = false): Promise<ArchiveEntry[]> {
    return this.request('archiveManifest', [this.hold(bytes), generated])
  }
  readSheetRows(
    bytes: Uint8Array,
    name: string,
    rows: readonly number[],
  ): Promise<import('./protocol').SheetRows> {
    return this.request('readSheetRows', [this.hold(bytes), name, rows])
  }
  readEntries(
    bytes: Uint8Array,
    names: readonly string[],
    generated = false,
  ): Promise<BytesEntry[]> {
    return this.request('readEntries', [this.hold(bytes), names, generated])
  }
  scanEntries(bytes: Uint8Array, names: readonly string[], needle: string): Promise<string[]> {
    return this.request('scanEntries', [this.hold(bytes), names, needle])
  }
  /** The `ref` of every array formula in one worksheet entry, read as a stream. */
  arrayRanges(bytes: Uint8Array, name: string): Promise<string[]> {
    return this.request('arrayRanges', [this.hold(bytes), name])
  }
  saveArchive(bytes: Uint8Array, changes: ArchiveChanges, generated = false): Promise<Uint8Array> {
    return this.request('saveArchive', [this.hold(bytes), changes, generated], { keep: true })
  }
  convertWorkbook(bytes: Uint8Array): Promise<Uint8Array> {
    return this.request('convertWorkbook', [bytes], { keep: true })
  }
  /**
   * `bytes` as an archive the worker holds: sent (a copy, its buffer transferred) with
   * the first request that names it, by its handle after that.
   */
  hold(bytes: Uint8Array): HeldArchive {
    return new Held(bytes)
  }
  /** A task the worker's host added (`serveEngine`); held archives arrive as bytes. */
  run<T = unknown>(task: string, args: unknown[], options: RunOptions = {}): Promise<T> {
    return this.request(task, args, options)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.fail(new Error('Spreadsheet worker disposed'), false)
  }
  private ensureWorker(): Worker {
    if (this.disposed) throw new Error('Spreadsheet worker is disposed')
    if (this.worker) return this.worker
    const worker = this.options.workerFactory()
    worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
      if (worker !== this.worker) return
      const response = event.data
      if (!response || typeof response.id !== 'number') return
      const pending = this.pending.get(response.id)
      if ('progress' in response) {
        pending?.onProgress?.()
        return
      }
      if (typeof response.ok !== 'boolean') return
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
  /** A held archive as the worker names it; its first naming carries a copy of the bytes. */
  private ref(bytes: Uint8Array, transfer: Transferable[], added: Uint8Array[]): ArchiveRef {
    const handle = this.held.get(bytes)
    if (handle !== undefined) return { held: handle }
    const ref = { held: ++this.nextArchive, bytes: bytes.slice() }
    this.adopt(bytes, ref.held)
    added.push(bytes)
    transfer.push(ref.bytes.buffer)
    return ref
  }
  private adopt(bytes: Uint8Array, handle: number): void {
    this.held.set(bytes, handle)
    this.releases?.register(bytes, { generation: this.generation, handle })
  }
  private request<T>(
    command: Command | (string & {}),
    args: unknown[],
    options: RunOptions = {},
  ): Promise<T> {
    let worker: Worker
    try {
      worker = this.ensureWorker()
    } catch (error) {
      return Promise.reject(error)
    }
    const id = ++this.nextId
    const transfer = [...(options.transfer ?? [])]
    const added: Uint8Array[] = []
    const values = args.map((value) =>
      value instanceof Held ? this.ref(value.bytes, transfer, added) : value,
    )
    const keep = options.keep ? ++this.nextArchive : undefined
    const generation = this.generation
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        // WASM cannot cooperate with a cancel while running; kill the worker
        // and invalidate every session rather than leave an abandoned mutation.
        this.fail(new Error('Spreadsheet worker timed out; reopen the workbook to recover'), true)
      }, this.options.timeoutMs ?? 180_000)
      const done = (value: unknown) => {
        // the worker holds what it wrote under `keep`: the caller's result names it
        const written = isBytes(value) ? value : (value as { bytes?: unknown })?.bytes
        if (keep !== undefined && isBytes(written) && generation === this.generation)
          this.adopt(written, keep)
        resolve(value as T)
      }
      this.pending.set(id, { resolve: done, reject, timer, onProgress: options.onProgress })
      try {
        // Archives cross as copies, so callers keep their originals for exact clean export.
        worker.postMessage({ id, command, args: values, ...(keep ? { keep } : {}) }, transfer)
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        for (const bytes of added) this.held.delete(bytes)
        reject(error)
      }
    })
  }
  private fail(error: Error, fatal: boolean): void {
    this.worker?.terminate()
    this.worker = undefined
    // a new worker holds no archive: each is sent again when next named
    this.held = new WeakMap()
    this.generation += 1
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.pending.clear()
    if (fatal) this.options.onFatalError?.(error)
  }
}
