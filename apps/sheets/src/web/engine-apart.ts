// SPDX-License-Identifier: Apache-2.0
import { isStaleChunkError } from '@gladoffice/platform/stale-chunk'
import { XlsxWorkerClient, type RunOptions } from '@gladoffice/xlsx-wasm'
import type { FormulaValueRules } from './engine-tasks'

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

/** A saved package without its formula values, taken out in the worker that holds it
 * (docs/spec/editors/spreadsheet.md, Off the page). */
export async function formulaValuesRemoved(
  { client, run }: { client: XlsxWorkerClient; run: ReturnType<typeof engineApart> },
  bytes: Uint8Array,
  { original, ...rules }: FormulaValueRules & { original?: Uint8Array },
  onProgress?: () => void,
): Promise<Uint8Array> {
  const stripped = await run<Uint8Array | null>(
    'withoutFormulaValues',
    [client.hold(bytes), original ? client.hold(original) : null, rules],
    { keep: true, ...(onProgress ? { onProgress } : {}) },
  )
  return stripped ?? bytes
}
