// SPDX-License-Identifier: Apache-2.0
import { isStaleChunkError } from '@gladoffice/platform/stale-chunk'
import { XlsxWorkerClient, type RunOptions } from '@gladoffice/xlsx-wasm'

/**
 * A task that needs only the archives it names, no open workbook, runs once more in a worker of
 * its own when its code cannot load: the engine worker keeps the failed `import()` as failed, and
 * replacing it would lose the workbooks open in it (docs/spec/shell.md, No editor before the first open).
 */
export const engineApart =
  (client: XlsxWorkerClient, workerFactory: () => Worker) =>
  <T>(task: string, args: unknown[], options?: RunOptions): Promise<T> =>
    client.run<T>(task, args, options).catch(async (error: unknown) => {
      if (!isStaleChunkError(error)) throw error
      const own = new XlsxWorkerClient({ workerFactory })
      try {
        return await own.run<T>(task, args, options)
      } finally {
        own.dispose()
      }
    })
