// SPDX-License-Identifier: Apache-2.0
// The app's Markdown parse worker (packages/markdown-docx/src/markup-worker.ts) in a Node
// worker thread, for the fuzz smoke run (tools/fuzz-smoke/open.mjs): the thread's port
// stands in for the Web Worker scope.
import { parentPort } from 'node:worker_threads'

globalThis.postMessage = (message) => parentPort.postMessage(message)
parentPort.on('message', (data) => globalThis.onmessage?.({ data }))
await import('../../packages/markdown-docx/src/markup-worker.ts')
