// SPDX-License-Identifier: MIT
// @vitest-environment jsdom
import type { Template } from '@gladoffice/artboard/types'
import { docFromTemplate } from '@gladoffice/artboard/utils/factory'
import { renderPageMarkup } from '@gladoffice/artboard/export/html/render'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { CREDIT_URL } from '../scripts/footer-credit-core.mjs'

// read, not imported: the type check runs without the template data
const file = 'templates/website-a-book-to-find-your-way-g10442.json'
const site: Template = JSON.parse(readFileSync(join(import.meta.dirname, '..', file), 'utf8'))

it('the export makes the credit an outside link in a new tab', () => {
  const box = document.createElement('div')
  box.innerHTML = renderPageMarkup(docFromTemplate(site), 0, () => null)
  const links = [...box.querySelectorAll(`a[href="${CREDIT_URL}"]`)]
  expect(links).toHaveLength(1)
  expect(links[0].getAttribute('target')).toBe('_blank')
  expect(links[0].getAttribute('rel')).toBe('noopener noreferrer')
  // a Chinese template: the phrase is in its own language, the brand stays as written
  expect(links[0].textContent).toContain('GladOffice')
})
