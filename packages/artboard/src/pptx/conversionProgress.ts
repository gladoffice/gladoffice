// SPDX-License-Identifier: Apache-2.0
// What the office converter is doing while a .ppt or .odp opens, with Cancel, and which
// slide a long PowerPoint import is on (docs/spec/editors.md, Opening PowerPoint files).
import { host } from '../components/host.svelte'
import { locale, t } from '../i18n'

export type ConversionPhase = 'download' | 'start' | 'convert' | 'slides'

const LABELS: Record<ConversionPhase, string> = {
  download: 'Downloading the presentation converter… {percent}',
  start: 'Starting the presentation converter…',
  convert: 'Converting the presentation… {percent}',
  slides: 'Opening slide {n} of {count}…',
}

export interface ConversionProgress {
  /** `slide`: the import's slide `n` of `count` (phase `slides`) */
  update(phase: ConversionPhase, fraction?: number, slide?: { n: number; count: number }): void
  close(): void
}

/**
 * A status line over `container`; each update reads the current interface language.
 * Without `cancel` it has no Cancel button.
 */
export function showConversionProgress(
  container: HTMLElement,
  cancel?: () => void,
): ConversionProgress {
  const root = document.createElement('div')
  root.className = 'gladoffice-artboard'
  root.dataset.theme = host.theme
  const box = document.createElement('div')
  box.setAttribute('role', 'status')
  box.setAttribute('aria-live', 'polite')
  // the look is in src/editor.css
  box.className = 'conversion-progress'
  const text = document.createElement('p')
  text.className = 'conversion-progress-text'
  box.append(text)
  let button: HTMLButtonElement | undefined
  if (cancel) {
    button = document.createElement('button')
    button.type = 'button'
    button.className = 'conversion-progress-cancel'
    button.addEventListener('click', cancel, { once: true })
    box.append(button)
  }
  root.append(box)
  container.append(root)
  const update: ConversionProgress['update'] = (phase, fraction, slide) => {
    const percent =
      fraction === undefined || !Number.isFinite(fraction)
        ? ''
        : new Intl.NumberFormat(locale.current, { style: 'percent' }).format(
            Math.min(1, Math.max(0, fraction)),
          )
    text.textContent = t(LABELS[phase], { percent, ...slide }).trim()
    if (button) button.textContent = t('Cancel')
  }
  update('start')
  return { update, close: () => root.remove() }
}
