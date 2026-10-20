// SPDX-License-Identifier: Apache-2.0
// The viewer's own lists in the style picker (docs/spec/editors.md, Style panel and
// picker): favourites (tuned ones included) and recently used, in this browser only.
// Every access is in try/catch: a private window or blocked site data only forgets them.
import type { StyleItems } from '../restyle/service'

export const FAVOURITES_KEY = 'gladoffice-style-favourites'
export const RECENT_KEY = 'gladoffice-style-recent'
/** the old "My styles" list, moved into the favourites on first read */
export const MINE_KEY = 'gladoffice-style-mine'
/** how many recently used styles are kept */
export const RECENT_LIMIT = 24

/** a favourite: a style, or a style with the items the viewer tuned */
export interface FavouriteStyle {
  /** the style id, with its tuned items when there are any (`id|item=option,…`) */
  key: string
  id: string
  items?: StyleItems
  /** a name the viewer gave it (old "My styles" entries) */
  name?: string
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>

function storage(): StorageLike | undefined {
  try {
    return globalThis.localStorage ?? undefined
  } catch {
    return undefined
  }
}

function readRaw(key: string, store: StorageLike | undefined): unknown[] {
  try {
    const raw = store?.getItem(key)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function write(key: string, value: unknown[], store: StorageLike | undefined): void {
  try {
    store?.setItem(key, JSON.stringify(value))
  } catch {
    // full or blocked: the list lives until the page closes
  }
}

const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0

/** the same key for the same items, in any order; no items is the style's own key */
export function favouriteKey(id: string, items?: StyleItems): string {
  const tuned = Object.entries(items ?? {})
    .filter(([, option]) => isId(option))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return tuned.length ? `${id}|${tuned.map(([k, v]) => `${k}=${v}`).join(',')}` : id
}

function favourite(id: string, items?: StyleItems, name?: string): FavouriteStyle {
  const key = favouriteKey(id, items)
  return key === id
    ? { key, id, ...(name ? { name } : {}) }
    : { key, id, items: items!, ...(name ? { name } : {}) }
}

/** a stored favourite: an id (the star), or `{ id, items?, name? }` */
function parseFavourite(value: unknown): FavouriteStyle | null {
  if (isId(value)) return favourite(value)
  const v = value as Partial<FavouriteStyle> | null
  if (!v || typeof v !== 'object' || !isId(v.id)) return null
  if (v.items !== undefined && (!v.items || typeof v.items !== 'object')) return null
  return favourite(v.id, v.items, typeof v.name === 'string' ? v.name : undefined)
}

/** as stored: a plain favourite is its id, as the star has always written it */
const stored = (f: FavouriteStyle) => (f.key === f.id && !f.name ? f.id : f)

/**
 * The viewer's lists, read once and written through (reactive where Svelte tracks them);
 * `store` replaces localStorage in tests.
 */
export class StyleLists {
  favourites = $state.raw<FavouriteStyle[]>([])
  recent = $state.raw<string[]>([])
  #store: StorageLike | undefined

  constructor(store: StorageLike | undefined = storage()) {
    this.#store = store
    const favourites = new Map<string, FavouriteStyle>()
    for (const value of readRaw(FAVOURITES_KEY, store)) {
      const f = parseFavourite(value)
      if (f && !favourites.has(f.key)) favourites.set(f.key, f)
    }
    // the old "My styles" become favourites, after the ones already there
    const mine = readRaw(MINE_KEY, store)
    for (const value of mine) {
      // `{ key, name, id, items }`
      const f =
        isId(value) || !(value as FavouriteStyle | null)?.items ? null : parseFavourite(value)
      if (f && !favourites.has(f.key)) favourites.set(f.key, f)
    }
    this.favourites = [...favourites.values()]
    if (mine.length) {
      this.#writeFavourites()
      try {
        store?.removeItem?.(MINE_KEY)
      } catch {
        // blocked: read again next time, and kept once
      }
    }
    this.recent = readRaw(RECENT_KEY, store).filter(isId)
  }

  #writeFavourites() {
    write(FAVOURITES_KEY, this.favourites.map(stored), this.#store)
  }

  /** whether the style (with these tuned items; none: the style itself) is a favourite */
  isFavourite(id: string, items?: StyleItems): boolean {
    const key = favouriteKey(id, items)
    return this.favourites.some((f) => f.key === key)
  }

  /** add or remove a favourite, newest first; true when it is one now */
  toggleFavourite(id: string, items?: StyleItems): boolean {
    const key = favouriteKey(id, items)
    if (this.isFavourite(id, items)) {
      this.removeFavourite(key)
      return false
    }
    this.favourites = [favourite(id, items), ...this.favourites]
    this.#writeFavourites()
    return true
  }

  removeFavourite(key: string): void {
    this.favourites = this.favourites.filter((f) => f.key !== key)
    this.#writeFavourites()
  }

  /** a style was chosen: first in the recent list, which keeps the last RECENT_LIMIT */
  used(id: string): void {
    this.recent = [id, ...this.recent.filter((x) => x !== id)].slice(0, RECENT_LIMIT)
    write(RECENT_KEY, this.recent, this.#store)
  }
}
