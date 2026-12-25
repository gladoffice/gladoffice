// SPDX-License-Identifier: Apache-2.0
import { isStaleChunkError } from '@gladoffice/platform/stale-chunk'

const RETRY_MS = 30_000

/**
 * `load`, an `import()` of what the page draws by itself, asked again after a lost connection:
 * nobody presses anything to ask again (docs/spec/quality.md, Nothing spins forever). It ends
 * with undefined once `wanted` says no; an error of the module itself rejects.
 */
export async function loadUntilThere<T>(
  load: () => Promise<T>,
  wanted: () => boolean,
): Promise<T | undefined> {
  while (wanted()) {
    try {
      return await load()
    } catch (error) {
      if (!isStaleChunkError(error)) throw error
    }
    // a browser may not notice that the connection is back, so not on its event alone
    await new Promise<void>((resolve) => {
      const again = () => {
        clearTimeout(timer)
        window.removeEventListener('online', again)
        resolve()
      }
      const timer = setTimeout(again, RETRY_MS)
      window.addEventListener('online', again)
    })
  }
  return undefined
}
