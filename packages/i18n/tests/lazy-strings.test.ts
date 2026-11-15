// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { lazyStrings, uiLang } from '../src/lazy-strings'

const en = { hello: 'Hello {name}', files: '{n, plural, one {# file} other {# files}}', only: 'English only' }
type Strings = Record<keyof typeof en, string>

function setup(fr: Partial<Strings> = { hello: 'Bonjour {name}' }) {
  const loadFr = vi.fn(async () => ({ default: fr as Strings }))
  const loadRu = vi.fn(async () => ({
    default: { ...en, files: '{n, plural, one {# файл} few {# файла} many {# файлов} other {# файла}}' },
  }))
  const dict = lazyStrings<Strings>(en, { './locales/fr.ts': loadFr, './i18n/ru.ts': loadRu })
  return { ...dict, loadFr, loadRu }
}

describe('uiLang', () => {
  it('keeps a UI language and maps any other code to one', () => {
    expect(uiLang('zh-TW')).toBe('zh-TW')
    expect(uiLang('fr-CA')).toBe('fr')
    expect(uiLang('zh-Hant')).toBe('zh-TW')
    expect(uiLang('xx')).toBe('en')
  })
})

describe('lazyStrings', () => {
  it('serves English without a load', async () => {
    const { stringsFor, loadFr } = setup()
    expect(await stringsFor('en')).toBe(en)
    expect(loadFr).not.toHaveBeenCalled()
  })

  it('fetches a language once, by file name in any folder', async () => {
    const { stringsFor, loadFr, loadRu } = setup()
    const first = await stringsFor('fr')
    expect(first.hello).toBe('Bonjour {name}')
    expect(await stringsFor('fr')).toBe(first)
    expect(loadFr).toHaveBeenCalledTimes(1)
    expect((await stringsFor('ru')).files).toContain('файл')
    expect(loadRu).toHaveBeenCalledTimes(1)
  })

  it('maps a regional code to its UI language', async () => {
    const { stringsFor } = setup()
    expect((await stringsFor('fr-CA')).hello).toBe('Bonjour {name}')
  })

  it('falls back to English for a language without a dictionary', async () => {
    const { stringsFor } = setup()
    expect(await stringsFor('de')).toBe(en)
  })

  it('falls back to English when the fetch fails, and tries again next time', async () => {
    const { stringsFor, loadFr } = setup()
    loadFr.mockRejectedValueOnce(new Error('offline'))
    expect(await stringsFor('fr')).toBe(en)
    expect((await stringsFor('fr')).hello).toBe('Bonjour {name}')
    expect(loadFr).toHaveBeenCalledTimes(2)
  })

  it('fills placeholders and plurals in the language, English for a missing key', async () => {
    const { stringsFor, text } = setup()
    const fr = await stringsFor('fr')
    expect(text(fr, 'fr', 'hello', { name: 'Ana' })).toBe('Bonjour Ana')
    expect(text(fr, 'fr', 'only')).toBe('English only')
    const ru = await stringsFor('ru')
    expect(text(ru, 'ru', 'files', { n: 3 })).toBe('3 файла')
    expect(text(ru, 'ru', 'files', { n: 5 })).toBe('5 файлов')
  })
})
