// SPDX-License-Identifier: Apache-2.0
// Conditional formats are settled before an agent's PDF is laid out (conversions.md, Conditional
// formats are settled too).
import {
  ConditionalFormattingRuleModel,
  ConditionalFormattingViewModel,
} from '@univerjs/preset-sheets-conditional-formatting'
import { filter, firstValueFrom, merge, type Observable, race, take, timer } from 'rxjs'

import type { UniverRuntime } from './univer-state'

/** Univer's per-rule calculate units, private in its types. */
interface CfViewModelInternals {
  getCellCfs(unitId: string, subUnitId: string, row: number, col: number): unknown
  _calculateUnitManagers?: Map<
    string,
    Map<string, Map<string, { preComputingStatus$?: Observable<string> }>>
  >
}

/// The longest wait for the rules' formulas, then the PDF prints without their formats.
const CF_SETTLE_MS = 5_000
/// Univer's `markRuleDirty` collects a rule's invalidations (every cell value change under it,
/// the recalculation's results too) for 100 ms (`bufferTime(100)`), with no sign that a batch
/// is waiting; a timer started after them, and due later, fires after the batch is applied.
const DIRTY_BUFFER_MS = 120

/** The status now: Univer's status is a BehaviorSubject, which answers on subscribe. */
function current(status: Observable<string>): string | undefined {
  let value: string | undefined
  status.subscribe((state) => (value = state)).unsubscribe()
  return value
}

/**
 * A rule whose condition the formula engine computes (a calculate unit in Univer's
 * `preComputing` state) formats no cell until the result arrives, and its calculate unit asks
 * for that result at a cell's first read. The grid's drawing made that read long before an
 * export; an editor behind (the CLI's page) draws nothing, so the print layout read first and
 * printed the cell unformatted. The recalculation's results reset the units 100 ms later, which
 * asks the engine again, so this first lets those resets happen, then reads each rule's first
 * cell until none is computing. A unit leaves `preComputing` also when Univer resets it without
 * a result, so each change is followed by another read.
 */
export async function settleConditionalFormats(
  runtime: UniverRuntime,
  unitId: string,
  sheetId: string,
): Promise<void> {
  const injector = runtime.univer.__getInjector()
  // a runtime without the conditional formatting plugin (tests) has nothing to settle
  if (!injector.has(ConditionalFormattingRuleModel)) return
  const rules = injector.get(ConditionalFormattingRuleModel).getSubunitRules(unitId, sheetId)
  if (!rules?.length) return
  const viewModel = injector.get(ConditionalFormattingViewModel) as unknown as CfViewModelInternals
  const deadline = Date.now() + CF_SETTLE_MS
  await new Promise((resolve) => setTimeout(resolve, DIRTY_BUFFER_MS))
  for (;;) {
    const computing: Observable<string>[] = []
    for (const rule of rules) {
      const first = rule.ranges[0]
      if (!first) continue
      viewModel.getCellCfs(unitId, sheetId, first.startRow, first.startColumn)
      const status = viewModel._calculateUnitManagers
        ?.get(unitId)
        ?.get(sheetId)
        ?.get(rule.cfId)?.preComputingStatus$
      if (status && current(status) === 'preComputing') computing.push(status)
    }
    const left = deadline - Date.now()
    if (!computing.length || left <= 0) return
    // race unsubscribes from the statuses when the time is up
    await firstValueFrom(
      race(
        merge(...computing).pipe(
          filter((state) => state !== 'preComputing'),
          take(1),
        ),
        timer(left),
      ),
    )
  }
}
