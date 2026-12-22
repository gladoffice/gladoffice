// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
import { isComposing } from '@gladoffice/ui/composing'

export type RibbonDensity = 'full' | 'compact' | 'collapsed'
const STORAGE_KEY = 'gladoffice.docs.ribbonCollapsed'

export function readRibbonDensity(): RibbonDensity {
  const value = readLocalPref(STORAGE_KEY)
  return value === '1' || value === 'collapsed'
    ? 'collapsed'
    : value === 'compact'
      ? 'compact'
      : 'full'
}
/** without storage, the choice lasts for the session */
export const writeRibbonDensity = (value: RibbonDensity): void => writeLocalPref(STORAGE_KEY, value)
export function ribbonDensityShortcut(
  event: KeyboardEvent,
  isMac: boolean,
): 'collapse' | 'compact' | null {
  if (event.defaultPrevented || isComposing(event) || event.repeat) return null
  if (event.key === 'F1' && event.ctrlKey && !event.metaKey && !event.altKey) return 'collapse'
  if (
    isMac &&
    event.metaKey &&
    event.altKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    event.code === 'KeyR'
  )
    return 'collapse'
  if (event.shiftKey || !event.altKey || event.code !== 'KeyK') return null
  return (isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)
    ? 'compact'
    : null
}
