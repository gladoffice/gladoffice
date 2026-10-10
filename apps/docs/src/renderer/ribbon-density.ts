// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: extract framework-free density preferences and shortcuts from the legacy ribbon hook.
export type RibbonDensity = 'full' | 'compact' | 'collapsed'
const STORAGE_KEY = 'aidocs.ribbonCollapsed'

export function readRibbonDensity(): RibbonDensity {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === '1' || value === 'collapsed'
      ? 'collapsed'
      : value === 'compact'
        ? 'compact'
        : 'full'
  } catch {
    return 'full'
  }
}
export function writeRibbonDensity(value: RibbonDensity): void {
  try {
    localStorage.setItem(STORAGE_KEY, value)
  } catch {
    /* Session preferences still work without storage. */
  }
}
export function ribbonDensityShortcut(
  event: KeyboardEvent,
  isMac: boolean,
): 'collapse' | 'compact' | null {
  if (event.defaultPrevented || event.isComposing || event.repeat) return null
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
