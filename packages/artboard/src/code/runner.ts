// SPDX-License-Identifier: Apache-2.0
/**
 * The app's side of the seek contract (docs/spec/code-layer.md, 3): a frame of the content
 * origin's `code` page, the script sent with a port of our own once the page says it is
 * ready, then renders and captures over that port. Live playback, posters (B) and the video
 * export (A) all draw through `startCode`.
 */
import { CONTENT_SANDBOX, contentUrl } from '@gladoffice/ui/content-frame'
import type { CodeInfo, CodeInit, CodePointer, HostMessage, PageMessage } from './protocol'

export interface CodeRunner {
  /** the script has run its setup; rejects with its error */
  ready: Promise<void>
  /** draws the moment `t` (seconds on the page clock); resolves when it is drawn */
  render(t: number, info?: CodeInfo): Promise<void>
  /** draws the moment `t` and returns the canvas as a bitmap */
  capture(t: number, info?: CodeInfo): Promise<ImageBitmap>
  resize(width: number, height: number, pixelRatio: number): void
  pointer(p: CodePointer): void
  close(): void
}

/** how long a frame may take before the code counts as stopped, ms */
export const FRAME_TIMEOUT = 5000

export class CodeError extends Error {
  override name = 'CodeError'
}

const isBitmap = (value: unknown): value is ImageBitmap =>
  typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap

interface Pending {
  resolve(value: ImageBitmap | undefined): void
  reject(error: Error): void
  timer: ReturnType<typeof setTimeout>
}

/**
 * Starts `init`'s script in `frame` (not yet in the document, or about to load: its address
 * and sandbox are set here). `onError` hears the script's errors that answer no request.
 */
export function startCode(
  frame: HTMLIFrameElement,
  init: CodeInit,
  {
    onError = () => {},
    timeout = FRAME_TIMEOUT,
  }: { onError?: (message: string) => void; timeout?: number } = {},
): CodeRunner {
  const channel = new MessageChannel()
  const port = channel.port1
  let closed = false
  let sent = false
  /** the script's setup has run */
  let started = false
  let setReady = () => {}
  let failReady: (error: Error) => void = () => {}
  const ready = new Promise<void>((resolve, reject) => {
    setReady = resolve
    failReady = reject
  })
  // a rejection nobody awaited is still reported through onError
  ready.catch(() => {})

  const listen = (event: MessageEvent) => {
    if (sent || event.source !== frame.contentWindow || event.origin !== 'null') return
    if ((event.data as { type?: unknown } | null)?.type !== 'gladoffice-content-ready') return
    sent = true
    frame.contentWindow?.postMessage({ ...init, type: 'gladoffice-content' }, '*', [channel.port2])
  }
  addEventListener('message', listen)

  const pending = new Map<number, Pending>()
  let lastId = 0
  /** why the code stopped for good: every later request fails at once */
  let broken: string | null = null
  const fail = (message: string) => {
    broken = message
    for (const [id, p] of pending) {
      clearTimeout(p.timer)
      p.reject(new CodeError(message))
      pending.delete(id)
    }
    failReady(new CodeError(message))
    onError(message)
  }

  port.onmessage = (event: MessageEvent<PageMessage>) => {
    const data = event.data as Partial<PageMessage> | null
    if (!data || typeof data !== 'object' || closed) return
    if (data.op === 'ready') {
      started = true
      return setReady()
    }
    if (data.op === 'error') {
      const message = typeof data.message === 'string' ? data.message.slice(0, 500) : 'Error'
      const p = typeof data.id === 'number' ? pending.get(data.id) : undefined
      // a setup that failed stops the code; a later error of its own (a timer) is only said
      if (!p) return started ? onError(message) : fail(message)
      clearTimeout(p.timer)
      pending.delete(data.id!)
      p.reject(new CodeError(message))
      onError(message)
      return
    }
    if (data.op !== 'rendered' && data.op !== 'captured') return
    const p = typeof data.id === 'number' ? pending.get(data.id) : undefined
    if (!p) return
    if (data.op === 'captured' && !isBitmap(data.bitmap)) return
    clearTimeout(p.timer)
    pending.delete(data.id!)
    p.resolve(data.op === 'captured' ? data.bitmap : undefined)
  }

  const request = async (op: 'render' | 'capture', t: number, info?: CodeInfo) => {
    await ready
    if (closed || broken) throw new CodeError(broken ?? 'closed')
    const id = ++lastId
    return new Promise<ImageBitmap | undefined>((resolve, reject) => {
      const timer = setTimeout(() => fail('The code stopped responding'), timeout)
      pending.set(id, { resolve, reject, timer })
      const message: HostMessage = { op, id, t, ...(info ? { info } : {}) }
      port.postMessage(message)
    })
  }

  // renders: one at a time; those asked meanwhile become one, at the latest moment
  let drawing: Promise<void> | null = null
  let next: {
    t: number
    info?: CodeInfo
    waiting: (() => void)[]
    failing: ((e: Error) => void)[]
  } | null = null
  const drain = () => {
    if (!next) return void (drawing = null)
    const job = next
    next = null
    drawing = request('render', job.t, job.info).then(
      () => job.waiting.forEach((resolve) => resolve()),
      (error: Error) => job.failing.forEach((reject) => reject(error)),
    )
    void drawing.then(drain)
  }

  frame.setAttribute('sandbox', CONTENT_SANDBOX.code)
  frame.src = contentUrl('code')

  return {
    ready,
    render(t, info) {
      return new Promise<void>((resolve, reject) => {
        next ??= { t, info, waiting: [], failing: [] }
        next.t = t
        next.info = info
        next.waiting.push(resolve)
        next.failing.push(reject)
        if (!drawing) drain()
      })
    },
    capture: async (t, info) => (await request('capture', t, info))!,
    resize(width, height, pixelRatio) {
      if (!closed)
        port.postMessage({ op: 'resize', width, height, pixelRatio } satisfies HostMessage)
    },
    pointer(p) {
      if (!closed) port.postMessage({ op: 'pointer', ...p } satisfies HostMessage)
    },
    close() {
      if (closed) return
      closed = true
      removeEventListener('message', listen)
      for (const p of pending.values()) clearTimeout(p.timer)
      pending.clear()
      port.close()
    },
  }
}
