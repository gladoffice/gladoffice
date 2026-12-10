// SPDX-License-Identifier: Apache-2.0
// The spreadsheet engine natively in the desktop app (docs/spec/native-compute.md, Sheets).
// A stand-in for the engine worker (`XlsxWorkerClient`'s `workerFactory`): the engine's
// commands go to `native_sheets_call`, a host's own tasks and anything native cannot do go
// to the WASM worker, which starts only then. Tauri's IPC is not reachable from a worker,
// so the choice is made here on the page rather than in the worker's loop (host.ts).
import { decodeFrame, invokeNative, nativeCaps, withNativeFallback } from './native-compute'

/** The worker protocol's shapes this needs (packages/xlsx-wasm/src/protocol.ts). */
interface Request {
  id: number
  command: string
  args: unknown[]
  keep?: number
}
type Response =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; message: string; fatal: boolean }
  | { id: number; progress: true }
interface Ref {
  held: number
  bytes?: Uint8Array
}

/** Commands that name an open session: they run where the session was opened. */
const SESSION = new Set(['readRange', 'readFormulaCells', 'readMedia', 'recalcCells', 'close'])
/** The engine's own commands (host.ts `METHODS`); anything else is a host's task. */
const ENGINE = new Set([
  ...SESSION,
  'prewarm',
  'open',
  'openCsv',
  'archiveManifest',
  'readEntries',
  'readSheetRows',
  'scanEntries',
  'arrayRanges',
  'saveArchive',
  'convertWorkbook',
])

/** How the page reaches the native engine; replaced in tests. */
export interface NativeSheetsLink {
  available(): Promise<boolean>
  call(frame: Uint8Array): Promise<Uint8Array>
}
const appLink: NativeSheetsLink = {
  available: async () => (await nativeCaps())?.sheets === true,
  call: (frame) => invokeNative('native_sheets_call', frame),
}

const isBytes = (value: unknown): value is Uint8Array => ArrayBuffer.isView(value)
const isRef = (value: unknown): value is Ref =>
  typeof value === 'object' && value !== null && typeof (value as Ref).held === 'number'

/** A call as the native frame: its JSON with byte arrays as `{$bytes: [offset, length]}`. */
export function encodeCall(meta: object): Uint8Array {
  const blobs: Uint8Array[] = []
  let offset = 0
  const json = JSON.stringify(meta, (_key, value: unknown) => {
    if (!isBytes(value)) return value
    blobs.push(value)
    offset += value.byteLength
    return { $bytes: [offset - value.byteLength, value.byteLength] }
  })
  const head = new TextEncoder().encode(json)
  const out = new Uint8Array(4 + head.byteLength + offset)
  new DataView(out.buffer).setUint32(0, head.byteLength, true)
  out.set(head, 4)
  let at = 4 + head.byteLength
  for (const blob of blobs) {
    out.set(blob, at)
    at += blob.byteLength
  }
  return out
}

interface Answer {
  ok: boolean
  result?: unknown
  message?: string
  fatal?: boolean
  texts?: string[]
  rich?: unknown[]
}

/** An answer's result with its byte arrays (each its own buffer, as a worker's are), its
 * shared long texts and its shared rich runs in place. */
export function decodeAnswer(frame: Uint8Array): Answer {
  const { meta, bytes } = decodeFrame(frame)
  const answer = meta as Answer
  const rich = (answer.rich ?? []).map((runs) => restore(runs))
  function restore(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(restore)
    if (typeof value !== 'object' || value === null) return value
    const record = value as Record<string, unknown>
    const at = record.$bytes
    if (Array.isArray(at))
      return bytes.slice(at[0] as number, (at[0] as number) + (at[1] as number))
    if (typeof record.$text === 'number') return answer.texts?.[record.$text]
    if (typeof record.$rich === 'number') return rich[record.$rich]
    for (const key of Object.keys(record)) record[key] = restore(record[key])
    return record
  }
  return { ...answer, result: restore(answer.result) }
}

/** The byte arrays a result carries (host.ts `resultBytes`). */
function resultBytes(result: unknown): Uint8Array[] {
  if (isBytes(result)) return [result]
  if (Array.isArray(result))
    return result.flatMap((entry) => (isBytes(entry?.bytes) ? [entry.bytes] : []))
  const bytes = (result as { bytes?: unknown } | null)?.bytes
  return isBytes(bytes) ? [bytes] : []
}

/** The session a result opened: an engine `open`, or a task's `{ metadata }` (openText). */
function openedSession(result: unknown): string | undefined {
  const value = result as { sessionId?: unknown; metadata?: { sessionId?: unknown } } | null
  const id = value?.sessionId ?? value?.metadata?.sessionId
  return typeof id === 'string' ? id : undefined
}

class NativeSheetsWorker extends EventTarget {
  private worker: Worker | undefined
  private native: Promise<boolean> | undefined
  private readonly engine = crypto.randomUUID()
  private queue = Promise.resolve()
  /** the held archives' bytes, for whichever side first needs them */
  private readonly archives = new Map<number, Uint8Array>()
  private readonly inNative = new Set<number>()
  private readonly inWorker = new Set<number>()
  private readonly workerSessions = new Set<string>()
  /** the worker's open requests, for what their answers open and keep */
  private readonly workerRequests = new Map<number, number | undefined>()
  private terminated = false
  onmessage = null
  onmessageerror = null
  onerror = null

  private readonly wasm: () => Worker
  private readonly link: NativeSheetsLink

  constructor(wasm: () => Worker, link: NativeSheetsLink) {
    super()
    this.wasm = wasm
    this.link = link
  }

  postMessage(request: Request, transfer: Transferable[] = []): void {
    // in order, as the worker would take them
    this.queue = this.queue.then(() => this.handle(request, transfer))
  }

  private release(handles: number[]): void {
    for (const handle of handles) this.archives.delete(handle)
    const native = handles.filter((handle) => this.inNative.delete(handle))
    const worker = handles.filter((handle) => this.inWorker.delete(handle))
    if (native.length) void this.callNative('release', native).catch(() => {})
    if (worker.length) this.worker?.postMessage({ id: 0, command: 'release', args: worker })
  }

  terminate(): void {
    this.terminated = true
    this.worker?.terminate()
    this.worker = undefined
    void this.native?.then(async (on) => {
      if (on) await this.callNative('dispose', []).catch(() => {})
    })
  }

  private async handle(request: Request, transfer: Transferable[]): Promise<void> {
    if (this.terminated) return
    const native = await (this.native ??= this.link.available().catch(() => false))
    if (!native) {
      // the worker as it is: its own held archives, the caller's transfers
      if (request.command !== 'release' || this.worker)
        this.ensureWorker().postMessage(request, transfer)
      return
    }
    if (request.command === 'release') {
      this.release(request.args as number[])
      return
    }
    const session = SESSION.has(request.command) ? request.args[0] : undefined
    if (
      !ENGINE.has(request.command) ||
      (typeof session === 'string' && this.workerSessions.has(session))
    ) {
      this.toWorker(request)
      return
    }
    const run = async () => this.reply(await this.nativeRequest(request), request)
    if (session === undefined) {
      await withNativeFallback(run, async () => this.toWorker(request), 'sheets')
      return
    }
    // a session's commands have no other engine to turn to: the editor reopens the file
    await run().catch((error: unknown) =>
      this.emit({ id: request.id, ok: false, message: String(error), fatal: true }),
    )
  }

  private async nativeRequest(request: Request): Promise<Answer> {
    const args = request.args.map((value) => {
      if (!isRef(value)) return value
      if (value.bytes) this.archives.set(value.held, value.bytes)
      if (this.inNative.has(value.held)) return { held: value.held }
      return { held: value.held, bytes: this.archives.get(value.held) }
    })
    const answer = await this.callNative(request.command, args, request.keep)
    if (answer.fatal) return answer
    for (const value of request.args) if (isRef(value)) this.inNative.add(value.held)
    // an ordinary error of a stateless command: the WASM path answers it as it would
    if (!answer.ok && !SESSION.has(request.command)) throw new Error(answer.message)
    return answer
  }

  private async callNative(command: string, args: unknown[], keep?: number): Promise<Answer> {
    const meta = { engine: this.engine, command, args, ...(keep === undefined ? {} : { keep }) }
    return decodeAnswer(await this.link.call(encodeCall(meta)))
  }

  private reply(answer: Answer, request: Request): void {
    if (!answer.ok) {
      this.emit({ id: request.id, ok: false, message: answer.message ?? '', fatal: !!answer.fatal })
      return
    }
    const written = resultBytes(answer.result)
    if (request.keep !== undefined && written.length === 1) {
      this.archives.set(request.keep, written[0]!)
      this.inNative.add(request.keep)
    }
    this.emit({ id: request.id, ok: true, result: answer.result })
  }

  private toWorker(request: Request): void {
    const worker = this.ensureWorker()
    const args = request.args.map((value) => {
      if (!isRef(value)) return value
      if (value.bytes) this.archives.set(value.held, value.bytes)
      if (this.inWorker.has(value.held)) return { held: value.held }
      this.inWorker.add(value.held)
      return { held: value.held, bytes: this.archives.get(value.held) }
    })
    this.workerRequests.set(request.id, request.keep)
    // copies, not transfers: this side keeps the archives for the native engine
    worker.postMessage({ ...request, args })
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker
    const worker = this.wasm()
    worker.addEventListener('message', (event: MessageEvent<Response>) => {
      const response = event.data
      if (response && 'ok' in response && this.workerRequests.has(response.id)) {
        const keep = this.workerRequests.get(response.id)
        this.workerRequests.delete(response.id)
        if (response.ok) {
          const session = openedSession(response.result)
          if (session) this.workerSessions.add(session)
          const written = resultBytes(response.result)
          if (keep !== undefined && written.length === 1) {
            this.archives.set(keep, written[0]!)
            this.inWorker.add(keep)
          }
        }
      }
      this.dispatchEvent(new MessageEvent('message', { data: response }))
    })
    for (const type of ['error', 'messageerror'])
      worker.addEventListener(type, (event) =>
        this.dispatchEvent(
          type === 'error'
            ? new ErrorEvent('error', { message: (event as ErrorEvent).message })
            : new MessageEvent('messageerror'),
        ),
      )
    this.worker = worker
    return worker
  }

  private emit(response: Response): void {
    if (!this.terminated) this.dispatchEvent(new MessageEvent('message', { data: response }))
  }
}

/**
 * The engine worker for `XlsxWorkerClient`: native in the desktop app when it offers
 * `sheets`, else (and for a host's tasks, and when native fails) `wasm()`.
 */
export function nativeSheetsWorker(wasm: () => Worker, link: NativeSheetsLink = appLink): Worker {
  return new NativeSheetsWorker(wasm, link) as unknown as Worker
}
