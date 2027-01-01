// SPDX-License-Identifier: Apache-2.0
// The translation worker's protocol (docs/spec/translate-offline.md): the page sends `translate`
// with a route and its texts; the worker answers with the first use's download, then the
// translations or an error.
import type { WorkerReply } from '@gladoffice/heavy-files/worker-client'
import type { DownloadProgress, OfflineRequest } from './api'
import type { Engine } from './engine'

/** the folder of the build's list of models and the site that serves them, absolute URLs */
export interface Folders {
  folder: string
  site: string
}

export type TranslateMessage =
  | ({ type: 'translate'; id: number; request: OfflineRequest } & Folders)
  | { type: 'cancel'; id: number }
export type TranslateReply =
  | Exclude<WorkerReply<Parameters<DownloadProgress>>, { type: 'result' }>
  | { type: 'result'; id: number; texts: string[] }

/** One request after another; the engine of the last route is kept. */
export function onOneEngine<Rest extends unknown[]>(
  open: (
    route: readonly string[],
    signal: AbortSignal | undefined,
    ...rest: Rest
  ) => Promise<Engine>,
) {
  let opened: { route: string; engine: Promise<Engine> } | null = null
  let queue: Promise<unknown> = Promise.resolve()
  const translate = async (
    { route, texts }: OfflineRequest,
    signal: AbortSignal | undefined,
    ...rest: Rest
  ): Promise<string[]> => {
    signal?.throwIfAborted()
    const name = route.join()
    if (opened?.route !== name) opened = { route: name, engine: open(route, signal, ...rest) }
    let engine: Engine | undefined
    try {
      engine = await opened.engine
      const out: string[] = []
      // the engine answers a call as a whole and is no faster with many texts in one, so a Cancel,
      // heard only when the thread is free, waits for one text
      for (const text of texts) {
        await new Promise((resolve) => setTimeout(resolve))
        signal?.throwIfAborted()
        out.push(engine.translate(text))
      }
      return out
    } catch (error) {
      // one that failed, or did not open, is not used again
      if (!engine || !signal?.aborted) opened = null
      throw error
    }
  }
  return (...request: Parameters<typeof translate>): Promise<string[]> => {
    const answer = queue.then(() => translate(...request))
    queue = answer.catch(() => {})
    return answer
  }
}

export function translateHandler(
  open: (
    route: readonly string[],
    signal: AbortSignal | undefined,
    folders: Folders,
    progress: DownloadProgress,
  ) => Promise<Engine>,
  post: (reply: TranslateReply) => void,
): (message: TranslateMessage) => Promise<void> {
  const translate = onOneEngine(open)
  const running = new Map<number, AbortController>()
  return async (message) => {
    const { id } = message
    if (message.type === 'cancel')
      return running.get(id)?.abort(new DOMException('Cancelled', 'AbortError'))
    const { signal } = running.set(id, new AbortController()).get(id)!
    try {
      const texts = await translate(message.request, signal, message, (...progress) =>
        post({ type: 'progress', id, progress }),
      )
      post({ type: 'result', id, texts })
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error)
      post({ type: 'error', id, message: signal.aborted ? 'AbortError' : why })
    } finally {
      running.delete(id)
    }
  }
}
