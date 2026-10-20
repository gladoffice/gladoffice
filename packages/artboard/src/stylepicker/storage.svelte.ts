// SPDX-License-Identifier: Apache-2.0
// The viewer's own lists in the style picker (docs/spec/editors.md, Style panel and
// picker): favourites, recently used and "my styles", in this browser only. Every access
// is in try/catch: a private window or blocked site data only forgets them.
import type { StyleItems } from '../restyle/service'

export const FAVOURITES_KEY = 'gladoffice-style-favourites'
export const RECENT_KEY = 'gladoffice-style-recent'
export const MINE_KEY = 'gladoffice-style-mine'
/** how many recently used styles are kept */
export const RECENT_LIMIT = 24

/** a style the viewer saved: a style and the items they tuned */
export interface SavedStyle {
  key: string
  name: string
  id: string
  items: StyleItems
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function storage(): StorageLike | undefined {
  try {
    return globalThis.localStorage ?? undefined
  } catch {
    return undefined
  }
}

function read<T>(key: string, valid: (value: unknown) => value is T, store = storage()): T[] {
  try {
    const raw = store?.getItem(key)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(valid) : []
  } catch {
    return []
  }
}

function write(key: string, value: unknown[], store = storage()): void {
  try {
    store?.setItem(key, JSON.stringify(value))
  } catch {
    // full or blocked: the list lives until the page closes
  }
}

const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0
const isSaved = (value: unknown): value is SavedStyle => {
  const v = value as SavedStyle
  return (
    !!v &&
    typeof v === 'object' &&
    isId(v.key) &&
    isId(v.id) &&
    typeof v.name === 'string' &&
    !!v.items &&
    typeof v.items === 'object'
  )
}

/**
 * The three lists, read once and written through (reactive where Svelte tracks them);
 * `store` replaces localStorage in tests.
 */
export class StyleLists {
  favourites = $state.raw<string[]>([])
  recent = $state.raw<string[]>([])
  mine = $state.raw<SavedStyle[]>([])
  #store: StorageLike | undefined

  constructor(store: StorageLike | undefined = storage()) {
    this.#store = store
    this.favourites = read(FAVOURITES_KEY, isId, store)
    this.recent = read(RECENT_KEY, isId, store)
    this.mine = read(MINE_KEY, isSaved, store)
  }

  isFavourite(id: string): boolean {
    return this.favourites.includes(id)
  }

  /** add or remove a favourite; true when it is one now */
  toggleFavourite(id: string): boolean {
    const on = !this.isFavourite(id)
    this.favourites = on ? [id, ...this.favourites] : this.favourites.filter((x) => x !== id)
    write(FAVOURITES_KEY, this.favourites, this.#store)
    return on
  }

  /** a style was chosen: first in the recent list, which keeps the last RECENT_LIMIT */
  used(id: string): void {
    this.recent = [id, ...this.recent.filter((x) => x !== id)].slice(0, RECENT_LIMIT)
    write(RECENT_KEY, this.recent, this.#store)
  }

  save(style: Omit<SavedStyle, 'key'>): SavedStyle {
    const saved = { key: `mine-${Date.now().toString(36)}-${this.mine.length}`, ...style }
    this.mine = [saved, ...this.mine]
    write(MINE_KEY, this.mine, this.#store)
    return saved
  }

  remove(key: string): void {
    this.mine = this.mine.filter((s) => s.key !== key)
    write(MINE_KEY, this.mine, this.#store)
  }
}
