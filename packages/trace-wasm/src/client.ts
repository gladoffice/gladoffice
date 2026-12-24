// SPDX-License-Identifier: Apache-2.0
// Trace image client: one worker per dialog. Requests run one at a time; `dispose()`
// (Cancel) terminates the worker at once, whatever it is doing.
import { nativeCaps } from '@gladoffice/platform/native-compute'
import { traceNatively } from './native'
import type { NativeCall, NativeReply, Request, Response } from './protocol'
import type { TraceSettings } from './settings'

type Reply<T extends Response['type']> = Extract<Response, { type: T }>

/**
 * The picture's size as an `<img>` reads it from the header (EXIF orientation applied, as
 * `createImageBitmap` applies it); a loaded image the page never draws is not decoded
 */
async function naturalSize(blob: Blob) {
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = reject
    })
    const { naturalWidth: width, naturalHeight: height } = img
    return width && height ? { width, height } : undefined
  } catch {
    // the worker's own decode then says why the picture cannot be read
    return undefined
  } finally {
    URL.revokeObjectURL(url)
  }
}

export class TraceClient {
  #worker = new Worker(new URL('./trace-worker.ts', import.meta.url), {
    type: 'module',
    name: 'trace',
  })
  #next = 0
  #disposed = false
  /** why the worker answers no more */
  #dead: Error | undefined
  #pending = new Map<number, { resolve(r: Response): void; reject(e: Error): void }>()
  /** the desktop app's native tracer turned on in the worker before its first request */
  #ready = nativeCaps().then(
    (caps) => {
      if (caps?.trace) this.#worker.postMessage({ type: 'native' })
    },
    () => {},
  )

  constructor() {
    this.#worker.onmessage = ({ data }: MessageEvent<(Response & { id: number }) | NativeCall>) => {
      if (data.type === 'native-trace') return this.#traceNatively(data)
      const call = this.#pending.get(data.id)
      this.#pending.delete(data.id)
      if (data.type === 'error') call?.reject(new Error(data.message))
      else call?.resolve(data)
    }
    this.#worker.onerror = (event) =>
      this.#fail((this.#dead = new Error(event.message || 'The trace worker failed')))
  }

  async request<T extends Response['type']>(
    request: Request,
    transfer: Transferable[] = [],
  ): Promise<Reply<T>> {
    const id = this.#next++
    await this.#ready
    if (this.#disposed) throw new DOMException('Cancelled', 'AbortError')
    if (this.#dead) throw this.#dead
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve: resolve as (r: Response) => void, reject })
      this.#worker.postMessage({ ...request, id }, transfer)
    })
  }

  /** decodes the picture in the worker, at the traced size when the page can read its size */
  async open(blob: Blob, quality: TraceSettings['quality']): Promise<Reply<'opened'>> {
    return this.request<'opened'>({ type: 'open', blob, quality, size: await naturalSize(blob) })
  }

  dispose() {
    this.#disposed = true
    this.#worker.terminate()
    this.#fail(new DOMException('Cancelled', 'AbortError'))
  }

  #traceNatively({ call, labels, meta }: NativeCall) {
    // copied, not transferred: the text is small, and the app's buffer may come from the top
    // window's realm (an editor frame)
    const reply = (message: NativeReply) => {
      if (!this.#disposed) this.#worker.postMessage(message)
    }
    traceNatively(labels, meta).then(
      (text) => reply({ type: 'native-reply', call, text }),
      (error: unknown) =>
        reply({ type: 'native-reply', call, error: String((error as Error)?.message ?? error) }),
    )
  }

  #fail(error: Error) {
    for (const call of this.#pending.values()) call.reject(error)
    this.#pending.clear()
  }
}
