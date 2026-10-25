// SPDX-License-Identifier: Apache-2.0
import { parentPort } from 'node:worker_threads'
import type { MusicDoc } from '@gladoffice/music-core'
import { renderAndBalance } from './reorchestrate-render'

parentPort!.on(
  'message',
  async ({ id, doc, target }: { id: string; doc: MusicDoc; target?: boolean }) => {
    try {
      parentPort!.postMessage({ id, result: await renderAndBalance(doc, { target }) })
    } catch (error) {
      parentPort!.postMessage({ id, error: String(error) })
    }
  },
)
