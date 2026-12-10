// SPDX-License-Identifier: Apache-2.0
// Pages recognised on several Tesseract workers at once (docs/spec/native-compute.md, Multi-core OCR).
import type { OcrProgress } from './index'

/** One worker reading a 300 dpi A4 page, measured (native-compute.md, Multi-core OCR). */
export const OCR_WORKER_MB = 160
/** More workers gain little: one PDFium worker draws every page. */
export const OCR_MAX_WORKERS = 4

export interface OcrMachine {
  cores?: number
  memoryGb?: number
}

function thisMachine(): OcrMachine {
  const nav = (
    globalThis as { navigator?: { hardwareConcurrency?: number; deviceMemory?: number } }
  ).navigator
  return { cores: nav?.hardwareConcurrency, memoryGb: nav?.deviceMemory }
}

export function ocrPoolSize(pages: number, machine: OcrMachine = thisMachine()): number {
  const cores = Math.max(1, (machine.cores || 2) - 1)
  const byMemory = Math.floor(((machine.memoryGb || 4) * 1024) / 4 / OCR_WORKER_MB)
  return Math.max(1, Math.min(pages, cores, OCR_MAX_WORKERS, byMemory))
}

export interface PoolWorker {
  terminate(): Promise<unknown>
}

interface Slot<W> {
  worker: Promise<W>
  report: ((p: OcrProgress) => void) | null
}

export type PageOutcome<R> = { value: R } | { error: unknown }

export interface PoolRun<W, R> {
  count: number
  size: number
  task(worker: W, index: number): Promise<R>
  /** Called in index order, each after the one before it has finished. */
  deliver(index: number, outcome: PageOutcome<R>): void | Promise<void>
  onProgress?(index: number, p: OcrProgress): void
  /** Called before each task; throw to cancel the run. */
  beforeTask?(): void
  signal?: AbortSignal
}

/**
 * The workers of one language set. `run` reads `count` items on at most `size` of them;
 * a run that is cancelled or fails ends them all, a run that ends well keeps them for
 * `keepMs` (null: ends them at once).
 */
export class OcrPool<W extends PoolWorker> {
  private slots: Slot<W>[] = []
  private timer: ReturnType<typeof setTimeout> | undefined
  private running = false

  constructor(
    private readonly create: (report: (p: OcrProgress) => void) => Promise<W>,
    private readonly keepMs: number | null,
    private readonly onIdleEnd: () => void = () => {},
  ) {}

  get workers(): number {
    return this.slots.length
  }

  private slot(index: number): Slot<W> {
    let slot = this.slots[index]
    // the others start once the first has its language data, which is then in the
    // browser's cache: one download, not one per worker
    if (!slot) this.slots[index] = slot = this.fresh(index ? this.slots[0]?.worker : undefined)
    return slot
  }

  private fresh(after?: Promise<W>): Slot<W> {
    const slot: Slot<W> = { worker: null!, report: null }
    const create = () => this.create((p) => slot.report?.(p))
    slot.worker = after ? after.then(create, create) : create()
    slot.worker.catch(() => {})
    return slot
  }

  private static end<W extends PoolWorker>(slot: Slot<W>): void {
    void slot.worker.then((w) => w.terminate()).catch(() => {})
  }

  dispose(): void {
    clearTimeout(this.timer)
    const slots = this.slots
    this.slots = []
    for (const slot of slots) OcrPool.end(slot)
  }

  async run<R>(job: PoolRun<W, R>): Promise<void> {
    if (this.running) throw new Error('OCR pool is busy')
    this.running = true
    clearTimeout(this.timer)
    const { count } = job
    let stop!: (error: unknown) => void
    const stopped = new Promise<never>((_, reject) => (stop = reject))
    let halted = false
    const halt = (error: unknown) => {
      if (halted) return
      halted = true
      this.dispose()
      stop(error)
    }
    const onAbort = () => halt(job.signal!.reason)
    job.signal?.addEventListener('abort', onAbort)

    const outcomes: (PageOutcome<R> | undefined)[] = new Array(count)
    let next = 0
    let delivering = Promise.resolve()
    const settle = (index: number, outcome: PageOutcome<R>) => {
      outcomes[index] = outcome
      delivering = delivering.then(async () => {
        while (!halted && next < count && outcomes[next]) {
          const i = next++
          const o = outcomes[i]!
          outcomes[i] = undefined
          await job.deliver(i, o)
        }
      })
      delivering.catch(halt)
    }

    let taken = 0
    const lane = async (n: number) => {
      while (!halted && taken < count) {
        let worker: W
        const slot = this.slot(n)
        try {
          job.signal?.throwIfAborted()
          job.beforeTask?.()
          worker = await slot.worker
        } catch (error) {
          return halt(error)
        }
        if (halted || taken >= count) return
        const index = taken++
        slot.report = (p) => job.onProgress?.(index, p)
        try {
          settle(index, { value: await job.task(worker, index) })
        } catch (error) {
          if (halted) return
          settle(index, { error })
          // a worker that threw may be broken: the next page gets a new one
          OcrPool.end(slot)
          this.slots[n] = this.fresh()
        } finally {
          slot.report = null
        }
      }
    }

    try {
      const lanes = Array.from({ length: Math.max(1, Math.min(job.size, count)) }, (_, n) =>
        lane(n),
      )
      await Promise.race([Promise.all(lanes).then(() => delivering), stopped])
      if (halted) await stopped
    } catch (error) {
      halt(error)
      throw error
    } finally {
      job.signal?.removeEventListener('abort', onAbort)
      this.running = false
    }
    if (this.keepMs === null) return this.dispose()
    // one warm worker waits for the next run; the others' memory goes back at once
    for (const slot of this.slots.splice(1)) OcrPool.end(slot)
    this.timer = setTimeout(() => {
      this.dispose()
      this.onIdleEnd()
    }, this.keepMs)
  }
}
