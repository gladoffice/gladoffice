import { afterEach, describe, expect, it } from 'vitest'
import { getLocale, registerLocale, setLocale, t } from '.'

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
