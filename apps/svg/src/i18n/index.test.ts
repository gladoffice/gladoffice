// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { loadLocale, registerLocale, resolveLocale, translate } from '.'

describe('i18n', () => {
  it('interpolates variables', () => {
    expect(translate('en', 'props.objects', { count: 3 })).toBe('3 objects')
  })

  it('falls back to English for a missing locale key', () => {
    registerLocale('test-partial', { 'menu.edit': 'Test Edit' })
    expect(translate('test-partial', 'menu.edit')).toBe('Test Edit')
    expect(translate('test-partial', 'menu.view')).toBe('View')
  })

  it('reads the dictionary of the shell language', async () => {
    expect(resolveLocale('zh')).toBe('zh')
    expect(resolveLocale('zh-CN')).toBe('zh')
    expect(resolveLocale('zh-TW')).toBe('zh-TW')
    expect(resolveLocale('xx')).toBe('en')
    expect(await loadLocale('zh')).toBe('zh')
    expect(translate('zh', 'menu.edit')).toBe('编辑')
  })
})
