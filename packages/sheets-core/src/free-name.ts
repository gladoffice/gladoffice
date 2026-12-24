// SPDX-License-Identifier: Apache-2.0
/** `Table1`, `Table2`, …: the first that `taken` does not have in any case, as Excel compares. */
export function freeName(prefix: string, taken: Iterable<string>): string {
  const names = new Set(Array.from(taken, (name) => name.toLowerCase()))
  let number = 1
  while (names.has(`${prefix}${number}`.toLowerCase())) number += 1
  return `${prefix}${number}`
}
