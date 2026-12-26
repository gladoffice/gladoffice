// SPDX-License-Identifier: Apache-2.0
import { takeName } from '@gladoffice/xlsx-gateway/glad/excel-limits'

/** `Table1`, `Table2`, …: the first that `taken` does not have in any case, as Excel compares. */
export function freeName(prefix: string, taken: Iterable<string>): string {
  const names = new Set(Array.from(taken, (name) => name.toLowerCase()))
  return takeName(prefix, names, 1)
}
