// SPDX-License-Identifier: Apache-2.0
import { isStaleChunkError } from '@gladoffice/platform/stale-chunk'

/**
 * `load`, an `import()` of what the page draws by itself, asked again after a lost connection when
 * the browser is online again or the page is shown again: nobody presses anything to ask again
 * (docs/spec/quality.md, Nothing spins forever). Undefined once `signal` aborts; an error of the
 * module itself rejects.
 */
export async function loadUntilThere<T>(
  load: () => Promise<T>,
  signal: AbortSignal,
): Promise<T | undefined> {
  while (!signal.aborted) {
    try {
      return await load()
    } catch (error) {
      if (!isStaleChunkError(error)) throw error
    }
    if (signal.aborted) break
    await new Promise<void>((resolve) => {
      const heard = new AbortController()
      const again = () => {
        if (document.hidden && !signal.aborted) return
        heard.abort()
        resolve()
      }
      window.addEventListener('online', again, heard)
      document.addEventListener('visibilitychange', again, heard)
      signal.addEventListener('abort', again, heard)
    })
  }
  return undefined
}
