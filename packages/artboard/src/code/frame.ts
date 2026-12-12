// SPDX-License-Identifier: Apache-2.0
/**
 * The code page's window (docs/spec/code-layer.md, 2): shows the canvas and starts the
 * worker that runs the author's script, then does nothing more. Bundled into the content
 * origin's `code` page by apps/web/config/usercontent.ts with the worker's bundle as
 * GLADOFFICE_CODE_WORKER; the app never loads it.
 */
import type { CodeInit, WorkerStart } from './protocol'

declare const GLADOFFICE_CODE_WORKER: string

/**
 * Hands the canvas, the init and the app's port to a worker made from `source`. The page
 * keeps no handle on the worker's messages: whatever the script says goes to the port only.
 */
export function startWorker(
  init: CodeInit,
  port: MessagePort,
  source: string,
  doc: Document = document,
  makeWorker: (url: string) => Worker = (url) => new Worker(url),
): void {
  doc.documentElement.style.cssText = 'margin:0;height:100%;overflow:hidden;background:transparent'
  doc.body.style.cssText = 'margin:0;height:100%;overflow:hidden'
  const canvas = doc.createElement('canvas')
  canvas.style.cssText = 'display:block;width:100%;height:100%'
  doc.body.append(canvas)
  // a blob: worker inherits this page's policy and opaque origin, so it reaches nothing
  const worker = makeWorker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })))
  const offscreen = canvas.transferControlToOffscreen()
  const start: WorkerStart = { init, port, canvas: offscreen }
  worker.postMessage(start, [port, offscreen])
}

/** the content page's entry: its receiver (page-policy.mjs) calls it with the app's message and its port */
export function answerParent(init: CodeInit, ports: readonly MessagePort[]): void {
  const port = ports[0]
  if (port) startWorker(init, port, GLADOFFICE_CODE_WORKER)
}
