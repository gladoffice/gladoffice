// SPDX-License-Identifier: Apache-2.0
/**
 * The code page's worker (docs/spec/code-layer.md, 2 and 3): the context, the `glad` object
 * and the page clock, then the author's script, then the port's requests. The script runs
 * here and nowhere else: a worker cannot navigate, has no document and no WebRTC. Bundled
 * into the content origin's `code` page as text by apps/web/config/usercontent.ts (frame.ts
 * starts it); the app never loads it.
 */
import { mulberry32 } from '../animation/random'
import { codeSrc } from './model'
import {
  canvasSize,
  type CodeInfo,
  type CodePointer,
  type HostMessage,
  type PageMessage,
  type WorkerStart,
} from './protocol'

/** what `Date.now()` says at the page clock's 0: 2000-01-01T00:00:00Z */
const EPOCH = 946_684_800_000

/** what the script sees as the global `glad` */
export interface Glad {
  canvas: OffscreenCanvas
  ctx?: OffscreenCanvasRenderingContext2D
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

/** the worker's globals (the DOM typings stand in for the worker's; tests pass their own) */
export type CodeScope = typeof globalThis & { importScripts?: (...urls: string[]) => void }

/** runs the author's script in the worker (tests run it in place) */
type RunScript = (script: string, scope: CodeScope) => void | Promise<void>

/** the longest script run (code-layer.md, 2): WebKit fails a 40 MB `data:` script without a reason */
const MAX_SCRIPT = 8 * 1024 * 1024

/** a `data:` script, which the inherited policy allows; its exception is thrown here */
const importScript: RunScript = (script, scope) => {
  if (script.length > MAX_SCRIPT)
    throw new Error('the script is larger than 8 MB, the most a code element runs')
  scope.importScripts!(codeSrc(script))
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error)

/** the seed mixed with a moment's whole ms, so a render's numbers depend only on both */
export const momentSeed = (seed: number, t: number): number =>
  (seed ^ Math.imul(Math.round(t * 1000) | 0, 0x9e3779b1)) >>> 0

/**
 * Sets the worker up for `init`, draws on `canvas` and answers `port`. Returns once the
 * script has run (the host has its `ready` or `error` then).
 */
export async function start(
  { init, port, canvas }: WorkerStart,
  scope: CodeScope = globalThis as CodeScope,
  run: RunScript = importScript,
): Promise<void> {
  const post = (message: PageMessage, transfer: Transferable[] = []) =>
    port.postMessage(message, transfer)

  const glad: Glad = {
    canvas,
    width: init.width,
    height: init.height,
    pixelRatio: init.pixelRatio,
    params: Object.freeze(structuredClone(init.params)),
    seed: init.seed >>> 0,
    random: () => 0,
  }
  const size = () => canvasSize(glad.width, glad.height, glad.pixelRatio)
  const fit = () => Object.assign(canvas, size())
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
  scope.Math.random = glad.random
  Object.defineProperty(scope.performance, 'now', { configurable: true, value: () => now })
  scope.Date.now = () => EPOCH + now
  let nextFrame = 0
  let frames = new Map<number, FrameRequestCallback>()
  scope.requestAnimationFrame = (callback) => {
    frames.set(++nextFrame, callback)
    return nextFrame
  }
  scope.cancelAnimationFrame = (id) => void frames.delete(id)
  ;(scope as unknown as { glad: Glad }).glad = glad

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
      if (message.op === 'render') return post({ op: 'rendered', id: message.id })
      // the host takes only a bitmap of the size it asked for, and holds no bigger one
      const expected = size()
      if (canvas.width !== expected.width || canvas.height !== expected.height)
        throw new Error('the script changed the canvas size')
      const bitmap = await scope.createImageBitmap(canvas)
      post({ op: 'captured', id: message.id, bitmap }, [bitmap])
    } catch (error) {
      post({ op: 'error', id: message.id, message: messageOf(error) })
    }
  }

  try {
    await run(init.script, scope)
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
  scope.addEventListener('error', (event) =>
    post({ op: 'error', message: messageOf(event.error ?? event.message) }),
  )
}

/** the worker's entry: the first message is the page's start; nothing else is heard */
export function listen(scope: CodeScope = globalThis as CodeScope): void {
  const take = (event: MessageEvent<WorkerStart>) => {
    scope.removeEventListener('message', take)
    void start(event.data, scope)
  }
  scope.addEventListener('message', take)
}
