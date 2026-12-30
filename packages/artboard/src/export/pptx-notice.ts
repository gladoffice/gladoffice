// SPDX-License-Identifier: Apache-2.0
// The editor's PowerPoint export notice (docs/spec/pptx-mapping.md, Lossy on export): the
// elements the file leaves out, and apart those it has only as pictures, the animation effects
// (each effect once, as `exportLosses` lists them) it plays as others or leaves out, the changed
// charts whose own workbook gave way to a new one, a fly-through's moves it does not play
// (docs/spec/fly-through.md, 5) and, on a save onto a .pptx, a slide show setting the file's own
// part could not take, in one toast (the CLI's warnings say the same: exports/design.ts).
import { t } from '../i18n'
import type { ArtboardDocument } from '../types'

/** An export's one notice: the fonts it could not embed (font-embedding.md, 4), then `losses`. */
export const exportNotice = (fonts: readonly string[], losses: string | null): string => {
  const list = { fonts: fonts.join(', ') }
  const said = t('Exported. Not embedded, so other devices may show another font: {fonts}', list)
  return [fonts.length && said, losses].filter(Boolean).join('. ')
}

/** The notice of a `.glad` save or export: the values the file cannot hold (design.md, Resets are named). */
export const gladLossNotice = (resets: readonly string[]): string | null =>
  resets.length
    ? t('Left out or reset, as the .glad format cannot hold them (values): {count}', {
        count: resets.length,
      })
    : null

/** what PowerPoint has no place for in the whole document: its fly-through's moves, its recording */
export const documentLosses = (
  doc: Pick<ArtboardDocument, 'recording'>,
  flyThroughLosses: readonly string[] = [],
): string[] => [...flyThroughLosses, ...(doc.recording ? [t('Recording')] : [])]

export function pptxLossNotice(
  skipped: number,
  effects: readonly string[] = [],
  workbooks = 0,
  flyThroughLosses: readonly string[] = [],
  scaled = false,
  pictures = 0,
  showSettings = false,
): string | null {
  const parts = [
    skipped ? t('{count} elements could not be exported to PowerPoint', { count: skipped }) : '',
    pictures
      ? t('Saved to PowerPoint as pictures, no longer editable there: {count}', { count: pictures })
      : '',
    effects.length
      ? t('PowerPoint plays {count} animation effects as others or leaves them out', {
          count: effects.length,
        })
      : '',
    workbooks
      ? t(
          'Changed charts keep only their values in Excel, without formulas or other sheets: {count}',
          { count: workbooks },
        )
      : '',
    flyThroughLosses.length
      ? t('PowerPoint leaves out: {list}|fly-through pptx notice', {
          list: flyThroughLosses.join(', '),
        })
      : '',
    showSettings
      ? t('Loop until Esc and Show without animation could not be saved in this PowerPoint file')
      : '',
    scaled ? t('Pages scaled to fit slides of 1 to 56 inches') : '',
  ].filter(Boolean)
  return parts.length ? parts.join('. ') : null
}
