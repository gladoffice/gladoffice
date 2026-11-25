// SPDX-License-Identifier: Apache-2.0
// Sheets' engine worker (src/web/engine.worker.ts) in the test's own thread: the real
// engine, the real host and Sheets' tasks. Messages cross by structured clone with their
// transfer lists, as between threads, one task later. Every archive sent to a worker is
// counted in `sentArchives`, so a test sees what crossed.
import { serveEngine, type EngineScope } from '@gladoffice/xlsx-wasm/host'
import { sheetsTasks } from '../../src/web/engine-tasks'
import { loadXlsxEngine } from '../xlsx-wasm-engine'

/** The byte length of each archive sent to any in-process worker, in order. */
export const sentArchives: number[] = []

type Listener = (event: { data: unknown }) => void

export class InProcessWorker {
  private readonly listeners: Listener[] = []
  private host: ((event: { data: never }) => void) | undefined
  private closed = false

  constructor() {
    const scope: EngineScope = {
      addEventListener: (_type, listener) => {
        this.host = listener as typeof this.host
      },
      postMessage: (message, transfer) => this.deliver(message, transfer, this.listeners),
      close: () => {
        this.closed = true
      },
    }
    serveEngine(scope, loadXlsxEngine, sheetsTasks)
  }

  addEventListener(type: string, listener: Listener) {
    if (type === 'message') this.listeners.push(listener)
  }

  postMessage(message: { args?: unknown[] }, transfer: Transferable[] = []) {
    for (const value of message.args ?? []) {
      const bytes = (value as { held?: number; bytes?: Uint8Array } | null)?.bytes
      if (typeof (value as { held?: number })?.held === 'number' && bytes)
        sentArchives.push(bytes.byteLength)
    }
    this.deliver(message, transfer, [(event) => this.host?.(event as { data: never })])
  }

  terminate() {
    this.closed = true
  }

  /** A closed worker takes no more requests; what it posted before still arrives. */
  private deliver(message: unknown, transfer: Transferable[], to: Listener[]) {
    const inbound = to !== this.listeners
    if (inbound && this.closed) return
    const data = structuredClone(message, { transfer })
    setTimeout(() => {
      for (const listener of to) listener({ data })
    })
  }
}
