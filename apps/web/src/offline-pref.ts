// SPDX-License-Identifier: Apache-2.0
// The stored offline choice (docs/spec/shell.md, Install), apart from the Install dialog's
// comparison: the first open reads it, and the rest of install-offer.ts loads on use.

export type OfflineMode = 'full' | 'light'
export const OFFLINE_MODE_KEY = 'gladoffice.shell.offlineMode'

/** The stored choice; light without one or with blocked storage. */
export function readOfflineMode(storage: Pick<Storage, 'getItem'> | undefined): OfflineMode {
  try {
    return storage?.getItem(OFFLINE_MODE_KEY) === 'full' ? 'full' : 'light'
  } catch {
    return 'light'
  }
}

export function writeOfflineMode(storage: Pick<Storage, 'setItem'> | undefined, mode: OfflineMode) {
  try {
    storage?.setItem(OFFLINE_MODE_KEY, mode)
  } catch {
    // blocked storage: the choice lasts for this page only
  }
}
