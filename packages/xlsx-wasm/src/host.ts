// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The engine worker's message loop (docs/spec/editors/spreadsheet.md, Off the page): the
// engine's commands, the archives the page holds here by handle, and the tasks a host adds
// (Sheets runs its save plan and repair next to the engine). Only type imports, so a Node
// test thread can load this file as it is.
import type { ArchiveRef, Command, WorkerRequest, WorkerResponse } from './protocol'

/** The engine's methods by command (the wasm-bindgen `XlsxEngine`). */
const METHODS: Record<Exclude<Command, 'prewarm' | 'release'>, string> = {
  open: 'open',
  openCsv: 'open_csv',
  readRange: 'read_range',
  readFormulaCells: 'read_formula_cells',
  readMedia: 'read_media',
  recalcCells: 'recalc_cells',
  close: 'close',
  archiveManifest: 'archive_manifest',
  readEntries: 'read_entries',
  readSheetRows: 'read_sheet_rows',
  scanEntries: 'scan_entries',
  arrayRanges: 'array_ranges',
  saveArchive: 'save_archive',
  convertWorkbook: 'convert_workbook',
}

/** What a task can do in the worker: call the engine in process, report a finished step. */
export interface EngineTaskContext {
  call<T = unknown>(command: Exclude<Command, 'prewarm' | 'release'>, ...args: unknown[]): T
  progress(): void
}
/** A host's own command; held archives arrive as their bytes. */
export type EngineTask = (context: EngineTaskContext, ...args: never[]) => unknown

/** The worker scope, or a Node thread's stand-in for it. */
export interface EngineScope {
  addEventListener(type: 'message', listener: (event: { data: WorkerRequest }) => void): void
  postMessage(message: WorkerResponse, transfer: Transferable[]): void
  close(): void
}

const isRef = (value: unknown): value is ArchiveRef =>
  typeof value === 'object' && value !== null && typeof (value as ArchiveRef).held === 'number'

/** Bytes from any realm (a cloned array is not an `instanceof` of this one in every host). */
const isBytes = (value: unknown): value is Uint8Array => ArrayBuffer.isView(value)

/** The byte arrays a result carries: itself, its `bytes`, or each entry's `bytes`. */
function resultBytes(result: unknown): Uint8Array[] {
  if (isBytes(result)) return [result]
  if (Array.isArray(result))
    return result.flatMap((entry) => (isBytes(entry?.bytes) ? [entry.bytes] : []))
  const bytes = (result as { bytes?: unknown } | null)?.bytes
  return isBytes(bytes) ? [bytes] : []
}

/** Texts at least this long cross boxed: shorter repeats cost less than a box per cell. */
const BOXED_TEXT = 256

/**
 * A range's cells that name one long text hold one box of it. Structured clone writes an
 * object a message names many times once, but a string once per mention: a crafted file
 * of 100,000 cells naming one 32,767-character shared string would cross as 3.2 billion
 * characters. The client opens the boxes (`XlsxWorkerClient.readRange`).
 */
function boxTexts(result: unknown): unknown {
  const cells = (result as { cells?: Array<{ value?: unknown }> } | null)?.cells
  if (!Array.isArray(cells)) return result
  const boxes = new Map<string, { boxed: string }>()
  for (const cell of cells) {
    const text = cell.value
    if (typeof text !== 'string' || text.length < BOXED_TEXT) continue
    let box = boxes.get(text)
    if (!box) boxes.set(text, (box = { boxed: text }))
    cell.value = box
  }
  return result
}

/** Serves the engine on `scope`; `load` instantiates it on the first command. */
export function serveEngine(
  scope: EngineScope,
  load: () => Promise<object>,
  tasks: Record<string, EngineTask> = {},
): void {
  let ready: Promise<object> | undefined
  let initialized = false
  const archives = new Map<number, Uint8Array>()
  const held = (ref: ArchiveRef) => {
    if (ref.bytes) archives.set(ref.held, ref.bytes)
    const bytes = archives.get(ref.held)
    if (!bytes) throw new Error(`Spreadsheet archive ${ref.held} is no longer held`)
    return bytes
  }
  let queue = Promise.resolve()
  scope.addEventListener('message', (event) => {
    // The await during initialization must not reorder queued open/read/close.
    queue = queue.then(async () => {
      const { id, command, args, keep } = event.data
      if (command === 'release') {
        for (const handle of args as number[]) archives.delete(handle)
        return
      }
      try {
        const engine = await (ready ??= load().then((instance) => {
          initialized = true
          return instance
        }))
        const values = args.map((value) => (isRef(value) ? held(value) : value))
        const call = (name: string, ...rest: unknown[]) => {
          const method = METHODS[name as keyof typeof METHODS]
          const fn = method && (engine as Record<string, unknown>)[method]
          if (typeof fn !== 'function') throw new Error('Unknown spreadsheet worker command')
          return (fn as (...values: unknown[]) => unknown).apply(engine, rest)
        }
        const task = Object.hasOwn(tasks, command) ? tasks[command] : undefined
        const result =
          command === 'prewarm'
            ? undefined
            : task
              ? await (task as (context: EngineTaskContext, ...rest: unknown[]) => unknown)(
                  {
                    call: call as EngineTaskContext['call'],
                    progress: () => scope.postMessage({ id, progress: true }, []),
                  },
                  ...values,
                )
              : command === 'readRange'
                ? boxTexts(call(command, ...values))
                : await call(command, ...values)
        const out = resultBytes(result)
        if (keep !== undefined && out.length === 1) archives.set(keep, out[0]!.slice())
        // a buffer the worker still holds as an archive is copied, never detached
        const heldBuffers = new Set([...archives.values()].map((bytes) => bytes.buffer))
        const transfers = [
          ...new Set(out.map((bytes) => bytes.buffer).filter((b) => !heldBuffers.has(b))),
        ]
        scope.postMessage({ id, ok: true, result }, transfers as Transferable[])
      } catch (cause) {
        const fatal = cause instanceof WebAssembly.RuntimeError || !initialized
        const message = cause instanceof Error ? cause.message : String(cause)
        scope.postMessage({ id, ok: false, message, fatal }, [])
        if (fatal) scope.close()
      }
    })
  })
}
