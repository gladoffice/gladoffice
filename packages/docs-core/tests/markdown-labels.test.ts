// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { appStrings } from '../src/i18n/strings-app'

const source = {
  appMdBlockStyle: 'Block style',
  appMdText: 'Text',
  appMdCodeBlock: 'Code block',
  appMdInlineCode: 'Inline code',
  appMdTaskList: 'Task list',
  appMdTaskToggle: 'Toggle task',
  appMdDivider: 'Divider',
  appMdSlashMenu: 'Insert block',
  appMdNoResults: 'No matching commands',
  appMdBlockActions: 'Drag to move or open block actions',
  appMdAddBelow: 'Add below',
  appMdDuplicate: 'Duplicate block',
  appMdMoveUp: 'Move block up',
  appMdMoveDown: 'Move block down',
  appMdDelete: 'Delete block',
  appMdOpenUnsupported:
    'This Markdown document contains content Docs cannot preserve. Open it in Code & Text.',
  appMdSaveUnsupported: 'This edit cannot be saved as Markdown. Undo it or export a Word copy.',
  appMdImportWarning:
    'Some Markdown content is shown as placeholders. Its source is preserved when saved.',
}
const dictionaries: Record<string, Record<string, string>> = appStrings
const locales = Object.keys(dictionaries)
// by name: a plural has other forms in each language
const placeholders = (value: string) =>
  [...value.matchAll(/\{(\w+)[,}]/g)].map(([, name]) => name).sort()

it('Docs Markdown labels preserve the exact English source in 21 dictionaries', () => {
  expect(locales).toHaveLength(21)
  expect(Object.keys(source)).toHaveLength(18)
  for (const [key, value] of Object.entries(source)) {
    expect(dictionaries.en[key], key).toBe(value)
  }
})

for (const locale of locales) {
  it(`Docs app dictionary ${locale} has every English key with the same placeholders`, () => {
    const dictionary = dictionaries[locale]
    expect(Object.keys(dictionary).sort()).toEqual(Object.keys(dictionaries.en).sort())
    for (const [key, value] of Object.entries(dictionaries.en)) {
      expect(placeholders(dictionary[key]), key).toEqual(placeholders(value))
    }
  })
  for (const [key, value] of Object.entries(source)) {
    it(`Docs Markdown label ${locale}.${key} has text and exact source placeholders`, () => {
      const label = dictionaries[locale][key]
      expect(typeof label).toBe('string')
      expect(label.trim().length).toBeGreaterThan(0)
      expect(label.length).toBeLessThanOrEqual(160)
      expect(placeholders(label)).toEqual(placeholders(value))
    })
  }
}
