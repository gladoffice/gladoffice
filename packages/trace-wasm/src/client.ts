// SPDX-License-Identifier: Apache-2.0
// Trace image client: one worker per dialog. Requests run one at a time; `dispose()`
// (Cancel) terminates the worker at once, whatever it is doing.
import type { Request, Response } from './protocol'

type Reply<T extends Response['type']> = Extract<Response, { type: T }>

export class TraceClient {
  #worker = new Worker(new URL('./trace-worker.ts', import.meta.url), {
    type: 'module',
    name: 'trace',
  })
  #next = 0
  #disposed = false
  #pending = new Map<number, { resolve(r: Response): void; reject(e: Error): void }>()

  constructor() {
    this.#worker.onmessage = ({ data }: MessageEvent<Response & { id: number }>) => {
      const call = this.#pending.get(data.id)
      this.#pending.delete(data.id)
      if (data.type === 'error') call?.reject(new Error(data.message))
      else call?.resolve(data)
    }
    this.#worker.onerror = (event) =>
      this.#fail(new Error(event.message || 'The trace worker failed'))
  }

  request<T extends Response['type']>(
    request: Request,
    transfer: Transferable[] = [],
  ): Promise<Reply<T>> {
    const id = this.#next++
    if (this.#disposed) return Promise.reject(new DOMException('Cancelled', 'AbortError'))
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

  #fail(error: Error) {
    for (const call of this.#pending.values()) call.reject(error)
    this.#pending.clear()
  }
}
