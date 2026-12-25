// SPDX-License-Identifier: Apache-2.0
/**
 * The runner the app uses: one LibreOffice per module and top-level page, in a hidden same-origin
 * frame (`convert/<module>/runner.html`, tools/lo-wasm/runtime), converting the files of
 * its family one at a time (docs/spec/architecture.md, The converter). The site is
 * cross-origin isolated (docs/HANDOVER.md §3.6), so the frame can run LibreOffice's
 * threads. An instance holds a fixed 1 GiB of shared memory that Firefox keeps after its
 * frame is removed, so the frame stays for later files; it is dropped after an error, a
 * job that stops reporting, a cancellation or ten idle minutes.
 */
import type { ConvertOptions, ConvertResult, Runner } from './index'
import type { ConverterPage } from './page-runner'

/**
 * What the frame says: `ready` once its script runs, the rest for one job; `loaded` is the
 * frame element's own load event.
 */
export type FromFrame =
  | { type: 'ready' }
  | { type: 'loaded' }
  | { type: 'progress'; id?: string; phase: 'download' | 'start' | 'convert'; fraction?: number }
  | { type: 'done'; id: string; bytes: Uint8Array }
  | { type: 'error'; id?: string; message: string }

/** A converter frame as the runner uses it (a hidden iframe; a fake in tests). */
export interface ConverterFrame {
  post(message: unknown, transfer?: Transferable[]): void
  /** the frame's messages; returns a function that stops listening */
  listen(handler: (message: FromFrame) => void): () => void
  remove(): void
}

/**
 * No word from a job in this long and it is given up. It counts from the job's last
 * progress report, so a slow first download (about 25 MB compressed) never runs out.
 */
const QUIET_MS = 180_000
/** A frame with no work for this long is dropped, and its memory with it. */
export const IDLE_MS = 600_000
/**
 * A frame page that loaded and has not said `ready` this long after is no converter: a
 * long-lived tab asking for a release's folder that is gone gets a 404 page.
 */
export const READY_MS = 5_000
/** before a converter page that could not be fetched is asked for again */
export const ASK_AGAIN_MS = 1000

type Job = Parameters<Runner['run']>[1]

interface Instance {
  frame: ConverterFrame
  ready: Promise<void>
  /** the running job's handler for the frame's messages */
  current: ((message: FromFrame) => void) | null
  stop(): void
}

/**
 * The runner an editor frame's converter uses: the top-level page's (`ownPageRunner`,
 * page-runner.ts), whose frames, listeners and idle timers survive closing an editor tab, or
 * on a page that set none, one of its own.
 */
export function pageRunner(): Runner | undefined {
  if (typeof window === 'undefined') return undefined
  const page = window.top! as ConverterPage
  return (page.__gladofficeConverterRunner ??= frameRunner())
}

export function frameRunner(deps: { createFrame?: (src: string) => ConverterFrame } = {}): Runner {
  const createFrame = deps.createFrame ?? iframe
  const instances = new Map<string, Instance>()
  /** per module: its jobs, one after another, and the idle clock; they outlive a frame */
  const lanes = new Map<
    string,
    { queue: Promise<unknown>; idle: ReturnType<typeof setTimeout> | undefined }
  >()

  const drop = (base: string, instance: Instance) => {
    instance.stop()
    instance.frame.remove()
    if (instances.get(base) === instance) instances.delete(base)
  }

  const start = (base: string): Instance => {
    const frame = createFrame(new URL('runner.html', base).href)
    let ready!: () => void
    let said = false
    let late: ReturnType<typeof setTimeout> | undefined
    const instance: Instance = {
      frame,
      ready: new Promise<void>((resolve) => (ready = resolve)),
      current: null,
      stop: () => undefined,
    }
    const listening = frame.listen((message) => {
      if (message.type === 'ready') {
        said = true
        clearTimeout(late)
        ready()
      } else if (message.type === 'loaded') {
        clearTimeout(late)
        if (!said)
          late = setTimeout(
            () => instance.current?.({ type: 'error', message: 'The converter did not start.' }),
            READY_MS,
          )
      } else instance.current?.(message)
    })
    instance.stop = () => {
      clearTimeout(late)
      listening()
    }
    instances.set(base, instance)
    return instance
  }

  const runJob = (
    base: string,
    instance: Instance,
    job: Job,
    options: ConvertOptions,
  ): Promise<ConvertResult> =>
    new Promise<ConvertResult>((resolve, reject) => {
      const id = newId()
      let timer: ReturnType<typeof setTimeout> | undefined
      const end = () => {
        clearTimeout(timer)
        instance.current = null
        options.signal?.removeEventListener('abort', onAbort)
      }
      // a job that fails takes its LibreOffice with it: the next file starts afresh
      const fail = (error: Error) => {
        end()
        drop(base, instance)
        reject(error)
      }
      const onAbort = () => fail(new DOMException('The conversion was cancelled.', 'AbortError'))
      const quiet = () => {
        clearTimeout(timer)
        timer = setTimeout(() => fail(new Error('The conversion stopped responding.')), QUIET_MS)
      }
      options.signal?.addEventListener('abort', onAbort)
      quiet()
      instance.current = (message) => {
        // another job's message is not ours; an error without a job is the frame failing
        const about = 'id' in message ? message.id : undefined
        if (about !== id && !(message.type === 'error' && about === undefined)) return
        quiet()
        if (message.type === 'progress') options.onProgress?.(message.phase, message.fraction)
        else if (message.type === 'done') {
          end()
          resolve({ bytes: message.bytes, format: job.to })
        } else if (message.type === 'error') fail(new Error(message.message))
      }
      instance.ready.then(() => {
        if (instance.current === null) return
        const bytes = job.bytes.slice()
        instance.frame.post({ type: 'job', id, bytes, to: job.to, filter: job.filter }, [
          bytes.buffer,
        ])
      })
    })

  return {
    run(base, job, options) {
      let lane = lanes.get(base)
      if (!lane) lanes.set(base, (lane = { queue: Promise.resolve(), idle: undefined }))
      clearTimeout(lane.idle)
      const result = lane.queue.then(() => {
        // cancelled while waiting: nothing ran, so the frame stays
        if (options.signal?.aborted)
          throw new DOMException('The conversion was cancelled.', 'AbortError')
        // the frame live at this job's turn: a job before it may have dropped one
        return runJob(base, instances.get(base) ?? start(base), job, options)
      })
      const queue = (lane.queue = result.catch(() => undefined))
      // the last job of a burst starts the idle clock; a new job stops it
      void queue.then(() => {
        if (lane.queue !== queue) return
        lane.idle = setTimeout(() => {
          const instance = instances.get(base)
          if (instance) drop(base, instance)
        }, IDLE_MS)
      })
      return result
    },
  }
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
}

/** The hidden iframe a module runs in. */
function iframe(src: string): ConverterFrame {
  const frame = document.createElement('iframe')
  frame.hidden = true
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.src = src
  document.body.append(frame)
  return {
    post: (message, transfer = []) =>
      frame.contentWindow?.postMessage(message, location.origin, transfer),
    listen(handler) {
      const onMessage = (event: MessageEvent<FromFrame>) => {
        if (event.source !== frame.contentWindow || event.origin !== location.origin) return
        handler(event.data)
      }
      const onLoad = () => handler({ type: 'loaded' })
      addEventListener('message', onMessage)
      frame.addEventListener('load', onLoad)
      // Safari and Firefox fire no load for a page they could not reach. Asked twice: one broken
      // request says nothing of a frame that is still loading
      fetch(src).catch(() => setTimeout(() => fetch(src).catch(onLoad), ASK_AGAIN_MS))
      return () => {
        removeEventListener('message', onMessage)
        frame.removeEventListener('load', onLoad)
      }
    },
    remove: () => frame.remove(),
  }
}
