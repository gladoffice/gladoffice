// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors.md, Docs, First open: English is bundled; another language loads on demand.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { beforeEach, expect, test, vi } from 'vitest'

// the test setup loads every language; each test here starts from a fresh module
beforeEach(() => vi.resetModules())
const freshLocale = () => import('../src/i18n/locale')

test('the first open holds no other language: only English and its loaders', async () => {
  const source = await readFile(join(__dirname, '../src/i18n/locale.ts'), 'utf8')
  const imported = [...source.matchAll(/^import (?!type\b).* from '(\.[^']+)'/gm)].map((m) => m[1])
  expect(imported.filter((path) => !/\/en$/.test(path!))).toEqual(['./shards'])
})

test('Docs loads the dictionaries of the UI language on demand', async () => {
  const locale = await freshLocale()
  // English labels, and English while French has not loaded
  expect(locale.translate('en', 'appScTitle')).toBe('Keyboard Shortcuts')
  expect(locale.translate('fr', 'appScTitle')).toBe('Keyboard Shortcuts')
  await locale.loadDocsStrings('fr')
  expect(locale.translate('fr', 'appScTitle')).toBe('Raccourcis clavier')
  // the editor's and the tables' words arrive with the others
  const { editorStrings } = await import('../src/i18n/strings-editor')
  expect(locale.translate('fr', 'editorFootnote')).toBe(editorStrings.fr.editorFootnote)
})

test('a language loads once, and the module translator falls back to English', async () => {
  const locale = await freshLocale()
  locale.setModuleLang('ja')
  expect(locale.t('appScTitle')).toBe('Keyboard Shortcuts')
  await Promise.all([locale.loadDocsStrings('ja'), locale.loadDocsStrings('ja')])
  expect(locale.t('appScTitle')).toBe('キーボードショートカット')
})
