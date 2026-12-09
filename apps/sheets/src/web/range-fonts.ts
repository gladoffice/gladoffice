// SPDX-License-Identifier: Apache-2.0
import type { DesktopApi, WorkbookFile } from '../shared/desktop-api'

/**
 * The GladOffice fonts a read range names, loaded before it paints (docs/spec/fonts.md,
 * Sheets). A failed load (offline) draws in the fallback face, then redraws if the font
 * arrives later.
 */
export async function loadRangeFonts(
  result: Awaited<ReturnType<DesktopApi['readWorkbookRange']>>,
  styles: WorkbookFile['styles'],
): Promise<void> {
  try {
    const { loadCellFonts, rangeFontUses } = await import('../renderer/gladoffice-fonts')
    await loadCellFonts(rangeFontUses(result, styles))
  } catch {
    // the fonts stay in their fallback faces
  }
}
