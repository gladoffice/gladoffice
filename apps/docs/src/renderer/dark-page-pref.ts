// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Persisted "View ▸ Dark Mode" choice for the Word-style dark page
 * (editor/dark-page.ts). Absent = a white page in both UI themes; once the user flips it
 * explicitly the choice sticks across documents, windows and restarts, and a
 * theme change no longer drops it — an explicit "off" cannot come back on its
 * own. */
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'

export const DARK_PAGE_KEY = 'gladoffice-docs.darkPage'

/** The user's explicit choice, or null when only the theme has spoken so far. */
export function readDarkPagePref(): boolean | null {
  const raw = readLocalPref(DARK_PAGE_KEY)
  if (raw === '1') return true
  if (raw === '0') return false
  return null
}

export function writeDarkPagePref(value: boolean): void {
  writeLocalPref(DARK_PAGE_KEY, value ? '1' : '0')
}
