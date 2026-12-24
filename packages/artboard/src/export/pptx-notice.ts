// SPDX-License-Identifier: Apache-2.0
// The editor's PowerPoint export notice (docs/spec/pptx-mapping.md, Lossy on export): the
// elements the file leaves out, and apart the animation effects (each effect once, as
// `exportLosses` lists them) it plays as others or leaves out, in one toast (the CLI's
// warnings say the same: exports/design.ts); on a save, also a slide show setting the
// file's own part could not take.
import { t } from '../i18n'

export function pptxLossNotice(
  skipped: number,
  effects: readonly string[] = [],
  showSettings = false,
): string | null {
  const parts = [
    skipped ? t('{count} elements could not be exported to PowerPoint', { count: skipped }) : '',
    effects.length
      ? t('PowerPoint plays {count} animation effects as others or leaves them out', {
          count: effects.length,
        })
      : '',
    showSettings
      ? t('Loop until Esc and Show without animation could not be saved in this PowerPoint file')
      : '',
  ].filter(Boolean)
  return parts.length ? parts.join('. ') : null
}
