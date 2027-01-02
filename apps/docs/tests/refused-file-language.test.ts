// SPDX-License-Identifier: Apache-2.0
// A small damaged file is refused sooner than the labels of the interface language arrive
// (docs/spec/conversions.md 10.2: a skipped file's reason is in the UI language).
import { expect, it, vi } from 'vitest'
import { mountEditor } from '../src/web/mount'
import { context } from './helpers/editor-context'

// setup-strings.ts has every language in; here Czech comes late
vi.mock('@gladoffice/docs-core/i18n/locale', async (original) => {
  const actual = await original<typeof import('@gladoffice/docs-core/i18n/locale')>()
  let isCzechIn = false
  return {
    ...actual,
    loadDocsStrings: async () => {
      await new Promise((resolve) => setTimeout(resolve, 300))
      isCzechIn = true
    },
    translate: (...[lang, key, params]: Parameters<typeof actual.translate>) =>
      actual.translate(isCzechIn ? lang : 'en', key, params),
  }
})

it('a damaged Word file is refused in the language whose labels are still loading', async () => {
  const damaged = {
    id: 'damaged',
    name: 'damaged.docx',
    bytes: new TextEncoder().encode('PK\x03\x04 no archive'),
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    lastModified: 1,
  }
  const target = document.body.appendChild(document.createElement('div'))
  await expect(mountEditor(target, { ...context(damaged), lang: 'cs' })).rejects.toThrow(
    'Tento soubor Wordu je poškozený nebo to není soubor Wordu.',
  )
  target.remove()
})
