// SPDX-License-Identifier: Apache-2.0
// The viewer's own lists in the style picker (docs/spec/editors.md, Style picker):
// favourite and recently used style ids, in this browser only. Every access is in
// try/catch: a private window or blocked site data only forgets them.

export const FAVOURITES_KEY = 'gladoffice-style-favourites'
export const RECENT_KEY = 'gladoffice-style-recent'
/** how many recently used styles are kept */
export const RECENT_LIMIT = 24

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function storage(): StorageLike | undefined {
  try {
    return globalThis.localStorage ?? undefined
  } catch {
    return undefined
  }
}

const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0

/** a stored list of style ids, without repeats; anything else in it is skipped */
function read(key: string, store: StorageLike | undefined): string[] {
  try {
    const raw = store?.getItem(key)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? [...new Set(parsed.filter(isId))] : []
  } catch {
    return []
  }
}

function write(key: string, value: string[], store: StorageLike | undefined): void {
  try {
    store?.setItem(key, JSON.stringify(value))
  } catch {
    // full or blocked: the list lives until the page closes
  }
}

/**
 * The viewer's lists, read once and written through (reactive where Svelte tracks them);
 * `store` replaces localStorage in tests.
 */
export class StyleLists {
  favourites = $state.raw<string[]>([])
  recent = $state.raw<string[]>([])
  #store: StorageLike | undefined

  constructor(store: StorageLike | undefined = storage()) {
    this.#store = store
    this.favourites = read(FAVOURITES_KEY, store)
    this.recent = read(RECENT_KEY, store)
  }

  isFavourite(id: string): boolean {
    return this.favourites.includes(id)
  }

  /** add or remove a favourite, newest first; true when it is one now */
  toggleFavourite(id: string): boolean {
    const now = !this.isFavourite(id)
    this.favourites = now ? [id, ...this.favourites] : this.favourites.filter((f) => f !== id)
    write(FAVOURITES_KEY, this.favourites, this.#store)
    return now
  }

  /** a style was chosen: first in the recent list, which keeps the last RECENT_LIMIT */
  used(id: string): void {
    this.recent = [id, ...this.recent.filter((x) => x !== id)].slice(0, RECENT_LIMIT)
    write(RECENT_KEY, this.recent, this.#store)
  }
}
