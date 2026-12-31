// SPDX-License-Identifier: Apache-2.0
// The person's own named presets in this browser, newest first: My brushes and My looks
// (docs/spec/image-editor.md, Brush options UI › Brush settings, Looks › My looks).
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'

/** a full list takes no new one; an undone delete still comes back beside those another tab saved */
export const MAX_OWN = 50
const VERSION = 1

export interface OwnPreset {
  id: string
  name: string
}

/**
 * The list kept under `key` as `{version, [field]: […]}`. `clean` reads one entry's own values
 * (null: left out): stored data is never trusted.
 */
export function ownPresets<V extends object>(
  key: string,
  field: string,
  clean: (raw: Record<string, unknown>) => V | null,
) {
  type Item = OwnPreset & V
  /** as stored; a damaged store reads as none */
  const all = (): Item[] => {
    try {
      const raw = JSON.parse(readLocalPref(key) ?? 'null') as Record<string, unknown> | null
      const list = raw?.version === VERSION ? raw[field] : null
      if (!Array.isArray(list)) return []
      return list.flatMap((item: Record<string, unknown> | null): Item[] => {
        if (typeof item?.id !== 'string' || typeof item.name !== 'string') return []
        const values = item.name.trim() ? clean(item) : null
        return values ? [{ id: item.id, name: item.name.slice(0, 64), ...values }] : []
      })
    } catch {
      return []
    }
  }
  const store = (list: readonly Item[]) =>
    writeLocalPref(key, JSON.stringify({ version: VERSION, [field]: list }))
  return {
    all,
    /** null when the list is full or the name empty */
    add(name: string, values: V): Item | null {
      const list = all()
      if (list.length >= MAX_OWN || !name.trim()) return null
      const id = `mine-${Date.now().toString(36)}-${list.length}`
      const item: Item = { id, name: name.trim().slice(0, 64), ...values }
      store([item, ...list])
      return item
    },
    rename(id: string, name: string): void {
      if (name.trim())
        store(all().map((p) => (p.id === id ? { ...p, name: name.trim().slice(0, 64) } : p)))
    },
    /** its place, for `restore` */
    remove(id: string): number {
      const list = all()
      const at = list.findIndex((p) => p.id === id)
      if (at >= 0) store(list.filter((p) => p.id !== id))
      return at
    },
    restore(item: Item, at: number): void {
      const list = all().filter((p) => p.id !== item.id)
      list.splice(Math.max(0, Math.min(at, list.length)), 0, item)
      store(list)
    },
  }
}
