// SPDX-License-Identifier: Apache-2.0
/** Load and check data/items/<item>.json (docs/spec/stylepick.md section 4.1). */
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ITEMS, type Item, type ItemOption } from '../../src/items/types'
import { readJson } from './data'
import type { Issue } from './validate-design'

export type ValueCheck = (values: unknown, err: (message: string) => void) => void

/**
 * Every style has its own palette in style-colours.json, and every default and alternative in
 * defaults.json names an option that exists (colour: the library or a style palette).
 */
export function checkDefaults(root: string, styleIds: string[], checkColour: ValueCheck): Issue[] {
  const issues: Issue[] = []
  const own = existsSync(join(root, 'data/items/style-colours.json'))
    ? readJson<ItemOption<unknown>[]>('data/items/style-colours.json', root)
    : []
  const ownIds = new Set(own.map((o) => o.id))
  for (const id of styleIds)
    if (!ownIds.has(`from-style:${id}`))
      issues.push({
        level: 'error',
        where: 'data/items/style-colours.json',
        message: `no palette for ${id}`,
      })
  for (const o of own)
    checkColour(o.values, (message) =>
      issues.push({
        level: 'error',
        where: 'data/items/style-colours.json',
        message: `${o.id}: ${message}`,
      }),
    )
  if (!existsSync(join(root, 'data/defaults.json'))) return issues
  const defaults = readJson<Record<string, Partial<Record<Item, string[]>>>>(
    'data/defaults.json',
    root,
  )
  for (const item of ITEMS) {
    const ids = new Set((loadItem(item, root) ?? []).map((o) => o.id))
    if (item === 'colour') for (const id of ownIds) ids.add(id)
    for (const [style, d] of Object.entries(defaults))
      for (const id of d[item] ?? [])
        if (!ids.has(id))
          issues.push({
            level: 'error',
            where: 'data/defaults.json',
            message: `${style} ${item}: unknown option ${id}`,
          })
  }
  return issues
}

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

/** Write an item file, keeping the existing translations of names whose English is unchanged. */
export function writeItem<V>(item: Item, options: ItemOption<V>[], root: string): void {
  const old = new Map((loadItem<V>(item, root) ?? []).map((o) => [o.id, o.name]))
  // translations follow the English name: a renamed option needs new ones
  const kept = (o: ItemOption<V>) => (old.get(o.id)?.en === o.name.en ? old.get(o.id) : {})
  const merged = options.map((o) => ({ ...o, name: { ...kept(o), ...o.name } }))
  writeFileSync(join(root, `data/items/${item}.json`), JSON.stringify(merged, null, 1) + '\n')
}
