// SPDX-License-Identifier: MIT
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import type { Template } from '@gladoffice/artboard/types'
import { docFromTemplate } from '@gladoffice/artboard/utils/factory'
import { renderPageMarkup } from '@gladoffice/artboard/export/html/render'
import { expect, it } from 'vitest'
import { CREDIT_URL } from '../scripts/footer-credit-core.mjs'

it('the export makes the credit an outside link in a new tab', () => {
  const template = JSON.parse(
    readFileSync(
      new URL('../templates/website-a-book-to-find-your-way-g10442.json', import.meta.url),
      'utf8',
    ),
  ) as Template
  const box = document.createElement('div')
  box.innerHTML = renderPageMarkup(docFromTemplate(template), 0, () => null)
  const links = [...box.querySelectorAll(`a[href="${CREDIT_URL}"]`)]
  expect(links).toHaveLength(1)
  expect(links[0].getAttribute('target')).toBe('_blank')
  expect(links[0].getAttribute('rel')).toBe('noopener noreferrer')
  expect(links[0].textContent).toContain('Made with GladOffice')
})
