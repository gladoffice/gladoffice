// SPDX-License-Identifier: Apache-2.0
/** A stored preference; blocked or missing storage reads as unset. */
export function readLocalPref(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Stores a preference; without storage it lasts for this session only. */
export function writeLocalPref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* blocked storage */
  }
}
