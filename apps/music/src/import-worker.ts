// SPDX-License-Identifier: Apache-2.0
/** File › Import's conversion, off the main thread so Cancel stops it (import-score.ts). */
import { importScore } from './import-score'

addEventListener('message', async (event: MessageEvent<{ name: string; bytes: Uint8Array }>) => {
  try {
    postMessage(await importScore(event.data))
  } catch (error) {
    postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
})
