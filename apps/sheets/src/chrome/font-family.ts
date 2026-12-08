// SPDX-License-Identifier: Apache-2.0
/**
 * The ribbon's font box and Format Cells' Font tab: the shared picker
 * (docs/spec/fonts.md, Sheets), loaded on first open with the GladOffice font catalogue.
 */
import type { Params } from '@gladoffice/i18n'
import { formatUnitValue, parseUnitValue } from '@gladoffice/ui/units'
import type { ChromeKey } from './i18n'
import type { SheetsChrome } from './store.svelte'

/** The picker, fetched on first open. */
export const loadFontPicker = () => import('@gladoffice/fonts/FontPicker.svelte')

/** The picker's English strings through the chrome's dictionaries (`strings.ts`). */
export const pickerTranslate =
  (chrome: SheetsChrome) =>
  (source: string, params?: Params): string =>
    chrome.t(source as ChromeKey, params)

/**
 * Loads a GladOffice family's faces for the selection's characters (regular and bold),
 * so cells never lay out in the fallback face. Any other name returns at once.
 */
export async function loadPickedFont(chrome: SheetsChrome, family: string): Promise<void> {
  try {
    const { loadCellFonts } = await import('../renderer/gladoffice-fonts')
    const text = chrome.actions.selectionText()
    await loadCellFonts([
      { family, bold: false, text },
      { family, bold: true, text },
    ])
  } catch {
    // offline: the cells draw in the fallback face and redraw if the font arrives
  }
}

/**
 * A typed font size in points (`16px` and a localized `12 pt` convert; shell.md, Units inside number
 * fields), within Excel's 1–409 bounds, or null.
 */
export function typedFontSize(text: string): number | null {
  const size = parseUnitValue(text, 'pt')
  return size !== null && size >= 1 && size <= 409 ? Number(formatUnitValue(size)) : null
}

/** The ribbon's pick: the font loads first, then the format applies. */
export async function applyFontFamily(chrome: SheetsChrome, family: string): Promise<void> {
  await loadPickedFont(chrome, family)
  chrome.run(`font-family:${family}`)
}
