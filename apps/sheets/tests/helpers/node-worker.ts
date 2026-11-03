// SPDX-License-Identifier: Apache-2.0
// XlsxWorkerClient's Worker for tests, backed by a Node worker thread running the same
// engine as the browser's worker (helpers/xlsx-node-worker.mjs).
import { Worker as NodeWorker } from 'node:worker_threads'

export function nodeWorker(): Worker {
  const thread = new NodeWorker(new URL('./xlsx-node-worker.mjs', import.meta.url))
  const listeners = new Map<string, Array<(event: unknown) => void>>()
  const emit = (type: string, event: unknown) => {
    for (const fn of listeners.get(type) ?? []) fn(event)
  }
  thread.on('message', (data) => emit('message', { data }))
  thread.on('error', (error) => emit('error', { message: error.message }))
  return {
    addEventListener: (type: string, fn: (event: unknown) => void) =>
      listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    postMessage: (message: unknown) => thread.postMessage(message),
    terminate: () => void thread.terminate(),
  } as unknown as Worker
}
