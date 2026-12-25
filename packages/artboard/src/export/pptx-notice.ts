// SPDX-License-Identifier: Apache-2.0
// The editor's PowerPoint export notice (docs/spec/pptx-mapping.md, Lossy on export): the
// elements the file leaves out, and apart the animation effects (each effect once, as
// `exportLosses` lists them) it plays as others or leaves out and, on a save onto a .pptx,
// the changed charts whose workbook it leaves out and a slide show setting the file's own
// part could not take, in one toast (the CLI's warnings say the same: exports/design.ts).
import { t } from '../i18n'

/** The notice of a `.glad` save or export: the values the file cannot hold (design.md, Resets are named). */
export const gladLossNotice = (resets: readonly string[]): string | null =>
  resets.length
    ? t('Left out or reset, as the .glad format cannot hold them (values): {count}', {
        count: resets.length,
      })
    : null

export function pptxLossNotice(
  skipped: number,
  effects: readonly string[] = [],
  workbooks = 0,
  scaled = false,
  showSettings = false,
): string | null {
  const parts = [
    skipped ? t('{count} elements could not be exported to PowerPoint', { count: skipped }) : '',
    effects.length
      ? t('PowerPoint plays {count} animation effects as others or leaves them out', {
          count: effects.length,
        })
      : '',
    workbooks
      ? t('Changed charts saved without their Excel data: {count}', { count: workbooks })
      : '',
    showSettings
      ? t('Loop until Esc and Show without animation could not be saved in this PowerPoint file')
      : '',
    scaled ? t('Pages scaled to fit slides of 1 to 56 inches') : '',
  ].filter(Boolean)
  return parts.length ? parts.join('. ') : null
}
