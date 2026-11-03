// SPDX-License-Identifier: Apache-2.0
// The viewer's favourite styles, one list for the app's style picker and the style site, which
// share an origin in production (docs/spec/editors.md, Favourites shared with the style site;
// docs/spec/styles-site.md, Favourites): a JSON array of style ids, newest first, in
// localStorage. Every access is in try/catch: a private window or blocked site data only
// forgets them.

export const STYLE_FAVOURITES_KEY = 'gladoffice-style-favourites'
/** the same-page event a write sends, so every control on the page follows at once */
const CHANGED = 'gladoffice-style-favourites'

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

/** this page's localStorage, or none when it is blocked */
function local(): StorageLike | undefined {
  try {
    return globalThis.localStorage ?? undefined
  } catch {
    return undefined
  }
}

const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0

/** the stored favourites; a broken entry or a blocked storage reads as none */
export function readStyleFavourites(store: StorageLike | undefined = local()): string[] {
  try {
    const raw = store?.getItem(STYLE_FAVOURITES_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? [...new Set(parsed.filter(isId))] : []
  } catch {
    return []
  }
}

/** the list with `id` added first, or taken out when it is in it */
export const toggledFavourites = (list: readonly string[], id: string): string[] =>
  list.includes(id) ? list.filter((f) => f !== id) : [id, ...list]

/** store the list and tell this page's listeners (other tabs hear the storage event) */
export function writeStyleFavourites(
  ids: readonly string[],
  {
    store = local(),
    target = globalThis as unknown as EventTarget | undefined,
  }: { store?: StorageLike | undefined; target?: EventTarget | undefined } = {},
): void {
  try {
    store?.setItem(STYLE_FAVOURITES_KEY, JSON.stringify(ids))
  } catch {
    // full or blocked: the list lives until the page closes
  }
  target?.dispatchEvent?.(Object.assign(new Event(CHANGED), { ids: [...ids] }))
}

/**
 * Call `listener` with the list whenever it changes: on this page (a write) or in another
 * tab or window of the origin (the storage event). Returns the function that stops it.
 */
export function onStyleFavourites(
  listener: (ids: string[]) => void,
  {
    target = globalThis as unknown as EventTarget | undefined,
    store = local(),
  }: { target?: EventTarget | undefined; store?: StorageLike | undefined } = {},
): () => void {
  if (!target?.addEventListener) return () => {}
  const own = (event: Event) => listener([...((event as Event & { ids?: string[] }).ids ?? [])])
  const other = (event: Event) => {
    const key = (event as StorageEvent).key
    if (key === STYLE_FAVOURITES_KEY || key === null) listener(readStyleFavourites(store))
  }
  target.addEventListener(CHANGED, own)
  target.addEventListener('storage', other)
  return () => {
    target.removeEventListener(CHANGED, own)
    target.removeEventListener('storage', other)
  }
}
