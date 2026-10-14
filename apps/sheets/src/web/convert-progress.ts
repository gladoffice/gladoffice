// SPDX-License-Identifier: Apache-2.0
// What the office converter is doing, with Cancel, over the editor while an xls or ods
// workbook opens or saves (docs/spec/editors.md, Sheets, Through the office converter).
import { getLang, t } from '../renderer/i18n/locale'
import type { Phase } from './sheets-converter'

const KEYS = {
  download: 'appSheetsConverterDownload',
  start: 'appSheetsConverterStart',
  convert: 'appSheetsConverterConvert',
} as const

export interface ConversionProgress {
  update(phase: Phase, fraction?: number): void
  close(): void
}

/** A status line over `container`; each update reads the current interface language. */
export function showConversionProgress(
  container: HTMLElement,
  cancel: () => void,
): ConversionProgress {
  const box = document.createElement('div')
  box.className = 'sheets-conversion'
  box.setAttribute('role', 'status')
  box.setAttribute('aria-live', 'polite')
  const text = document.createElement('p')
  const button = document.createElement('button')
  button.type = 'button'
  button.addEventListener('click', cancel, { once: true })
  box.append(text, button)
  container.append(box)
  const update = (phase: Phase, fraction?: number) => {
    const percent =
      fraction === undefined || !Number.isFinite(fraction)
        ? ''
        : new Intl.NumberFormat(getLang(), { style: 'percent' }).format(
            Math.min(1, Math.max(0, fraction)),
          )
    text.textContent = t(KEYS[phase], { percent }).trim()
    button.textContent = t('appCancel')
  }
  update('start')
  return { update, close: () => box.remove() }
}
