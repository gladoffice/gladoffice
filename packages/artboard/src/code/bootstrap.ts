// SPDX-License-Identifier: Apache-2.0
/**
 * The code page's side of the seek contract (docs/spec/code-layer.md, 3): the canvas, its
 * context, the `glad` object and the page clock, then the author's script, then the port's
 * requests. Bundled into the content origin's `code` page by apps/web/config/usercontent.ts;
 * the app never loads it.
 */
import { mulberry32 } from '../animation/random'
import {
  MAX_CANVAS_SIDE,
  type CodeInfo,
  type CodeInit,
  type CodePointer,
  type HostMessage,
  type PageMessage,
} from './protocol'

/** what `Date.now()` says at the page clock's 0: 2000-01-01T00:00:00Z */
const EPOCH = 946_684_800_000

/** what the script sees as the global `glad` */
export interface Glad {
  canvas: HTMLCanvasElement
  ctx?: CanvasRenderingContext2D
  gl?: WebGL2RenderingContext
  width: number
  height: number
  pixelRatio: number
  params: Readonly<Record<string, unknown>>
  seed: number
  random(): number
  render?: (t: number, info: CodeInfo) => unknown
  resize?: () => unknown
  pointer?: (p: CodePointer) => unknown
}

/** runs the author's script in the page (tests run it in place) */
type RunScript = (script: string, win: Window) => Promise<void>

/**
 * As a `blob:` script of the page, which its policy allows: errors thrown while it runs reach
 * the window's `error` event before its `load`.
 */
const runAsScript: RunScript = (script, win) =>
  new Promise((resolve, reject) => {
    const doc = win.document
    const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }))
    let thrown: unknown
    let failed = false
    const onError = (event: ErrorEvent) => {
      if (failed) return
      failed = true
      thrown = event.error ?? event.message
    }
    win.addEventListener('error', onError)
    const tag = doc.createElement('script')
    tag.src = url
    const done = () => {
      win.removeEventListener('error', onError)
      URL.revokeObjectURL(url)
      tag.remove()
    }
    tag.onload = () => {
      done()
      if (failed) reject(thrown)
      else resolve()
    }
    tag.onerror = () => {
      done()
      reject(new Error('The script could not be loaded'))
    }
    doc.body.append(tag)
  })

const messageOf = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error)

/** the seed mixed with a moment's whole ms, so a render's numbers depend only on both */
export const momentSeed = (seed: number, t: number): number =>
  (seed ^ Math.imul(Math.round(t * 1000) | 0, 0x9e3779b1)) >>> 0

/** canvas pixels for a box, at most MAX_CANVAS_SIDE a side */
export function canvasSize(width: number, height: number, pixelRatio: number) {
  const w = Math.max(1, width * pixelRatio)
  const h = Math.max(1, height * pixelRatio)
  const k = Math.min(1, MAX_CANVAS_SIDE / Math.max(w, h))
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) }
}

/**
 * Sets the page up for `init` and answers `port`. Returns once the script has run (the
 * host has its `ready` or `error` then).
 */
export async function start(
  init: CodeInit,
  port: MessagePort,
  win: Window & typeof globalThis = window,
  run: RunScript = runAsScript,
): Promise<void> {
  const post = (message: PageMessage, transfer: Transferable[] = []) =>
    port.postMessage(message, transfer)
  const doc = win.document
  doc.documentElement.style.cssText = 'margin:0;height:100%;overflow:hidden;background:transparent'
  doc.body.style.cssText = 'margin:0;height:100%;overflow:hidden'
  const canvas = doc.createElement('canvas')
  canvas.style.cssText = 'display:block;width:100%;height:100%'
  doc.body.append(canvas)

  const glad: Glad = {
    canvas,
    width: init.width,
    height: init.height,
    pixelRatio: init.pixelRatio,
    params: Object.freeze(structuredClone(init.params)),
    seed: init.seed >>> 0,
    random: () => 0,
  }
  const fit = () => Object.assign(canvas, canvasSize(glad.width, glad.height, glad.pixelRatio))
  fit()
  if (init.runtime === 'webgl2') {
    glad.gl =
      canvas.getContext('webgl2', { preserveDrawingBuffer: true, premultipliedAlpha: true }) ??
      undefined
  } else glad.ctx = canvas.getContext('2d') ?? undefined

  // the page clock: what the script reads as the time is the moment being drawn
  let now = 0
  let random = mulberry32(glad.seed)
  glad.random = () => random()
  win.Math.random = glad.random
  Object.defineProperty(win.performance, 'now', { configurable: true, value: () => now })
  win.Date.now = () => EPOCH + now
  let nextFrame = 0
  let frames = new Map<number, FrameRequestCallback>()
  win.requestAnimationFrame = (callback) => {
    frames.set(++nextFrame, callback)
    return nextFrame
  }
  win.cancelAnimationFrame = (id) => void frames.delete(id)
  ;(win as unknown as { glad: Glad }).glad = glad

  const draw = async (t: number, info: CodeInfo = {}) => {
    if (typeof glad.render !== 'function') throw new Error('glad.render is not a function')
    now = t * 1000
    random = mulberry32(momentSeed(glad.seed, t))
    if (glad.ctx) glad.ctx.setTransform(glad.pixelRatio, 0, 0, glad.pixelRatio, 0, 0)
    if (glad.gl) glad.gl.viewport(0, 0, canvas.width, canvas.height)
    // callbacks asked for before this moment get it; those they ask for wait for the next
    const due = frames
    frames = new Map()
    for (const callback of due.values()) callback(now)
    await glad.render(t, info)
  }

  // one request at a time, in the order they came
  let queue = Promise.resolve()
  const handle = async (message: HostMessage) => {
    if (message.op === 'resize') {
      glad.width = message.width
      glad.height = message.height
      glad.pixelRatio = message.pixelRatio
      fit()
      await glad.resize?.()
      return
    }
    if (message.op === 'pointer') {
      const { type, x, y } = message
      await glad.pointer?.({ type, x, y })
      return
    }
    try {
      await draw(message.t, message.info)
      if (message.op === 'render') post({ op: 'rendered', id: message.id })
      else {
        const bitmap = await win.createImageBitmap(canvas)
        post({ op: 'captured', id: message.id, bitmap }, [bitmap])
      }
    } catch (error) {
      post({ op: 'error', id: message.id, message: messageOf(error) })
    }
  }

  try {
    await run(init.script, win)
    if (typeof glad.render !== 'function') throw new Error('glad.render is not a function')
    post({ op: 'ready' })
  } catch (error) {
    post({ op: 'error', message: messageOf(error) })
    return
  }
  port.onmessage = (event: MessageEvent<HostMessage>) => {
    const message = event.data
    queue = queue.then(() => handle(message)).catch(() => {})
  }
  // a later error of the script's own (a timer, a rejected promise of its own)
  win.addEventListener('error', (event) =>
    post({ op: 'error', message: messageOf(event.error ?? event.message) }),
  )
}

/** the content page's entry: receive.js calls it with the app's message and its port */
export function answerParent(init: CodeInit, ports: readonly MessagePort[]): void {
  const port = ports[0]
  if (port) void start(init, port)
}
