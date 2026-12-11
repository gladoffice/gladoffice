// SPDX-License-Identifier: Apache-2.0
// A preference in this origin's localStorage, where blocked or missing storage (a worker, Node,
// a browser refusing site data) is no error: a read gives unset, and a write or removal the
// storage refuses lasts for this visit (docs/spec/quality.md, Code: Blocked storage).

/**
 * This visit's writes the storage refused (value null: a removal), with what the storage held
 * then (undefined: unreadable). Once the storage holds something else (another tab, a settings
 * import, storage unblocked) that wins and the entry is dropped.
 */
const visit = new Map<string, { value: string | null; over: string | null | undefined }>()

/** This origin's localStorage; throws where it is blocked (the property itself throws) or missing. */
function storage(): Storage {
  const local = ('localStorage' in globalThis && globalThis.localStorage) || undefined
  if (!local) throw new Error('no localStorage')
  return local
}

function stored(key: string): string | null | undefined {
  try {
    return storage().getItem(key)
  } catch {
    return undefined
  }
}

/** A stored preference; blocked or missing storage reads as unset. */
export function readLocalPref(key: string): string | null {
  const now = stored(key)
  const kept = visit.get(key)
  if (kept && kept.over === now) return kept.value
  visit.delete(key)
  return now ?? null
}

/** Stores a preference; where the storage refuses it, it lasts for this visit. */
export function writeLocalPref(key: string, value: string): void {
  try {
    storage().setItem(key, value)
    visit.delete(key)
  } catch {
    visit.set(key, { value, over: stored(key) })
  }
}

/** Removes a preference (back to its default); where the storage refuses, for this visit. */
export function removeLocalPref(key: string): void {
  try {
    storage().removeItem(key)
    visit.delete(key)
  } catch {
    visit.set(key, { value: null, over: stored(key) })
  }
}

/** The preferences as a storage, for code that takes one (`getItem`, `setItem`, `removeItem`). */
export const localPrefs = {
  getItem: readLocalPref,
  setItem: writeLocalPref,
  removeItem: removeLocalPref,
}
