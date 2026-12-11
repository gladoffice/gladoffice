// SPDX-License-Identifier: Apache-2.0
// Trace image client: one worker per dialog. Requests run one at a time; `dispose()`
// (Cancel) terminates the worker at once, whatever it is doing.
import { nativeCaps } from '@gladoffice/platform/native-compute'
import { traceNatively } from './native'
import type { NativeCall, NativeReply, Request, Response } from './protocol'

type Reply<T extends Response['type']> = Extract<Response, { type: T }>

export class TraceClient {
  #worker = new Worker(new URL('./trace-worker.ts', import.meta.url), {
    type: 'module',
    name: 'trace',
  })
  #next = 0
  #disposed = false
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
      this.#fail(new Error(event.message || 'The trace worker failed'))
  }

  async request<T extends Response['type']>(
    request: Request,
    transfer: Transferable[] = [],
  ): Promise<Reply<T>> {
    const id = this.#next++
    await this.#ready
    if (this.#disposed) throw new DOMException('Cancelled', 'AbortError')
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve: resolve as (r: Response) => void, reject })
      this.#worker.postMessage({ ...request, id }, transfer)
    })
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
