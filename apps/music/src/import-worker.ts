// SPDX-License-Identifier: Apache-2.0
/**
 * Notation conversion off the main thread, for Open and File › Import (import-score.ts).
 * A refusal travels as `{ failed }` so its name and limit survive the message (the page
 * names the XML part limit in the UI language).
 */
import { importScore, type ImportAnswer } from './import-score'

export async function convert(file: { name: string; bytes: Uint8Array }): Promise<ImportAnswer> {
  try {
    return await importScore(file)
  } catch (error) {
    const failed = error instanceof Error ? error : new Error(String(error))
    const limit = (failed as Error & { limit?: unknown }).limit
    return {
      failed: {
        name: failed.name,
        message: failed.message,
        ...(typeof limit === 'number' ? { limit } : {}),
      },
    }
  }
}

addEventListener('message', async (event: MessageEvent<{ name: string; bytes: Uint8Array }>) => {
  postMessage(await convert(event.data))
})
