// SPDX-License-Identifier: Apache-2.0
/** Load and check data/items/<item>.json (docs/spec/stylepick.md section 4.1). */
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ITEMS, type Item, type ItemOption } from '../../src/items/types'
import { readJson } from './data'
import type { Issue } from './validate-design'

export type ValueCheck = (values: unknown, err: (message: string) => void) => void

/** The options of one item, or null before its file exists. */
export function loadItem<V>(item: Item, root: string): ItemOption<V>[] | null {
  const rel = `data/items/${item}.json`
  return existsSync(join(root, rel)) ? readJson<ItemOption<V>[]>(rel, root) : null
}

export function checkItems(
  root: string,
  axes: string[],
  categories: Set<string>,
  langs: readonly string[],
  checks: Partial<Record<Item, ValueCheck>>,
): Issue[] {
  const issues: Issue[] = []
  for (const item of ITEMS) {
    const options = loadItem(item, root)
    if (!options) continue
    const where = `data/items/${item}.json`
    const err = (message: string) => issues.push({ level: 'error', where, message })
    const seen = new Set<string>()
    for (const o of options) {
      if (seen.has(o.id)) {
        err(`${item}: duplicate id ${o.id}`)
        continue
      }
      seen.add(o.id)
      const at = (message: string) => err(`${item} ${o.id}: ${message}`)
      for (const l of langs) if (!o.name?.[l]?.trim()) at(`no ${l} name`)
      for (const [axis, v] of Object.entries(o.suits?.temperament ?? {})) {
        if (!axes.includes(axis)) at(`unknown axis ${axis}`)
        else if (typeof v !== 'number' || v < -2 || v > 2) at(`temperament ${axis} out of −2…2`)
      }
      for (const c of [...(o.suits?.categories ?? []), ...(o.suits?.avoid ?? [])])
        if (!categories.has(c)) at(`unknown category ${c}`)
      checks[item]?.(o.values, at)
    }
  }
  return issues
}

/** Write an item file, keeping names in other languages the existing file already has. */
export function writeItem<V>(item: Item, options: ItemOption<V>[], root: string): void {
  const old = new Map((loadItem<V>(item, root) ?? []).map((o) => [o.id, o.name]))
  const merged = options.map((o) => ({ ...o, name: { ...old.get(o.id), ...o.name } }))
  writeFileSync(join(root, `data/items/${item}.json`), JSON.stringify(merged, null, 1) + '\n')
}
