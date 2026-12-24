// SPDX-License-Identifier: Apache-2.0
// The grid's Sort orders cells as the assistant and the CLI do; Univer's own compares code units.
import { CellValueType } from '@univerjs/core'
import { SheetsSortService } from '@univerjs/preset-sheets-sort'
import { compareScalars } from '@gladoffice/xlsx-gateway/domain/sort-range'
import type { UniverRuntime } from './univer-state'

type Compared = Parameters<Parameters<SheetsSortService['registerCompareFn']>[0]>[1]

const scalar = (cell: Compared) =>
  cell?.t === CellValueType.BOOLEAN ? !!cell.v : (cell?.v ?? cell?.p?.body?.dataStream ?? null)

/** After Univer's sort plugin has started: the comparator registered last is asked first. */
export function installSortOrder(runtime: UniverRuntime): void {
  runtime.univer
    .__getInjector()
    .get(SheetsSortService)
    .registerCompareFn((type, a, b) => {
      const [left, right] = [scalar(a), scalar(b)]
      const order = compareScalars(left, right)
      // blanks stay last either way
      return type === 'desc' && left !== null && right !== null ? -order : order
    })
}
