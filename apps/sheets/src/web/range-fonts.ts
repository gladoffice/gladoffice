// SPDX-License-Identifier: Apache-2.0
import type { DesktopApi, WorkbookFile } from '../shared/desktop-api'
import { loadValueFonts } from './lazy-fonts'

/** The opening waits for its first range: a slow font must not hold it for long. */
const FONT_WAIT_MS = 3000

/** The fonts a read range draws; one that takes longer redraws the grid (font-load-redraw.ts). */
export async function loadReadFonts(
  result: Awaited<ReturnType<DesktopApi['readWorkbookRange']>>,
  styles: WorkbookFile['styles'],
): Promise<void> {
  await Promise.race([
    Promise.all([loadValueFonts(result), loadRangeFonts(result, styles)]),
    new Promise((resolve) => setTimeout(resolve, FONT_WAIT_MS)),
  ])
}

/**
 * The GladOffice fonts a read range names, loaded before it paints (docs/spec/fonts.md,
 * Sheets). A failed load (offline) draws in the fallback face, then redraws if the font
 * arrives later.
 */
async function loadRangeFonts(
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
