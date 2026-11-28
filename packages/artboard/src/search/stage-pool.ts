// SPDX-License-Identifier: Apache-2.0
/**
 * The pool of Web Workers that stage the template search index (`stage.worker.ts`), a
 * message at a time each (docs/spec/editors/design.md, Templates › search index).
 */
import type { StageMessage, StageReply, StageRequest, StagedCjk, StagedWords } from './stage'

/** a promise with its resolve and reject; a rejection nobody waits for is no error */
export function settle<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  void promise.catch(() => undefined)
  return { promise, resolve, reject }
}

/**
 * Stages requests off the main thread (`stageInWorkers`): each request's words without CJK,
 * and its CJK words once `cjk` asks for them.
 */
export interface StagePool {
  stage: (request: StageRequest) => {
    words: Promise<StagedWords>
    cjk: () => Promise<StagedCjk>
  }
  /** no more requests: each worker ends once it has answered its last */
  close: () => void
}

/** The pool that stages a scope of `templates`; null where none would run. */
export type StageOffThread = (templates: number) => StagePool | null

/** templates a staging worker takes at least: below it a worker's start costs more than it saves */
const WORKER_TEMPLATES = 1500
/** staging workers at most, beside the main thread */
const MAX_WORKERS = 8
/** templates a request takes at most: a larger category goes in equal pieces */
export const REQUEST_TEMPLATES = 1000

interface Job {
  id: number
  request: StageRequest
  words: ReturnType<typeof settle<StagedWords>>
  cjk: ReturnType<typeof settle<StagedCjk>>
  /** its CJK words are asked for */
  asked?: boolean
}

/**
 * Web Workers stage the requests (`StageOffThread`): up to `MAX_WORKERS`, one per
 * `WORKER_TEMPLATES` of the scope and one core fewer than the machine has. A free worker
 * takes the next request waiting; with none waiting, it stages the CJK words asked for of
 * one it has staged, so every request's other words come first, and no core counts CJK
 * words no query needs yet. The main thread stays free, and on a
 * machine with free cores the parts are staged at once. A worker that fails fails its
 * requests and every later one (the main thread stages them). None outside a browser page.
 */
export const stageInWorkers: StageOffThread = (templates) => {
  if (typeof Worker !== 'function' || typeof document === 'undefined') return null
  const most = Math.min(
    MAX_WORKERS,
    Math.max(1, (navigator.hardwareConcurrency || 2) - 1),
    Math.floor(templates / WORKER_TEMPLATES),
  )
  if (most < 1) return null
  const waiting: Job[] = []
  /** each worker's requests whose CJK words it has not staged yet */
  const workers = new Map<Worker, Job[]>()
  const idle: Worker[] = []
  let ids = 0
  let closed = false
  let failed: Error | undefined
  const fail = (job: Job) => {
    job.words.reject(failed)
    job.cjk.reject(failed)
  }
  const post = (worker: Worker, message: StageMessage) => worker.postMessage(message)
  /** the worker's next message, if any */
  const next = (worker: Worker) => {
    const job = waiting.shift()
    const later = workers.get(worker)!
    if (job) {
      later.push(job)
      post(worker, { id: job.id, request: job.request })
      return
    }
    const asked = later.find((each) => each.asked)
    if (asked) post(worker, { id: asked.id })
    else if (closed && !later.length) {
      workers.delete(worker)
      worker.terminate()
    } else idle.push(worker)
  }
  const start = () => {
    const worker = new Worker(new URL('./stage.worker.ts', import.meta.url), {
      type: 'module',
      name: 'template-search',
    })
    workers.set(worker, [])
    worker.onmessage = ({ data }: MessageEvent<StageReply>) => {
      const later = workers.get(worker)!
      const job = later.find(({ id }) => id === data.id)!
      if ('words' in data) job.words.resolve(data.words)
      else {
        later.splice(later.indexOf(job), 1)
        job.cjk.resolve(data.cjk)
      }
      next(worker)
    }
    worker.onerror = (event) => {
      event.preventDefault()
      worker.terminate()
      failed ??= new Error(`Template search worker: ${event.message}`)
      for (const job of [...workers.get(worker)!, ...waiting.splice(0)]) fail(job)
      workers.delete(worker)
    }
    return worker
  }
  return {
    stage(request) {
      const job: Job = { id: ids++, request, words: settle(), cjk: settle() }
      if (failed) fail(job)
      else {
        waiting.push(job)
        const worker = idle.pop() ?? (workers.size < most ? start() : undefined)
        if (worker) next(worker)
      }
      return {
        words: job.words.promise,
        cjk: () => {
          if (!job.asked && !failed) {
            job.asked = true
            const worker = idle.find((each) => workers.get(each)!.includes(job))
            if (worker) {
              idle.splice(idle.indexOf(worker), 1)
              next(worker)
            }
          }
          return job.cjk.promise
        },
      }
    },
    close() {
      closed = true
      for (const worker of idle.splice(0)) next(worker)
    },
  }
}
