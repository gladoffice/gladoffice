// SPDX-License-Identifier: Apache-2.0
// A preference in this origin's localStorage, where blocked or missing storage (a worker, Node,
// a browser refusing site data) is no error: a read gives unset, and a write or removal the
// storage refuses lasts for this visit (docs/spec/quality.md, Code: Blocked storage). Kept
// small: it is in every first open (apps/web/config/shared-helpers.ts).

/**
 * This visit's writes the storage refused (value null: a removal), with what the storage held
 * then (undefined: unreadable). Once the storage holds something else (another tab, a settings
 * import, storage unblocked) that wins and the entry is dropped.
 */
const visit = new Map<string, [value: string | null, over: string | null | undefined]>()

// A blocked storage throws on the global's read; a missing one is undefined.
function stored(key: string): string | null | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage.getItem(key)
  } catch {
    return undefined
  }
}

/** A stored preference; blocked or missing storage reads as unset. */
export function readLocalPref(key: string): string | null {
  const now = stored(key)
  const kept = visit.get(key)
  if (kept && kept[1] === now) return kept[0]
  visit.delete(key)
  return now ?? null
}

function put(key: string, value: string | null) {
  try {
    if (typeof localStorage === 'undefined') throw new Error('no storage')
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
    visit.delete(key)
  } catch {
    visit.set(key, [value, stored(key)])
  }
}

/** Stores a preference; where the storage refuses it, it lasts for this visit. */
export function writeLocalPref(key: string, value: string): void {
  put(key, value)
}

/** Whether the storage took the last write of `key`: false for one that lasts for this visit only. */
export const localPrefKept = (key: string): boolean => !visit.has(key)

/** Removes a preference (back to its default); where the storage refuses, for this visit. */
export function removeLocalPref(key: string): void {
  put(key, null)
}

/** The preferences as a storage, for code that takes one (`getItem`, `setItem`, `removeItem`). */
export const localPrefs = {
  getItem: readLocalPref,
  setItem: writeLocalPref,
  removeItem: removeLocalPref,
}
