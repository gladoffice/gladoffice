// SPDX-License-Identifier: Apache-2.0
// Find and Replace, installed on a running workbook on its first use (find-loader.ts): Univer's
// find plugins and the app's bridges around them.
import '@univerjs/preset-sheets-find-replace/lib/index.css'
import { LifecycleService, LifecycleStages, type IRange } from '@univerjs/core'
import {
  FindReplaceController,
  IFindReplaceService,
  UniverFindReplacePlugin,
  UniverSheetsFindReplacePlugin,
} from '@univerjs/preset-sheets-find-replace'
import type { Dispatch, SetStateAction } from 'react'
import { installLazyFindBridge } from './lazy-find'
import { installReplaceAutoSearch } from './replace-autosearch'
import { revealCellBelowFreeze } from './univer-sync'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

export interface FindDeps {
  readonly lazyWorkbookRef: { current: LazyWorkbookState | null }
  readonly setMessage: (message: string) => void
  readonly setFindReplaceService: Dispatch<SetStateAction<IFindReplaceService | null>>
}

export interface FindFeature {
  readonly service: IFindReplaceService
  /** ends the find session and hides the panel */
  close(): void
  dispose(): void
}

/** Univer refuses a plugin registered twice: a retry after a failed install skips it. */
const registered = new WeakSet<UniverRuntime>()

export async function installFind(runtime: UniverRuntime, deps: FindDeps): Promise<FindFeature> {
  if (!registered.has(runtime)) {
    registered.add(runtime)
    runtime.univer.registerPlugin(UniverFindReplacePlugin)
    runtime.univer.registerPlugin(UniverSheetsFindReplacePlugin)
  }
  // Univer starts a sheet plugin registered on a running instance from a 4 ms timer
  // (PluginService._flushType); a timer set after it with the same delay runs after it
  await new Promise((resolve) => setTimeout(resolve, 4))
  const injector = runtime.univer.__getInjector()
  // the find controller and its commands exist from the Rendered stage, the sheet search from
  // Steady (after the first draw, steady.ts): a Ctrl+F before that waits here
  await injector.get(LifecycleService).onStage(LifecycleStages.Steady)
  const service = injector.get(IFindReplaceService)
  const revealFix = installFindRevealFix(runtime, service)
  // Ctrl+F covers every row of a streamed workbook, not just the loaded
  // window: the bridge pages the underlying file for out-of-window hits.
  const lazyFind = installLazyFindBridge({
    runtime,
    lazyWorkbookRef: deps.lazyWorkbookRef,
    setMessage: deps.setMessage,
  })
  // Replace mode searches as you type, like find mode, so Replace / Replace
  // All enable without a separate Find click.
  const autoSearch = installReplaceAutoSearch(service)
  // Ctrl+F / Ctrl+H open the app's Excel-style Find & Replace panel; the
  // stock Univer dialog still mounts (it carries the session lifecycle) but
  // a styles.css rule keeps it invisible. The panel's code loads when the
  // service first reveals it, and the panel stays mounted from then on.
  const revealed = service.state$.subscribe(() => {
    if (service.revealed) deps.setFindReplaceService(service)
  })
  return {
    service,
    close: () => injector.get(FindReplaceController).closePanel(),
    dispose() {
      revealFix()
      lazyFind.dispose()
      autoSearch.dispose()
      revealed.unsubscribe()
      deps.setFindReplaceService(null)
    },
  }
}

/** Find reveals share scrollToCell's broken freeze offset (r135). */
function installFindRevealFix(runtime: UniverRuntime, service: IFindReplaceService): () => void {
  // currentMatch$ re-emits on every research pass — streamed grid patches
  // re-run the search every throttle window, so an unchanged match would be
  // re-revealed forever and the viewport could never leave it.
  // Reveal only when the match moves; explicit find navigation clears the
  // memo so Enter on a wrapped-around single match still jumps back.
  let lastRevealed: string | null = null
  const NAV_OPERATIONS = new Set([
    'ui.operation.go-to-next-match',
    'ui.operation.go-to-previous-match',
    'ui.operation.open-find-dialog',
    'ui.operation.open-replace-dialog',
    'ui.operation.focus-selection',
  ])
  // Clear BEFORE the operation runs: the next/previous handler emits
  // currentMatch$ synchronously, so an after-execution listener would clear
  // the memo too late and a wrap-around Enter onto the same match would be
  // skipped.
  const navListener = runtime.univerAPI.onBeforeCommandExecute((command: { id: string }) => {
    if (NAV_OPERATIONS.has(command.id)) lastRevealed = null
  })
  const subscription = service.currentMatch$.subscribe((match) => {
    const typed = match as {
      unitId?: string
      range?: { subUnitId?: string; range?: IRange }
    } | null
    const range = typed?.range?.range
    if (!range) return
    const key = `${typed?.unitId}:${typed?.range?.subUnitId}:${range.startRow}:${range.startColumn}`
    if (key === lastRevealed) return
    lastRevealed = key
    // after the plugin's own (mis-offset) scroll settles
    window.setTimeout(() => {
      const sheet = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()
      if (!sheet) return
      void revealCellBelowFreeze(sheet, range.startRow, range.startColumn)
    }, 0)
  })
  return () => {
    navListener.dispose()
    subscription.unsubscribe()
  }
}
