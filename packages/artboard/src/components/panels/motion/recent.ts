// SPDX-License-Identifier: Apache-2.0
// Recently used effects and transitions (docs/spec/editors.md, Animate panel): the last
// eight picked anywhere, in this browser; ignored where storage is blocked.

const KEY = 'gladoffice-motion-recent'
const MAX = 8

export type RecentList = 'effects' | 'transitions' | 'camera'

function read(): Partial<Record<RecentList, string[]>> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown
    return raw && typeof raw === 'object' ? (raw as Partial<Record<RecentList, string[]>>) : {}
  } catch {
    return {}
  }
}

/** the ids most recently picked first */
export function recent(list: RecentList): string[] {
  const ids = read()[list]
  return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string').slice(0, MAX) : []
}

/** record a pick */
export function remember(list: RecentList, id: string): void {
  try {
    const all = read()
    all[list] = [id, ...recent(list).filter((x) => x !== id)].slice(0, MAX)
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // storage blocked: nothing is remembered
  }
}
