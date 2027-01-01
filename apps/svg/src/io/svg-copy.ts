// SPDX-License-Identifier: Apache-2.0
// The page's side of a recovery copy (docs/spec/svg-editor.md, Recovery copy off the page).
import { runWorkerTask } from '@gladoffice/platform/worker-task'
import { nextTask } from '@gladoffice/platform/yield-to-main'
import type { Project } from '../model/types'
import type { CopyLayers, CopyStart } from './svg-copy-worker'

/** layers in one message: a few milliseconds of copying */
const PART = 1000

/** The bytes a Save of `project` writes, made in a worker; aborting `signal` stops it. */
export async function copyOffPage(project: Project, signal: AbortSignal): Promise<Uint8Array> {
  signal.throwIfAborted()
  const worker = new Worker(new URL('./svg-copy-worker.ts', import.meta.url), {
    type: 'module',
    name: 'svg-copy',
  })
  const { nodes, ...drawing } = project
  const ids = Object.keys(nodes)
  const start: CopyStart = { drawing, layers: ids.length }
  const sendLayers = async () => {
    for (let at = 0; at < ids.length && !signal.aborted; at += PART) {
      await nextTask()
      const part: CopyLayers = ids.slice(at, at + PART).map((id) => [id, nodes[id]!])
      worker.postMessage(part)
    }
  }
  const [{ bytes }] = await Promise.all([
    runWorkerTask<{ bytes: Uint8Array }>(worker, start, { signal }),
    sendLayers(),
  ])
  return bytes
}
