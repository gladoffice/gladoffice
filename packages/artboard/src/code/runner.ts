// SPDX-License-Identifier: Apache-2.0
/**
 * The app's side of the seek contract (docs/spec/code-layer.md, 2 and 3): a frame of the
 * content origin's `code` page, the script sent with a port of our own once the page says it
 * is ready, then renders and captures over that port, under a watchdog from the first
 * moment. Live playback, posters (B) and the video export (A) all draw through `startCode`.
 */
import { CONTENT_SANDBOX, contentUrl } from '@gladoffice/ui/content-frame'
import {
  canvasSize,
  type CodeInfo,
  type CodeInit,
  type CodePointer,
  type HostMessage,
} from './protocol'

export interface CodeRunner {
  /** the script has run its setup; rejects with its error */
  ready: Promise<void>
  /** draws the moment `t` (seconds on the page clock); resolves when it is drawn */
  render(t: number, info?: CodeInfo): Promise<void>
  /** draws the moment `t` and returns the canvas as a bitmap */
  capture(t: number, info?: CodeInfo): Promise<ImageBitmap>
  resize(width: number, height: number, pixelRatio: number): void
  pointer(p: CodePointer): void
  /** stops the code as a timeout does, without an error */
  close(): void
}

/** how long a frame may take before the code counts as stopped, ms */
export const FRAME_TIMEOUT = 5000
/** how long the page may take to load and the script its setup, ms */
export const START_TIMEOUT = 15_000

const STOPPED = 'The code stopped responding'

function loadCodePage(frame: HTMLIFrameElement) {
  frame.setAttribute('sandbox', CONTENT_SANDBOX.code)
  frame.src = contentUrl('code')
}

export class CodeError extends Error {
  override name = 'CodeError'
}

const isBitmap = (value: unknown): value is ImageBitmap =>
  typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap

interface Pending {
  /** the only reply that answers it */
  reply: 'rendered' | 'captured'
  /** a capture's bitmap size, as the page was told to size its canvas */
  size?: { width: number; height: number }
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
    startTimeout = START_TIMEOUT,
    load = loadCodePage,
  }: {
    onError?: (message: string) => void
    timeout?: number
    startTimeout?: number
    /** points the frame at the code page: the content origin's, or an exported page's own (site.ts) */
    load?: (frame: HTMLIFrameElement) => void
  } = {},
): CodeRunner {
  const channel = new MessageChannel()
  const port = channel.port1
  /** why the code stopped for good: every later request fails at once */
  let stopped: string | null = null
  let sent = false
  /** the script's setup has run */
  let started = false
  let box = { width: init.width, height: init.height, pixelRatio: init.pixelRatio }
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

  /**
   * The one way the code stops (a timeout, a failed setup, close): everything waiting
   * fails, and the frame is emptied, which ends the page and its worker with any script
   * still running there.
   */
  const stop = (reason: string, report: boolean) => {
    if (stopped) return
    stopped = reason
    clearTimeout(startTimer)
    removeEventListener('message', listen)
    for (const p of pending.values()) {
      clearTimeout(p.timer)
      p.reject(new CodeError(reason))
    }
    pending.clear()
    failReady(new CodeError(reason))
    port.onmessage = null
    port.close()
    // a srcdoc wins over src
    frame.removeAttribute('srcdoc')
    frame.src = 'about:blank'
    if (report) onError(reason)
  }
  // the page may never load, or the setup never end
  const startTimer = setTimeout(() => stop(STOPPED, true), startTimeout)

  const settle = (id: number) => {
    const p = pending.get(id)
    if (p) {
      clearTimeout(p.timer)
      pending.delete(id)
    }
    return p
  }

  /** handles a page message; true when its bitmap was handed on */
  const answer = (data: Record<string, unknown>, bitmap: ImageBitmap | null): boolean => {
    if (stopped) return false
    const id = typeof data.id === 'number' ? data.id : undefined
    if (data.op === 'ready' && !started) {
      started = true
      clearTimeout(startTimer)
      setReady()
      return false
    }
    if (data.op === 'error') {
      const message = typeof data.message === 'string' ? data.message.slice(0, 500) : 'Error'
      const p = id === undefined ? undefined : settle(id)
      // a setup that failed stops the code; a later error of its own (a timer) is only said
      if (!p) {
        if (started) onError(message)
        else stop(message, true)
        return false
      }
      p.reject(new CodeError(message))
      onError(message)
      return false
    }
    const p = id === undefined ? undefined : pending.get(id)
    if (!p || data.op !== p.reply || (p.reply === 'captured' && !bitmap)) return false
    settle(id!)
    if (p.reply === 'rendered') {
      p.resolve(undefined)
      return false
    }
    if (bitmap!.width !== p.size!.width || bitmap!.height !== p.size!.height) {
      p.reject(new CodeError('The capture has the wrong size'))
      return false
    }
    p.resolve(bitmap!)
    return true
  }

  port.onmessage = (event: MessageEvent<unknown>) => {
    const data = event.data
    if (!data || typeof data !== 'object') return
    const { bitmap } = data as { bitmap?: unknown }
    const kept = isBitmap(bitmap) ? bitmap : null
    if (!answer(data as Record<string, unknown>, kept)) kept?.close()
  }

  const request = async (op: 'render' | 'capture', t: number, info?: CodeInfo) => {
    await ready
    if (stopped) throw new CodeError(stopped)
    const id = ++lastId
    return new Promise<ImageBitmap | undefined>((resolve, reject) => {
      const timer = setTimeout(() => stop(STOPPED, true), timeout)
      pending.set(id, {
        reply: op === 'render' ? 'rendered' : 'captured',
        ...(op === 'capture' ? { size: canvasSize(box.width, box.height, box.pixelRatio) } : {}),
        resolve,
        reject,
        timer,
      })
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

  load(frame)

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
      if (stopped) return
      box = { width, height, pixelRatio }
      port.postMessage({ op: 'resize', width, height, pixelRatio } satisfies HostMessage)
    },
    pointer(p) {
      if (!stopped) port.postMessage({ op: 'pointer', ...p } satisfies HostMessage)
    },
    close: () => stop('closed', false),
  }
}
