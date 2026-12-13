// SPDX-License-Identifier: Apache-2.0
// Conditional formats are settled before an agent's PDF is laid out (conversions.md, Formula
// results are settled).
import {
  ConditionalFormattingRuleModel,
  ConditionalFormattingViewModel,
} from '@univerjs/preset-sheets-conditional-formatting'
import { filter, firstValueFrom, type Observable } from 'rxjs'

import type { UniverRuntime } from './univer-state'

/** Univer's per-rule calculate units, private in its types. */
interface CfViewModelInternals {
  getCellCfs(unitId: string, subUnitId: string, row: number, col: number): unknown
  _calculateUnitManagers?: Map<
    string,
    Map<string, Map<string, { preComputingStatus$?: Observable<string> }>>
  >
}

/// The longest wait for a rule's formula, then the PDF prints without its format.
const CF_SETTLE_MS = 5_000

/**
 * A rule whose condition the formula engine computes (Univer's `preComputing` state) formats
 * no cell until the result arrives, and the computing starts at a cell's first read. The grid's
 * drawing made that read long before an export; an editor behind (the CLI's page) draws
 * nothing, so the print layout was the first to read and printed the cell unformatted. Reads
 * each rule's first cell and waits until no rule is still computing.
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
  const computing: Promise<unknown>[] = []
  for (const rule of rules) {
    const first = rule.ranges[0]
    if (!first) continue
    viewModel.getCellCfs(unitId, sheetId, first.startRow, first.startColumn)
    const status = viewModel._calculateUnitManagers
      ?.get(unitId)
      ?.get(sheetId)
      ?.get(rule.cfId)?.preComputingStatus$
    if (status)
      computing.push(
        // a rule removed meanwhile completes its status without a value
        firstValueFrom(status.pipe(filter((state) => state !== 'preComputing'))).catch(() => {}),
      )
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    Promise.all(computing),
    new Promise((resolve) => (timer = setTimeout(resolve, CF_SETTLE_MS))),
  ])
  clearTimeout(timer)
}
