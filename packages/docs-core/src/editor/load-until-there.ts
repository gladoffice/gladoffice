// SPDX-License-Identifier: Apache-2.0
import { isStaleChunkError } from '@gladoffice/platform/stale-chunk'

/** A browser may not notice that the connection is back: a few tries of our own, then its word. */
const PAUSES_MS = [30_000, 60_000, 120_000]

/** Everything that waits, tried again together. */
const waiting = new Set<() => void>()
let pauses = 0
let timer: ReturnType<typeof setTimeout> | undefined

function pause(): void {
  clearTimeout(timer)
  if (!document.hidden && pauses < PAUSES_MS.length) timer = setTimeout(wake, PAUSES_MS[pauses++])
}

function stop(): void {
  clearTimeout(timer)
  window.removeEventListener('online', back)
  document.removeEventListener('visibilitychange', back)
}

function wake(): void {
  stop()
  const again = [...waiting]
  waiting.clear()
  for (const go of again) go()
}

/** Online again, or shown again; a hidden page waits until it is shown. */
function back(): void {
  if (document.hidden) return clearTimeout(timer)
  pauses = 0
  wake()
}

const nextTry = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const go = () => {
      signal.removeEventListener('abort', leave)
      resolve()
    }
    const leave = () => {
      waiting.delete(go)
      if (!waiting.size) {
        stop()
        pauses = 0
      }
      resolve()
    }
    signal.addEventListener('abort', leave, { once: true })
    if (!waiting.size) {
      window.addEventListener('online', back)
      document.addEventListener('visibilitychange', back)
      pause()
    }
    waiting.add(go)
  })

/**
 * `load`, an `import()` of what the page draws by itself, asked again after a lost connection:
 * nobody presses anything to ask again (docs/spec/quality.md, Nothing spins forever). It ends
 * with undefined once `signal` aborts; an error of the module itself rejects.
 */
export async function loadUntilThere<T>(
  load: () => Promise<T>,
  signal: AbortSignal,
): Promise<T | undefined> {
  while (!signal.aborted) {
    try {
      const part = await load()
      if (!waiting.size) pauses = 0
      return part
    } catch (error) {
      if (!isStaleChunkError(error)) throw error
    }
    if (!signal.aborted) await nextTry(signal)
  }
  return undefined
}
