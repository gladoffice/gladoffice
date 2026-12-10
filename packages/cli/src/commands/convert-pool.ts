// SPDX-License-Identifier: Apache-2.0
// The CLI's batch convert in worker threads (docs/spec/native-compute.md, Multi-core batch):
// each worker loads the convert module once and converts one file at a time with its own
// engines (no engine instance is shared between files that run at once).
import { availableParallelism, totalmem } from 'node:os'
import { Worker, type MessagePort } from 'node:worker_threads'
import { batchLimit, mapLimited } from '@gladoffice/platform/map-limited'
import type { ParsedArgs } from '../args'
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
  | { done: Awaited<ReturnType<ConvertFile>> }
  | {
      error: {
        message: string
        reason: ErrorReason
        suggestion?: string
        detail?: Record<string, unknown>
      }
    }
)

/** what a worker is started with */
export interface PoolData {
  gladofficeConvert: true
  cwd: string
  env: NodeJS.ProcessEnv
  mcp?: boolean
}

/** how many files at once: the platform's batch limit with Node's cores and memory */
export const poolSize = (): number => batchLimit(availableParallelism(), totalmem() / 2 ** 30)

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
  return {
    run: (jobs, each) => mapLimited(jobs, size, each),
    convert: (file, to, out, args) =>
      new Promise((resolve, reject) => {
        const worker = take()
        const id = next++
        const end = (keep: boolean) => {
          worker.off('message', hear)
          worker.off('error', fail)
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
          if ('done' in reply) return resolve(reply.done)
          const { message, reason, suggestion, detail } = reply.error
          reject(
            new CliError(EXIT.conversion, message, detail, {
              reason,
              ...(suggestion ? { suggestion } : {}),
            }),
          )
        }
        // a worker that crashed (out of memory) fails its own file; the others go on
        const fail = (error: Error) => {
          end(false)
          reject(error)
        }
        worker.on('message', hear)
        worker.on('error', fail)
        worker.postMessage({ id, file, to: to, out: out!, args } satisfies Request)
      }),
    close: async () => {
      await Promise.all([...all].map((worker) => worker.terminate()))
    },
  }
}

/** a worker's side: converts each file it is sent and answers with the result or the error */
export function serveConversions(port: MessagePort, data: PoolData, convert: ConvertFile): void {
  port.on('message', async ({ id, file, to, out, args }: Request) => {
    const ctx: CommandContext = {
      cwd: data.cwd,
      env: data.env,
      ...(data.mcp ? { mcp: true } : {}),
      log: (log) => port.postMessage({ id, log } satisfies Reply),
      warn: (warning) => port.postMessage({ id, warning } satisfies Reply),
    }
    try {
      port.postMessage({ id, done: await convert(file, to, out, args, ctx) } satisfies Reply)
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
      } satisfies Reply)
    }
  })
}
