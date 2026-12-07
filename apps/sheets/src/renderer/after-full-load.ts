// SPDX-License-Identifier: Apache-2.0
import type { LazyWorkbookState } from './univer-state'

/**
 * Runs an export once the workbook's full load ends (docs/spec/editors/spreadsheet.md,
 * Formats and output): while one runs, `waiting` shows and the export follows it. Without a
 * full load running it runs at once and refuses with its own message, which nothing
 * replaces. A workbook replaced meanwhile drops the export.
 */
export function afterFullLoad(
  ctx: {
    lazyWorkbookRef: { current: LazyWorkbookState | null }
    setMessage(message: string): void
  },
  waiting: string,
  run: () => Promise<unknown>,
): Promise<unknown> {
  const state = ctx.lazyWorkbookRef.current
  if (!state || state.flags.preloadComplete || !state.flags.preloadRunning) return run()
  ctx.setMessage(waiting)
  return (async () => {
    while (state.flags.preloadRunning && !state.flags.preloadComplete) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      if (ctx.lazyWorkbookRef.current !== state) return
    }
    await run()
  })()
}
