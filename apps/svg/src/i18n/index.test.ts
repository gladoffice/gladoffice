import { afterEach, describe, expect, it } from 'vitest'
import {
  LEGACY_LOCALE_STORAGE_KEY,
  LOCALE_STORAGE_KEY,
  chooseLocale,
  detectDefaultLocale,
  getLocale,
  registerLocale,
  setLocale,
  t,
} from '.'

function withBrowserLanguage(language: string, run: () => void): void {
  const original = Object.getOwnPropertyDescriptor(navigator, 'language')
  Object.defineProperty(navigator, 'language', { value: language, configurable: true })
  try {
    run()
  } finally {
    if (original) Object.defineProperty(navigator, 'language', original)
    else delete (navigator as { language?: string }).language
  }
}

describe('i18n', () => {
  afterEach(() => setLocale('en'))

  it('interpolates variables', () => {
    expect(t('props.objects', { count: 3 })).toBe('3 objects')
  })

  it('falls back to English for a missing locale key', () => {
    registerLocale('test-partial', { 'menu.file': 'Test File' })
    setLocale('test-partial')
    expect(t('menu.file')).toBe('Test File')
    expect(t('menu.edit')).toBe('Edit')
  })

  it('switches and reports the active locale', () => {
    registerLocale('test-switch', { 'menu.file': 'Switched File' })
    setLocale('test-switch')
    expect(getLocale()).toBe('test-switch')
    expect(t('menu.file')).toBe('Switched File')
    setLocale('en')
    expect(getLocale()).toBe('en')
    expect(t('menu.file')).toBe('File')
  })
})

describe('default locale', () => {
  afterEach(() => {
    localStorage.removeItem(LOCALE_STORAGE_KEY)
    localStorage.removeItem(LEGACY_LOCALE_STORAGE_KEY)
    setLocale('en')
  })

  it('follows the browser language', () => {
    withBrowserLanguage('zh-CN', () => expect(detectDefaultLocale()).toBe('zh-CN'))
    withBrowserLanguage('zh-Hant-TW', () => expect(detectDefaultLocale()).toBe('zh-CN'))
    withBrowserLanguage('fr-CA', () => expect(detectDefaultLocale()).toBe('fr'))
    withBrowserLanguage('en-GB', () => expect(detectDefaultLocale()).toBe('en'))
    withBrowserLanguage('de-DE', () => expect(detectDefaultLocale()).toBe('en'))
  })

  it('prefers a stored choice over the browser language', () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'fr')
    withBrowserLanguage('zh-CN', () => expect(detectDefaultLocale()).toBe('fr'))
  })

  it('ignores a stored locale that is not registered', () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'de')
    withBrowserLanguage('fr-FR', () => expect(detectDefaultLocale()).toBe('fr'))
  })

  it('adopts a pre-rename stored choice and clears the legacy key', () => {
    localStorage.setItem(LEGACY_LOCALE_STORAGE_KEY, 'zh-CN')
    withBrowserLanguage('en-GB', () => expect(detectDefaultLocale()).toBe('zh-CN'))
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('zh-CN')
    expect(localStorage.getItem(LEGACY_LOCALE_STORAGE_KEY)).toBeNull()
  })

  it('keeps an existing choice when a legacy key is also present', () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'fr')
    localStorage.setItem(LEGACY_LOCALE_STORAGE_KEY, 'zh-CN')
    withBrowserLanguage('en-GB', () => expect(detectDefaultLocale()).toBe('fr'))
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('fr')
  })

  it('persists an explicit choice', () => {
    chooseLocale('zh-CN')
    expect(getLocale()).toBe('zh-CN')
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('zh-CN')
    expect(t('menu.file')).toBe('文件')
  })
})
