// SPDX-License-Identifier: Apache-2.0
// What the office converter is doing, with a Cancel button, over the editor while a
// doc, odt or rtf file opens or saves (docs/spec/docs-format-entry.md).
import type { Lang } from '@gladoffice/i18n'
import { translate } from '@gladoffice/docs-core/i18n/locale'

type Phase = 'download' | 'start' | 'convert'
const keys = {
  download: 'appDocsConverterDownload',
  start: 'appDocsConverterStart',
  convert: 'appDocsConverterConvert',
} as const

export function showConversionProgress(
  container: HTMLElement,
  lang: () => Lang,
  cancel: () => void,
): { update(phase: Phase, fraction?: number): void; close(): void } {
  const box = document.createElement('div')
  box.className = 'docs-conversion'
  box.setAttribute('role', 'status')
  box.setAttribute('aria-live', 'polite')
  const text = document.createElement('p')
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = translate(lang(), 'appCancel')
  button.addEventListener('click', cancel, { once: true })
  box.append(text, button)
  container.append(box)
  const update = (phase: Phase, fraction?: number) => {
    const percent =
      fraction === undefined || !Number.isFinite(fraction)
        ? ''
        : new Intl.NumberFormat(lang(), { style: 'percent' }).format(
            Math.min(1, Math.max(0, fraction)),
          )
    text.textContent = translate(lang(), keys[phase], { percent }).trim()
  }
  update('start')
  return { update, close: () => box.remove() }
}
