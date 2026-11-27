// SPDX-License-Identifier: Apache-2.0
// A preference in this origin's localStorage, where blocked or missing storage (a worker, Node)
// is no error: a read gives unset, a write or removal lasts for this visit only.

/** A stored preference; blocked or missing storage reads as unset. */
export function readLocalPref(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null
  } catch {
    return null
  }
}

/** Stores a preference; without storage it lasts for this session only. */
export function writeLocalPref(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value)
  } catch {
    /* blocked storage */
  }
}

/** Removes a preference (back to its default); without storage nothing changes. */
export function removeLocalPref(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key)
  } catch {
    /* blocked storage */
  }
}

/** where the app keeps the viewer's Motion setting (docs/spec/motion.md, 1.5) */
export const MOTION_KEY = 'gladoffice.ui.motion'

/** the stored Motion setting, or null when the system decides (none, unknown or blocked) */
export function storedMotion(): 'full' | 'reduced' | 'off' | null {
  const set = readLocalPref(MOTION_KEY)
  return set === 'full' || set === 'reduced' || set === 'off' ? set : null
}
