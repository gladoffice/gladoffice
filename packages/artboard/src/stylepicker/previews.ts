// SPDX-License-Identifier: Apache-2.0
// Live previews (docs/spec/editors.md, Design panel › Live previews): the engine changes
// pages in a worker, so a panel full of options never blocks typing or scrolling. This
// module is the protocol on both sides and has no DOM: the worker imports it
// (`@gladoffice/artboard/style-previews`) with the engine the host gives it.
import type { DesignEngine, DesignItems, StyleEngine, StyleItems } from '../restyle/service'
import type { ArtboardDocument, Page } from '../types'

/** a whole style to preview (the gallery's cards, until its rework): its id and tuned items */
export interface PreviewStyle {
  id: string
  items?: StyleItems
}

/** design items to preview (the Design panel's options) */
export interface PreviewDesign {
  design: DesignItems
}

export type PreviewLook = PreviewStyle | PreviewDesign

export type PreviewRequest =
  | { type: 'doc'; doc: number; value: ArtboardDocument }
  | { type: 'drop'; doc: number }
  | { type: 'apply'; id: number; doc: number; look: PreviewLook; pages: number[] }
  | { type: 'cancel'; id: number }

export type PreviewResponse =
  { type: 'applied'; id: number; pages: Page[] } | { type: 'failed'; id: number; message: string }

/** a Worker, a worker's global scope or a MessagePort */
export interface PreviewPort {
  postMessage(message: unknown): void
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void
}

const itemsKey = (items: Partial<Record<string, string>>) =>
  Object.entries(items)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join(',')

const lookKey = (look: PreviewLook) =>
  'design' in look ? `design|${itemsKey(look.design)}` : `${look.id}|${itemsKey(look.items ?? {})}`

/** the engine the worker runs: design items, and whole styles for the gallery */
export type PreviewEngine = DesignEngine & StyleEngine

/**
 * The worker's side: documents kept by number, requests styled one at a time in the
 * order they came, with a turn of the event loop between them so a cancel sent meanwhile
 * is seen. `loadEngine` runs once, on the first request.
 */
export function serveStylePreviews(
  port: PreviewPort,
  loadEngine: () => Promise<PreviewEngine>,
): () => void {
  const docs = new Map<number, ArtboardDocument>()
  const queue: Extract<PreviewRequest, { type: 'apply' }>[] = []
  let engine: Promise<PreviewEngine> | undefined
  let running = false
  const resolved = new Map<string, Awaited<ReturnType<StyleEngine['resolveStyle']>>>()

  const next = async () => {
    if (running) return
    running = true
    while (queue.length) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      const job = queue.shift()
      if (!job) break
      try {
        const doc = docs.get(job.doc)
        if (!doc) throw new Error(`No document ${job.doc}`)
        const loaded = await (engine ??= loadEngine())
        const look = job.look
        let result
        if ('design' in look) {
          // a photo treatment shows only with photo colour (editors.md, Changing design items)
          const photoColour = look.design.photos ? { photoColour: true } : {}
          result = await loaded.applyItems(doc, look.design, { pages: job.pages, ...photoColour })
        } else {
          const key = lookKey(look)
          let style = resolved.get(key)
          if (!style) {
            style = await loaded.resolveStyle(look.id, look.items)
            resolved.set(key, style)
          }
          result = await loaded.applyStyle(doc, style, { pages: job.pages })
        }
        const pages = job.pages.map((i) => result.doc.pages[i]!).filter(Boolean)
        port.postMessage({ type: 'applied', id: job.id, pages } satisfies PreviewResponse)
      } catch (error) {
        port.postMessage({
          type: 'failed',
          id: job.id,
          message: error instanceof Error ? error.message : String(error),
        } satisfies PreviewResponse)
      }
    }
    running = false
  }

  const listener = (event: MessageEvent) => {
    const message = event.data as PreviewRequest
    if (message.type === 'doc') docs.set(message.doc, message.value)
    else if (message.type === 'drop') docs.delete(message.doc)
    else if (message.type === 'cancel') {
      const at = queue.findIndex((job) => job.id === message.id)
      if (at >= 0) queue.splice(at, 1)
    } else if (message.type === 'apply') {
      queue.push(message)
      void next()
    }
  }
  port.addEventListener('message', listener)
  return () => port.removeEventListener('message', listener)
}

/** Pages of a document with a look, from the worker. */
export interface StylePreviewService {
  /** the `pages` (0-based) of `doc` with `look`; aborting drops a request not yet started */
  apply(
    doc: ArtboardDocument,
    look: PreviewLook,
    pages: number[],
    signal?: AbortSignal,
  ): Promise<Page[]>
  dispose(): void
}

/** documents the worker keeps; older ones are dropped */
export const PREVIEW_DOCS = 32
/** answers the client keeps */
const PREVIEW_CACHE = 300

/**
 * The page's side. Each document is sent once (by identity) and the worker keeps the last
 * `PREVIEW_DOCS`; answers are cached by document, look and pages. `dispose` ends the port.
 */
export function createStylePreviews(
  port: PreviewPort,
  dispose: () => void = () => {},
): StylePreviewService {
  const ids = new WeakMap<ArtboardDocument, number>()
  const held: number[] = []
  let nextDoc = 1
  let nextRequest = 1
  const pending = new Map<
    number,
    { resolve: (pages: Page[]) => void; reject: (e: Error) => void }
  >()
  const listener = (event: MessageEvent) => {
    const message = event.data as PreviewResponse
    const waiting = pending.get(message.id)
    if (!waiting) return
    pending.delete(message.id)
    if (message.type === 'applied') waiting.resolve(message.pages)
    else waiting.reject(new Error(message.message))
  }
  port.addEventListener('message', listener)

  const docId = (doc: ArtboardDocument): number => {
    let id = ids.get(doc)
    if (id === undefined || !held.includes(id)) {
      id = nextDoc++
      ids.set(doc, id)
      port.postMessage({ type: 'doc', doc: id, value: doc } satisfies PreviewRequest)
      held.push(id)
      while (held.length > PREVIEW_DOCS) {
        const old = held.shift()!
        port.postMessage({ type: 'drop', doc: old } satisfies PreviewRequest)
        for (const key of cache.keys()) if (key.startsWith(`${old}#`)) cache.delete(key)
      }
    } else {
      // used again: the last to be dropped
      held.splice(held.indexOf(id), 1)
      held.push(id)
    }
    return id
  }

  /** one request to the worker, shared by every card that asks the same */
  interface Entry {
    id: number
    answer: Promise<Page[]>
    settled: boolean
    /** callers with a signal still waiting */
    waiting: number
    /** a caller without a signal waits for it: never cancelled */
    pinned: boolean
  }
  const cache = new Map<string, Entry>()

  const request = (doc0: number, look: PreviewLook, pages: number[], key: string): Entry => {
    const id = nextRequest++
    const entry: Entry = { id, answer: undefined!, settled: false, waiting: 0, pinned: false }
    entry.answer = new Promise<Page[]>((resolve, reject) => {
      pending.set(id, { resolve, reject })
    })
    entry.answer.then(
      () => (entry.settled = true),
      () => {
        entry.settled = true
        // a failure is not kept: the next card asks again
        if (cache.get(key) === entry) cache.delete(key)
      },
    )
    port.postMessage({
      type: 'apply',
      id,
      doc: doc0,
      look:
        'design' in look
          ? { design: { ...look.design } }
          : { id: look.id, ...(look.items ? { items: { ...look.items } } : {}) },
      pages,
    } satisfies PreviewRequest)
    return entry
  }

  return {
    apply(doc, look, pages, signal) {
      if (signal?.aborted) return Promise.reject(abortError())
      const doc0 = docId(doc)
      const key = `${doc0}#${lookKey(look)}#${pages.join(',')}`
      let entry = cache.get(key)
      if (entry) cache.delete(key)
      else entry = request(doc0, look, pages, key)
      cache.set(key, entry)
      while (cache.size > PREVIEW_CACHE) cache.delete(cache.keys().next().value!)
      if (!signal) entry.pinned = true
      if (!signal || entry.settled) return entry.answer
      const own = entry
      own.waiting++
      return new Promise<Page[]>((resolve, reject) => {
        const abort = () => {
          own.waiting--
          reject(abortError())
          // nobody waits for it any more: the worker skips it if it has not started
          if (!own.waiting && !own.pinned && !own.settled && pending.has(own.id)) {
            pending.delete(own.id)
            if (cache.get(key) === own) cache.delete(key)
            port.postMessage({ type: 'cancel', id: own.id } satisfies PreviewRequest)
          }
        }
        signal.addEventListener('abort', abort, { once: true })
        own.answer.then(
          (value) => {
            signal.removeEventListener('abort', abort)
            own.waiting--
            resolve(value)
          },
          (error: Error) => {
            signal.removeEventListener('abort', abort)
            own.waiting--
            reject(error)
          },
        )
      })
    },
    dispose() {
      port.removeEventListener('message', listener)
      for (const waiting of pending.values()) waiting.reject(abortError())
      pending.clear()
      cache.clear()
      dispose()
    },
  }
}

function abortError(): Error {
  return new DOMException('The preview was cancelled.', 'AbortError')
}
