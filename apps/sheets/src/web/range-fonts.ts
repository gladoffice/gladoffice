// SPDX-License-Identifier: Apache-2.0
import type { DesktopApi, WorkbookFile } from '../shared/desktop-api'
import type { Platform } from '@gladoffice/platform'
import { t } from '../renderer/i18n/locale'
import { loadValueFonts } from './lazy-fonts'

/** The opening waits for its first range: a slow font must not hold it for long. */
const FONT_WAIT_MS = 3000

/**
 * The fonts a read range draws; one that takes longer redraws the grid (font-load-redraw.ts).
 * `families` collects those its cells use, for the fonts-replaced question
 * (docs/spec/font-embedding.md, 10): a workbook's styles name fonts no cell uses.
 */
export async function loadReadFonts(
  result: Awaited<ReturnType<DesktopApi['readWorkbookRange']>>,
  styles: WorkbookFile['styles'],
  families: Set<string>,
): Promise<void> {
  await Promise.race([
    Promise.all([loadValueFonts(result), loadRangeFonts(result, styles, families)]),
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
  families: Set<string>,
): Promise<void> {
  try {
    const { loadCellFonts, rangeFontUses } = await import('../renderer/gladoffice-fonts')
    const uses = rangeFontUses(result, styles)
    for (const use of uses) families.add(use.family)
    await loadCellFonts(uses)
  } catch {
    // the fonts stay in their fallback faces
  }
}

/**
 * The user's Export PDF and HTML name the fonts that will be replaced first, failing open
 * (docs/spec/font-embedding.md, 10); `unreadable`: the writer needs each font's bytes (PDF).
 */
export function exportFontsAgreed(
  families: ReadonlySet<string>,
  dialogs: Platform['dialogs'],
  unreadable: boolean,
): Promise<boolean> {
  return import('../renderer/font-report')
    .then(({ confirmReplacedCellFonts }) =>
      confirmReplacedCellFonts(
        families,
        (fonts, replaced) =>
          dialogs.confirm(t('appFontsReplacedAsk', { fonts }), {
            confirm: t('appFontsReplacedContinue'),
            fonts: replaced,
          }),
        t('appFontsSimilar'),
        unreadable,
      ),
    )
    .catch(() => true)
}
