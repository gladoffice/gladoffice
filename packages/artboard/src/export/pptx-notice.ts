// SPDX-License-Identifier: Apache-2.0
// The editor's PowerPoint export notice (docs/spec/pptx-mapping.md, Lossy on export): the
// elements the file leaves out, and apart the animation effects (each effect once, as
// `exportLosses` lists them) it plays as others or leaves out and, on a save onto a .pptx,
// the changed charts whose own workbook gave way to a new one, in one toast (the CLI's warnings say the
// same: exports/design.ts).
import { t } from '../i18n'

export function pptxLossNotice(
  skipped: number,
  effects: readonly string[] = [],
  workbooks = 0,
): string | null {
  const parts = [
    skipped ? t('{count} elements could not be exported to PowerPoint', { count: skipped }) : '',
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
  ].filter(Boolean)
  return parts.length ? parts.join('. ') : null
}
