// SPDX-License-Identifier: Apache-2.0
/**
 * A style's never list as `data/never.json` holds it (docs/spec/stylepick.md 4.5), without
 * artboard: the prompt bundle reads it (8.2, Data subpaths). `StyleNever` is artboard's type
 * spelled out; `tests/data-closure.test.ts` keeps the two equal.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Item, NeverFlag, NeverHue } from '../../src/items/types'
import { readJson } from './data'

/** What a style never uses: option ids per item, hue families, flags, the largest corner. */
export type StyleNever = Partial<Record<Item, string[]>> & {
  hues?: NeverHue[]
  flags?: NeverFlag[]
  /** corner radius, a fraction of the shorter side */
  maxRadius?: number
}

/** style id → its never list; a style without one is allowed everything */
export function readNever(root: string): Record<string, StyleNever> {
  const rel = 'data/never.json'
  return existsSync(join(root, rel))
    ? readJson<{ never: Record<string, StyleNever> }>(rel, root).never
    : {}
}
