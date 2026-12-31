// SPDX-License-Identifier: Apache-2.0
// The CLI's batch convert in worker threads (docs/spec/native-compute.md, Multi-core batch):
// each worker loads the convert module once and converts one file at a time with its own
// engines (no engine instance is shared between files that run at once).
import { statSync } from 'node:fs'
import { availableParallelism, freemem } from 'node:os'
import { extname } from 'node:path'
import { isMainThread, Worker, type MessagePort } from 'node:worker_threads'
import { BATCH_BYTES, batchLimit, mapLimited } from '@gladoffice/platform/map-limited'
import type { ParsedArgs } from '../args'
import { noteWritten, withWrites } from '../fs'
import { withOpenScope } from '../open-files'
import type { CommandContext } from '../registry'
import { CliError, EXIT, newerFormatError, type ErrorReason, type Warning } from '../result'
import type { BatchRunner, ConvertFile } from './convert-batch'

interface Request {
  id: number
  file: string
  to: string
  out: string
  args: ParsedArgs
}

type Reply = { id: number } & (
  | { log: string }
  | { warning: Warning }
  | { done: Awaited<ReturnType<ConvertFile>>; written: string[] }
  | {
      error: {
        message: string
        reason: ErrorReason
        suggestion?: string
        detail?: Record<string, unknown>
      }
      written: string[]
    }
)

/** what a worker is started with */
export interface PoolData {
  gladofficeConvert: true
  cwd: string
  env: NodeJS.ProcessEnv
  mcp?: boolean
}

/** how many files at once: the platform's batch limit with Node's cores and free memory */
export const poolSize = (): number => batchLimit(availableParallelism(), freemem() / 2 ** 30)

/**
 * how many OCR workers read a PDF's pages, where the same limit allows more than the OCR's own
 * two; else its own rule stays: macOS counts no cached memory as free, so the limit is mostly one
 * there, and a batch's files share the machine
 */
export const ocrWorkers = (alone = isMainThread): number | undefined => {
  const size = alone ? poolSize() : 0
  return size > 2 ? size : undefined
}

// An estimate by the formats: these conversions start a headless Chrome, Chromium or Edge for
// each file (Word and Excel to PDF, a Word document's pages in a zip, the browser's picture
// codecs, renders and videos)
const BROWSER_TARGETS = new Set(['pdf', 'zip', 'jpg', 'jpeg', 'webp', 'avif', 'mp4', 'webm'])
const BROWSER_SOURCES = new Set(['jpg', 'jpeg', 'webp', 'avif', 'bmp', 'glad', 'svg'])

/**
 * a file's weight in the batch's bytes in flight: its size, and at least half the budget when
 * it starts a browser, so at most two browsers run at once
 */
export function jobWeight(file: string, to: string): number {
  const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0
  const from = extname(file).slice(1).toLowerCase()
  return BROWSER_TARGETS.has(to) || BROWSER_SOURCES.has(from)
    ? Math.max(size, BATCH_BYTES / 2)
    : size
}

/** a runner that converts up to `size` files at once, each in a worker started from `entry` */
export function workerRunner(entry: URL, ctx: CommandContext, size = poolSize()): BatchRunner {
  const idle: Worker[] = []
  const all = new Set<Worker>()
  let next = 0
  const data: PoolData = {
    gladofficeConvert: true,
    cwd: ctx.cwd,
    env: ctx.env,
    ...(ctx.mcp ? { mcp: true } : {}),
  }
  const take = (): Worker => {
    const kept = idle.pop()
    if (kept) return kept
    const worker = new Worker(entry, { workerData: data })
    all.add(worker)
    return worker
  }
  const ask = (request: Omit<Request, 'id'>) =>
    new Promise<Exclude<Reply, { log: string } | { warning: Warning }>>((resolve, reject) => {
      const worker = take()
      const id = next++
      const end = (keep: boolean) => {
        worker.off('message', hear)
        worker.off('error', fail)
        worker.off('exit', exited)
        if (keep) idle.push(worker)
        else {
          all.delete(worker)
          void worker.terminate()
        }
      }
      const hear = (reply: Reply) => {
        if (reply.id !== id) return
        if ('log' in reply) return ctx.log(reply.log)
        if ('warning' in reply) return ctx.warn(reply.warning)
        end(true)
        resolve(reply)
      }
      // a worker that crashed (out of memory) or ended fails its own file; the others go on
      const fail = (error: Error) => {
        end(false)
        reject(new CliError(EXIT.conversion, error.message))
      }
      const exited = (code: number) => fail(new Error(`the conversion's worker ended (${code})`))
      worker.on('message', hear)
      worker.on('error', fail)
      worker.on('exit', exited)
      worker.postMessage({ id, ...request } satisfies Request)
    })
  return {
    run: (jobs, each, weigh) => mapLimited(jobs, size, each, { weigh }),
    convert: async (file, to, out, args) => {
      const reply = await ask({ file, to, out: out!, args })
      // the worker's files are this command's: an HTTP client gets a link to each
      noteWritten(reply.written)
      if ('done' in reply) return reply.done
      const { message, reason, suggestion, detail } = reply.error
      throw new CliError(EXIT.conversion, message, detail, {
        reason,
        ...(suggestion ? { suggestion } : {}),
      })
    },
    close: async () => {
      await Promise.all([...all].map((worker) => worker.terminate()))
    },
  }
}

/** a worker's side: converts each file it is sent and answers with the result or the error */
export function serveConversions(port: MessagePort, data: PoolData, convert: ConvertFile): void {
  // the pool is one command's: a silent tab is waited for once, not for every file
  const silentTabs = new Set<string>()
  port.on('message', async ({ id, file, to, out, args }: Request) => {
    const ctx: CommandContext = {
      cwd: data.cwd,
      env: data.env,
      ...(data.mcp ? { mcp: true } : {}),
      log: (log) => port.postMessage({ id, log } satisfies Reply),
      warn: (warning) => port.postMessage({ id, warning } satisfies Reply),
    }
    // one command's writes, as on the main thread (cli.ts): a missing output is created only
    // while it is still missing, so two files that run at once never overwrite each other
    const written = new Set<string>()
    try {
      const done = await withWrites(
        () => withOpenScope(ctx, () => convert(file, to, out, args, ctx), silentTabs),
        written,
      )
      port.postMessage({ id, done, written: [...written] } satisfies Reply)
    } catch (error) {
      const failure =
        error instanceof CliError
          ? error
          : (newerFormatError(error) ??
            new CliError(EXIT.conversion, error instanceof Error ? error.message : String(error)))
      port.postMessage({
        id,
        error: {
          message: failure.message,
          reason: failure.reason,
          ...(failure.suggestion ? { suggestion: failure.suggestion } : {}),
          ...(failure.detail ? { detail: failure.detail } : {}),
        },
        written: [...written],
      } satisfies Reply)
    }
  })
}
