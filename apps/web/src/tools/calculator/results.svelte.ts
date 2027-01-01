// SPDX-License-Identifier: Apache-2.0
import type { Exact } from '@gladoffice/tools-core/calc'

interface Result {
  id: number
  expression: string
  value: Exact
}

const KEPT = 20
let count = 0
let list = $state.raw<Result[]>([])

/** The last results, newest first: kept while the page is open, never stored. */
export const results = {
  get list() {
    return list
  },
  add(expression: string, value: Exact) {
    list = [{ id: ++count, expression, value }, ...list].slice(0, KEPT)
  },
  clear() {
    list = []
  },
}
